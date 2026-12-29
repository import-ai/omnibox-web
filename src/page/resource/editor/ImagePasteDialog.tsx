import { contentToTiptapJson } from '@import-ai/omnibox-editor';
import type { Editor } from '@tiptap/core';
import { type ClipboardEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { v4 as uuidv4 } from 'uuid';

import { Button } from '@/components/Button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Spinner } from '@/components/ui/Spinner';
import { http } from '@/lib/request';

import {
  expiredImagePlan,
  type ImagePaste,
  imagesForSave,
  interceptImagePaste,
} from './imagePaste';

type Pending = ImagePaste & {
  operationId: string;
  namespaceId: string;
  resourceId: string;
  refresh?: boolean;
};

export function useImagePaste(
  namespaceId: string,
  resourceId: string,
  title: string,
  enabled: boolean
) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<Pending | null>(null);
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const request = useRef<AbortController | null>(null);
  const active = useRef<Pending | null>(null);

  function close() {
    request.current?.abort();
    request.current = null;
    active.current = null;
    setPending(null);
  }
  useEffect(() => {
    setPending(null);
    return () => {
      request.current?.abort();
      request.current = null;
      active.current = null;
    };
  }, [namespaceId, resourceId]);

  function refresh(editor: Editor) {
    const linkBase =
      window.location.origin + '/' + namespaceId + '/' + resourceId;
    if (!enabled) {
      if (!imagesForSave(editor.getJSON(), linkBase).ids.length) return false;
      toast.error(t('actions.paste_images_unsupported'));
      return true;
    }
    const plan = expiredImagePlan(editor, linkBase);
    if (!plan) return false;
    const next = {
      ...plan,
      operationId: uuidv4(),
      namespaceId,
      resourceId,
      refresh: true,
    };
    active.current = next;
    setState('ready');
    setPending(next);
    return true;
  }

  function paste(editor: Editor | null, event: ClipboardEvent) {
    if (
      !editor ||
      editor.isDestroyed ||
      !editor.view.dom.contains(event.target as Node)
    )
      return;
    if (active.current) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    try {
      const plan = interceptImagePaste(
        editor,
        event.nativeEvent,
        window.location.origin + '/' + namespaceId + '/' + resourceId,
        text => contentToTiptapJson(text)
      );
      if (!plan) return;
      if (!plan.sources.length) {
        if (!plan.insert([])) toast.error(t('actions.paste_images_stale'));
        return;
      }
      const next = { ...plan, operationId: uuidv4(), namespaceId, resourceId };
      active.current = next;
      setState('ready');
      setPending(next);
    } catch {
      event.preventDefault();
      event.stopPropagation();
      toast.error(t('actions.paste_images_error'));
    }
  }

  async function accept(withImages: boolean) {
    const current = active.current;
    if (
      !current ||
      (withImages && !enabled) ||
      current.namespaceId !== namespaceId ||
      current.resourceId !== resourceId ||
      request.current
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setState('busy');
    try {
      const result = withImages
        ? await http.post(
            '/namespaces/' +
              namespaceId +
              '/resources/' +
              resourceId +
              '/attachment-imports/prepare',
            { operation_id: current.operationId, sources: current.sources },
            { signal: controller.signal, timeout: 60000, mute: true }
          )
        : null;
      if (active.current !== current || controller.signal.aborted) return;
      if (withImages && !Array.isArray(result?.items))
        throw new Error('Image import not available');
      if (!current.insert(withImages ? result.items : null))
        toast.error(t('actions.paste_images_stale'));
      else if (current.refresh)
        toast.info(t('actions.paste_images_save_again'));
      close();
    } catch {
      if (active.current === current && !controller.signal.aborted)
        setState('failed');
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  const busy = state === 'busy';
  const dialog =
    pending &&
    pending.namespaceId === namespaceId &&
    pending.resourceId === resourceId ? (
      <AlertDialog
        open
        onOpenChange={open => {
          if (!open) close();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('actions.paste_images_title', {
                count: pending.sources.length,
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('actions.paste_images_description', {
                title: title || t('actions.paste_images_untitled'),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pending.refresh && (
            <p className="text-sm">{t('actions.paste_images_expired')}</p>
          )}
          <div className="flex max-h-48 flex-wrap gap-2 overflow-auto">
            {pending.previews.map(src => (
              <img
                key={src}
                src={src}
                alt=""
                referrerPolicy="no-referrer"
                className="h-20 w-20 rounded-md object-contain"
              />
            ))}
          </div>
          {!enabled && (
            <p role="alert" className="text-sm">
              {t('actions.paste_images_unsupported')}
            </p>
          )}
          {state === 'failed' && (
            <p role="alert" className="text-sm text-destructive">
              {t('actions.paste_images_error')}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('actions.paste_images_cancel')}
            </AlertDialogCancel>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => void accept(false)}
            >
              {t('actions.paste_images_skip')}
            </Button>
            {enabled && (
              <Button disabled={busy} onClick={() => void accept(true)}>
                {busy ? <Spinner /> : null}
                {t(
                  busy
                    ? 'actions.paste_images_wait'
                    : state === 'failed'
                      ? 'actions.paste_images_retry'
                      : 'actions.paste_images_confirm'
                )}
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    ) : null;
  return { paste, dialog, active, refresh };
}
