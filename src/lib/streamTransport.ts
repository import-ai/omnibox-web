import { behaviorRequestHeaders } from '@/lib/behaviorRequest';
import { chatErrorDetails, isChatCancellation } from '@/lib/chatErrors';

import {
  captureAtomic,
  httpRoute,
  isPageUnloading,
  requestOutcome,
} from './atomicEvents';
import { currentClickId } from './buttonInteraction';
import { posthogEventHeaders } from './posthogEvent';

function networkFailure(error: unknown, code: string) {
  if (isChatCancellation(error)) return error;
  const details = chatErrorDetails(error);
  return Object.assign(new Error(details.message || 'Network Error'), details, {
    code,
  });
}

export function createStreamTransport(
  url: string,
  body: Record<string, any>,
  callback: (data: string) => Promise<void>,
  cancelUrl: string,
  onOpen?: () => void,
  posthogEventId?: string
) {
  let behaviorHeaders: Record<string, string> | undefined;
  let isAborted = false;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let controller: AbortController | undefined;
  // Cursor of the last event delivered to the callback. A repeated event is
  // skipped so a resume replay cannot append the same delta twice.
  let lastEventId: string | undefined;
  let lastResponseType: string | undefined;
  const deliveredEventIds = new Set<string>();

  const eventIdOf = (data: string) => {
    try {
      const parsed: unknown = JSON.parse(data);
      if (parsed && typeof parsed === 'object' && 'event_id' in parsed) {
        const eventId = (parsed as { event_id?: unknown }).event_id;
        if (typeof eventId === 'string' && eventId) return eventId;
      }
    } catch {
      // Not every SSE payload is JSON; leave it without a cursor.
    }
    return undefined;
  };

  const deliver = async (data: string) => {
    const eventId = eventIdOf(data);
    if (eventId && deliveredEventIds.has(eventId)) return;
    await callback(data);
    try {
      lastResponseType = (JSON.parse(data) as { response_type?: string })
        .response_type;
    } catch {
      /* Non-JSON payloads have no terminal marker. */
    }
    if (eventId) {
      deliveredEventIds.add(eventId);
      lastEventId = eventId;
    }
  };

  return {
    start: async () => {
      if (isAborted) return;
      const started = performance.now();
      let status: number | undefined;
      let failure: unknown;
      try {
        behaviorHeaders ??= behaviorRequestHeaders('POST', url, body);
        const token = localStorage.getItem('token') || '';
        controller = new AbortController();
        const requestId =
          typeof body.client_request_id === 'string'
            ? body.client_request_id
            : undefined;
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            ...behaviorHeaders,
            ...(url.startsWith('/api/v1/') &&
              posthogEventHeaders(posthogEventId)),
            'Content-Type': 'application/json',
            'X-Chat-Filter-Codes': '1',
            'X-Client-Platform': behaviorHeaders['X-Client-Platform'] || 'web',
            'X-Timezone':
              Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            ...(requestId ? { 'X-Request-Id': requestId } : {}),
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        }).catch(error => {
          throw networkFailure(error, 'STREAM_CONNECTION_FAILED');
        });
        status = response.status;
        if (!response.ok) {
          let payload: unknown;
          try {
            payload = await response.json();
          } catch {
            // Keep a safe transport fallback for non-JSON responses.
          }
          const details = chatErrorDetails(payload);
          throw Object.assign(
            new Error(details.message || 'Failed to fetch from wizard'),
            details,
            { status: response.status }
          );
        }
        reader = response.body?.getReader();
        if (!reader) {
          throw new Error('Response body is not readable');
        }
        onOpen?.();
        const decoder = new TextDecoder();
        let buffer: string = '';

        try {
          while (!isAborted) {
            const { done, value } = await reader.read().catch(error => {
              throw networkFailure(error, 'STREAM_READ_FAILED');
            });
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            while (!isAborted) {
              const lineEnd = buffer.indexOf('\n');
              if (lineEnd == -1) break;

              const line = buffer.slice(0, lineEnd).trim();
              buffer = buffer.slice(lineEnd + 1);

              if (line.startsWith('data:')) {
                const data = line.slice(5).trim();
                await deliver(data);
              }
            }
          }
        } finally {
          try {
            await reader.cancel();
          } catch {
            // reader may already be closed by destroy/cancel.
          }
        }
      } catch (error) {
        failure = error;
        if (!isAborted) throw error;
      } finally {
        captureAtomic(
          'api_request_ended',
          {
            http_request_method: 'POST',
            http_route: httpRoute(url),
            http_response_status_code: status,
            transport: 'stream',
            ...(isAborted
              ? { outcome: 'aborted' as const, error_type: 'aborted' }
              : failure === undefined
                ? { outcome: 'ok' as const }
                : status && status >= 400
                  ? { outcome: 'error' as const, error_type: `http_${status}` }
                  : requestOutcome(failure)),
            duration_ms: performance.now() - started,
          },
          { parentEventId: posthogEventId ?? null, unload: isPageUnloading() }
        );
      }
    },
    destroy: () => {
      isAborted = true;
      controller?.abort();
      void reader?.cancel().catch(() => undefined);
    },
    getLastEventId: () => lastEventId,
    getLastResponseType: () => lastResponseType,
    isDetached: () => isAborted,
    cancel: async () => {
      const token = localStorage.getItem('token') || '';
      const response = await fetch(cancelUrl, {
        method: 'POST',
        headers: {
          ...(cancelUrl.startsWith('/api/v1/') &&
            posthogEventHeaders(currentClickId())),
          'Content-Type': 'application/json',
          'X-Chat-Filter-Codes': '1',
          'X-Client-Platform': 'web',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ conversation_id: body.conversation_id }),
      });
      if (!response.ok)
        throw new Error(`Stream cancel failed: ${response.status}`);
      isAborted = true;
      controller?.abort();
      try {
        await reader?.cancel();
      } catch {
        /* The server already accepted cancellation. */
      }
    },
  };
}
