import { t } from 'i18next';
import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { v4 as uuid } from 'uuid';
import { create } from 'zustand';

export type GuideRequest = { id: string; taskModule: 'tasks' | 'gift' };
type Guide = GuideRequest & {
  namespaceId: string;
  phase: 'locating' | 'visible' | 'menu';
};

interface GuideState {
  guide: Guide | null;
  start: (namespaceId: string, request: GuideRequest) => void;
  dismiss: () => void;
}

export const useUploadGuide = create<GuideState>((set, get) => ({
  guide: null,
  start(namespaceId, request) {
    if (get().guide?.id === request.id) return;
    set({ guide: { ...request, namespaceId, phase: 'locating' } });
  },
  dismiss() {
    if (get().guide) set({ guide: null });
  },
}));

export function createGuideRequest(
  taskModule: GuideRequest['taskModule']
): GuideRequest {
  const { guide } = useUploadGuide.getState();
  if (guide && guide.phase !== 'menu' && guide.taskModule === taskModule)
    return guide;
  return { id: uuid(), taskModule };
}

export function useGuideAnchor(
  namespaceId: string,
  spaceType: string,
  busy: boolean
) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const guide = useUploadGuide(s =>
    spaceType === 'private' && s.guide?.namespaceId === namespaceId
      ? s.guide
      : null
  );
  const dismiss = useUploadGuide(s => s.dismiss);
  useEffect(() => {
    if (!guide || guide.phase === 'menu') return;
    if (busy) {
      dismiss();
      toast.info(t('inviteReferral.tasks.uploadBusy'));
      return;
    }
    if (guide.phase !== 'locating') return;
    let frame: number;
    const locate = () => {
      const button = buttonRef.current;
      if (!button || useUploadGuide.getState().guide !== guide) return;
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      // The drawer or the Resources tab may still be sliding into view.
      const { left, top, width, height } = button.getBoundingClientRect();
      if (
        !width ||
        !height ||
        !button.contains(
          document.elementFromPoint(left + width / 2, top + height / 2)
        )
      ) {
        frame = requestAnimationFrame(locate);
        return;
      }
      useUploadGuide.setState({ guide: { ...guide, phase: 'visible' } });
    };
    frame = requestAnimationFrame(locate);
    return () => cancelAnimationFrame(frame);
  }, [guide, busy, dismiss]);

  function onMenuChange(open: boolean) {
    if (!guide) return;
    if (open) useUploadGuide.setState({ guide: { ...guide, phase: 'menu' } });
    else dismiss();
  }

  return { buttonRef, guide, onMenuChange };
}

// Keep dismissal active even while the resource tree is still loading.
export function useGuideDismissal() {
  const guide = useUploadGuide(s => s.guide);
  const dismiss = useUploadGuide(s => s.dismiss);
  useEffect(() => {
    if (!guide || guide.phase === 'menu') return;
    const timeout =
      guide.phase === 'locating'
        ? window.setTimeout(() => {
            dismiss();
            toast.info(t('inviteReferral.tasks.uploadPath'));
          }, 5000)
        : undefined;
    const outside = (e: PointerEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest(
          '[data-upload-guide-anchor], [data-business-target="referral_task"][data-product-value="file_uploaded"]'
        )
      )
        return;
      dismiss();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [guide, dismiss]);
}
