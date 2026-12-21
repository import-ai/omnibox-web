import { useEffect, useRef } from 'react';
import { toast } from 'sonner';

import { captureBusiness } from './businessEvents';
import {
  displayAttempt,
  type ErrorDisplay,
  recordDisplay,
} from './chatDisplay';
import { chatErrorDetails } from './chatErrors';

export function VisibleChatError({
  data,
  children,
}: {
  data: ErrorDisplay;
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const latest = useRef(data);
  latest.current = data;
  const attempt = displayAttempt(data);
  const { chatId, messageId, requestId, surface } = data;
  const identity = JSON.stringify([
    attempt,
    chatId,
    messageId,
    requestId,
    surface,
  ]);
  const seen = useRef<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let live = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (
        !live ||
        !entry?.isIntersecting ||
        !entry.intersectionRatio ||
        document.hidden ||
        !el.isConnected ||
        seen.current === identity
      )
        return;
      if (getComputedStyle(el).visibility === 'hidden') return;
      seen.current = identity;
      observer.disconnect();
      recordDisplay(
        latest.current,
        props => captureBusiness('chat_error', props),
        attempt
      );
    });
    const watch = () => {
      observer.disconnect();
      if (!document.hidden && seen.current !== identity) observer.observe(el);
    };
    watch();
    document.addEventListener('visibilitychange', watch);
    return () => {
      live = false;
      observer.disconnect();
      document.removeEventListener('visibilitychange', watch);
    };
  }, [identity, attempt]);
  return <span ref={ref}>{children ?? data.text}</span>;
}
export function chatErrorToast(
  text: string,
  error?: unknown,
  context: Pick<ErrorDisplay, 'chatId' | 'requestId' | 'messageId'> = {},
  raw = false,
  options?: Parameters<typeof toast.error>[1]
) {
  return toast.error(
    <VisibleChatError
      data={{
        ...context,
        surface: 'toast',
        code: chatErrorDetails(error).code,
        text: raw ? '[redacted]' : text,
      }}
    >
      {text}
    </VisibleChatError>,
    options
  );
}
