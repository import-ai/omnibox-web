import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

import { captureBusiness } from './businessEvents';
import {
  displayAttempt,
  type ErrorDisplay,
  recordDisplay,
  snapshotToast,
} from './chatDisplay';
import { chatErrorDetails } from './chatErrors';

export function VisibleChatError({
  data,
  children,
  toastSnapshot,
}: {
  data: ErrorDisplay;
  children?: React.ReactNode;
  toastSnapshot?: ReturnType<typeof snapshotToast>;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const latest = useRef(data);
  latest.current = data;
  const attempt = toastSnapshot ? undefined : displayAttempt(data);
  const { chatId, messageId, requestId, surface } = data;
  const identity = JSON.stringify([
    attempt,
    chatId,
    messageId,
    requestId,
    surface,
    data.notice,
  ]);
  const seen = useRef<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let live = true;
    const toastEl = el.closest<HTMLElement>('[data-sonner-toast]');
    const styles = new MutationObserver(() => watch());
    const observer = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      if (
        !live ||
        !entry?.isIntersecting ||
        !entry.intersectionRatio ||
        document.hidden ||
        !el.isConnected ||
        seen.current === identity
      )
        return;
      if (
        toastEl &&
        (toastEl.dataset.removed === 'true' ||
          (toastEl.dataset.visible === 'false' &&
            toastEl.dataset.expanded !== 'true'))
      )
        return;
      for (
        let parent: HTMLElement | null = el;
        parent;
        parent = parent.parentElement
      ) {
        const style = getComputedStyle(parent);
        if (
          style.visibility === 'hidden' ||
          style.display === 'none' ||
          style.opacity === '0'
        )
          return;
        if (!toastEl) break;
      }
      const capture = (props: Parameters<typeof captureBusiness>[1]) =>
        captureBusiness('chat_error', props) !== undefined;
      if (toastSnapshot) {
        const props = toastSnapshot();
        if (props && !capture(props)) return;
      } else if (recordDisplay(latest.current, capture, attempt) === false)
        return;
      seen.current = identity;
      observer.disconnect();
      styles.disconnect();
    });
    const watch = () => {
      observer.disconnect();
      if (live && !document.hidden && seen.current !== identity)
        observer.observe(el);
    };
    if (toastEl) {
      for (
        let node: HTMLElement | null = toastEl;
        node;
        node = node.parentElement
      ) {
        styles.observe(node, {
          attributes: true,
          attributeFilter: [
            'data-expanded',
            'data-visible',
            'data-removed',
            'data-mounted',
            'style',
            'class',
          ],
        });
      }
      toastEl.addEventListener('transitionend', watch);
      toastEl.addEventListener('animationend', watch);
    }
    watch();
    document.addEventListener('visibilitychange', watch);
    window.addEventListener('chat-analytics-ready', watch);
    return () => {
      live = false;
      observer.disconnect();
      styles.disconnect();
      toastEl?.removeEventListener('transitionend', watch);
      toastEl?.removeEventListener('animationend', watch);
      document.removeEventListener('visibilitychange', watch);
      window.removeEventListener('chat-analytics-ready', watch);
    };
  }, [identity, attempt, toastSnapshot]);
  return <span ref={ref}>{children ?? data.text}</span>;
}
export function chatErrorToast(
  text: string,
  error?: unknown,
  context: Pick<ErrorDisplay, 'chatId' | 'requestId' | 'messageId'> = {},
  raw = false,
  options?: Parameters<typeof toast.error>[1]
) {
  const data: ErrorDisplay = {
    ...context,
    surface: 'toast',
    code: chatErrorDetails(error).code,
    text: raw ? '[redacted]' : text,
  };
  return toast.error(
    <VisibleChatError data={data} toastSnapshot={snapshotToast(data)}>
      {text}
    </VisibleChatError>,
    options
  );
}
