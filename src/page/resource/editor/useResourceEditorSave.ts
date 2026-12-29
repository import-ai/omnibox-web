import {
  type OmniboxEditorCommentSelection,
  tiptapJsonToMarkdown,
} from '@import-ai/omnibox-editor';
import { useCallback, useEffect, useRef } from 'react';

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

type BodyEditor = OmniboxEditorCommentSelection['editor'];

interface UseResourceEditorSaveInput {
  app: App;
  pastePending?: { current: unknown };
  refreshImages?: (editor: BodyEditor) => boolean;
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
  pastePending,
  refreshImages,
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
  const savingRef = useRef(false);
  const currentTitle = useRef(title);
  currentTitle.current = title;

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
      if (
        pastePending?.current ||
        savingRef.current ||
        !baseline ||
        !editor ||
        editor.isDestroyed
      ) {
        return;
      }

      if (refreshImages?.(editor)) return;
      const currentDocument = editor.getJSON();
      const prepared = imagesForSave(
        currentDocument,
        window.location.origin + '/' + namespaceId + '/' + resourceId
      );
      const hash = prepared.ids.length
        ? baseline.originalContentHash
        : contentHash;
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

      if (decision.bodyChanged && prepared.ids.length) {
        decision.payload.attachment_import_ids = prepared.ids;
      }
      savingRef.current = true;
      const path = '/namespaces/' + namespaceId + '/resources/' + resourceId;
      const persist = async () => {
        try {
          // A newly created resource can be displayed from a list entry
          // before its detail (including content_hash) is hydrated.
          if (decision.payload.attachment_import_ids && !hash) {
            const doc = editor.state?.doc;
            const current: Resource = await http.get(path);
            if (
              baselineRef.current !== baseline ||
              bodyEditorRef.current !== editor ||
              editor.isDestroyed
            )
              return;
            if (
              pastePending?.current ||
              editor.state?.doc !== doc ||
              currentTitle.current !== title ||
              !current.content_hash ||
              (current.content ?? '') !== baseline.originalContent ||
              (decision.nameChanged && current.name !== baseline.originalName)
            ) {
              onImageConflict?.();
              return;
            }
            decision.payload.expected_content_hash = current.content_hash;
            Object.assign(decision.payload, getAnchorSync());
          }
          const delta: Resource = decision.payload.attachment_import_ids
            ? await http.patch(path, decision.payload, { timeout: 60000 })
            : await http.patch(path, decision.payload);
          app.fire('update_resource', delta);
          if (
            baselineRef.current !== baseline ||
            bodyEditorRef.current !== editor ||
            editor.isDestroyed
          )
            return;
          onResource(delta);
          finishEditing(onSuccess);
        } catch {
          // The request client owns the error toast. Preserve the draft for retry.
        } finally {
          savingRef.current = false;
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
      namespaceId,
      onResource,
      onImageConflict,
      pastePending,
      refreshImages,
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
