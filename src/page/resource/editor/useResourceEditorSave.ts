import {
  type OmniboxEditorCommentSelection,
  tiptapJsonToMarkdown,
} from '@import-ai/omnibox-editor';
import { useCallback, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';

import type App from '@/hooks/app.class';
import type { Resource } from '@/interface';
import { http } from '@/lib/request';
import { discardResourceDraft } from '@/lib/resourceBusinessEvents';
import type { ResourceCommentAnchorSync } from '@/page/resource/comments/commentAnchors';

import { buildResourceUpdate } from './buildResourceUpdate';
import { clearCache } from './cache';
import { isDocumentChanged } from './contentComparison';
import { updateResourceEditorDraft } from './draftCache';
import type { EditBaseline } from './editBaseline';
import { imagesForSave } from './imagePaste';
import type { PreparedImage } from './imagePaths';

type BodyEditor = OmniboxEditorCommentSelection['editor'];

interface UseResourceEditorSaveInput {
  app: App;
  importsEnabled?: boolean;
  onImageError?: (reason: 'unsupported' | 'failed') => void;
  onImageConflict?: () => void;
  baselineRef: { current: EditBaseline | null };
  bodyEditorRef: { current: BodyEditor | null };
  contentHash?: string;
  getAnchorSync: () => ResourceCommentAnchorSync;
  locationState: unknown;
  namespaceId: string;
  navigate: (path: string, options?: { state?: unknown }) => void;
  onContentDirtyChange: (dirty: boolean) => void;
  onResource: (resource: Resource) => void;
  resourceId: string;
  title: string;
}

function serializedEditorContent(editor: BodyEditor) {
  return tiptapJsonToMarkdown(editor.getJSON());
}

export function useResourceEditorSave({
  app,
  importsEnabled = false,
  onImageError,
  onImageConflict,
  baselineRef,
  bodyEditorRef,
  contentHash,
  getAnchorSync,
  locationState,
  namespaceId,
  navigate,
  onContentDirtyChange,
  onResource,
  resourceId,
  title,
}: UseResourceEditorSaveInput) {
  const savingRef = useRef<AbortController | null>(null);
  const currentTitle = useRef(title);
  currentTitle.current = title;
  useEffect(
    () => () => {
      savingRef.current?.abort();
      savingRef.current = null;
    },
    [namespaceId, resourceId]
  );

  const finishEditing = useCallback(
    (onSuccess?: () => void) => {
      baselineRef.current = null;
      onContentDirtyChange(false);
      clearCache(resourceId);
      navigate(`/${namespaceId}/${resourceId}`, { state: locationState });
      onSuccess?.();
    },
    [
      baselineRef,
      locationState,
      namespaceId,
      navigate,
      onContentDirtyChange,
      resourceId,
    ]
  );

  const save = useCallback(
    (onSuccess?: () => void) => {
      const baseline = baselineRef.current;
      const editor = bodyEditorRef.current;
      if (savingRef.current || !baseline || !editor || editor.isDestroyed)
        return;

      const controller = new AbortController();
      savingRef.current = controller;
      const path = '/namespaces/' + namespaceId + '/resources/' + resourceId;
      const linkBase =
        window.location.origin + '/' + namespaceId + '/' + resourceId;
      const snapshot = editor.state?.doc;
      const currentDocument = editor.getJSON();
      const alive = () =>
        !controller.signal.aborted &&
        baselineRef.current === baseline &&
        bodyEditorRef.current === editor &&
        !editor.isDestroyed;
      const unchanged = () => {
        if (!alive()) return false;
        if (editor.state?.doc === snapshot && currentTitle.current === title)
          return true;
        onImageConflict?.();
        return false;
      };
      const persist = async () => {
        try {
          const plan = imagesForSave(currentDocument, linkBase);
          if (plan.hasImports && !importsEnabled) {
            onImageError?.('unsupported');
            return;
          }
          let hash = plan.hasImports
            ? baseline.originalContentHash
            : contentHash;
          // Newly created files can be opened from a list before the detail
          // response containing the version is available.
          if (plan.hasImports && !hash) {
            const current = await http.get<Resource>(path).catch(() => null);
            if (!current) return;
            if (!unchanged()) return;
            if (
              !current.content_hash ||
              (current.content ?? '') !== baseline.originalContent ||
              (title.trim() !== baseline.originalName &&
                current.name !== baseline.originalName)
            ) {
              onImageConflict?.();
              return;
            }
            hash = current.content_hash;
          }
          let items: PreparedImage[] = [];
          if (plan.sources.length) {
            const response = await http.post<{ items: PreparedImage[] }>(
              path + '/attachment-imports/prepare',
              { operation_id: uuidv4(), sources: plan.sources },
              { signal: controller.signal, timeout: 60000, mute: true }
            );
            if (!unchanged()) return;
            items = response.items;
          }
          const prepared = plan.resolve(items);
          const decision = buildResourceUpdate({
            baselineName: baseline.originalName,
            baselineDocument: baseline.comparableDocument,
            currentName: title,
            currentDocument,
            getCurrentContent: () => tiptapJsonToMarkdown(prepared.document),
            contentHash: hash,
            anchorSync: hash ? getAnchorSync() : null,
          });
          if (!decision.changed) {
            discardResourceDraft(resourceId, 'edit');
            finishEditing(onSuccess);
            return;
          }

          if (decision.bodyChanged && prepared.ids.length)
            decision.payload.attachment_import_ids = prepared.ids;

          // GET/PATCH failures already surface through the request client.
          const delta: Resource = await (
            decision.payload.attachment_import_ids
              ? http.patch(path, decision.payload, { timeout: 60000 })
              : http.patch(path, decision.payload)
          ).catch(() => null);
          if (!delta) return;
          app.fire('update_resource', delta);
          if (!alive()) return;
          onResource(delta);
          finishEditing(onSuccess);
        } catch {
          if (alive()) onImageError?.('failed');
        } finally {
          if (savingRef.current === controller) savingRef.current = null;
        }
      };
      void persist();
    },
    [
      app,
      baselineRef,
      bodyEditorRef,
      contentHash,
      finishEditing,
      getAnchorSync,
      importsEnabled,
      namespaceId,
      onImageConflict,
      onImageError,
      onResource,
      resourceId,
      title,
    ]
  );

  useEffect(() => app.on('save', save), [app, save]);

  useEffect(() => {
    const cacheDraft = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 's'
      ) {
        return;
      }
      event.preventDefault();

      const baseline = baselineRef.current;
      const editor = bodyEditorRef.current;
      if (!baseline || !editor || editor.isDestroyed) {
        return;
      }
      const currentDocument = editor.getJSON();
      updateResourceEditorDraft({
        resourceId,
        title,
        baselineTitle: baseline.originalName,
        content: serializedEditorContent(editor),
        bodyChanged: isDocumentChanged(
          baseline.comparableDocument,
          currentDocument
        ),
      });
    };

    document.addEventListener('keydown', cacheDraft);
    return () => document.removeEventListener('keydown', cacheDraft);
  }, [baselineRef, bodyEditorRef, resourceId, title]);
}
