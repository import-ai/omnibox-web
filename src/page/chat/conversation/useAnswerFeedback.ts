import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { v4 as uuid } from 'uuid';

import { WEB_BUILD_VERSION } from '@/const';
import { currentClickId, trackProductAction } from '@/lib/buttonInteraction';
import { http } from '@/lib/request';

import type { AnswerFeedback, MessageDetail } from '../core/types/conversation';
import { completedFeedbackAnswers } from '../messages/messageGroups';
import { createAnswerFeedbackStore, type SaveFeedback } from './answerFeedback';
import { getCurrentUserId } from './conversationCache';

type Failure = {
  response?: { status?: number; data?: { feedback?: AnswerFeedback } };
};
type Report = (
  id: string | null,
  result: 'saved' | 'failed' | 'denied'
) => void;

// A remount between a click and its receipt must join the same writer.
const pending = new Map<string, ReturnType<typeof createSession>>();

function wait(delay: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish, { once: true });
  });
}

function createSession(
  key: string,
  userId: string,
  namespaceId: string,
  conversationId: string
) {
  const base = `/namespaces/${namespaceId}/conversations/${conversationId}/messages`;
  const uncertain = new Set<string>();
  let revoked = false;
  let writes = 0;
  const current = () => !revoked && getCurrentUserId() === userId;

  function failure(id: string | null, denied: boolean) {
    if (!current()) return;
    if (denied) {
      revoked = true;
      uncertain.clear();
      if (pending.get(key) === session) pending.delete(key);
    }
    session.report?.(id, denied ? 'denied' : 'failed');
  }

  async function read(
    ids: string[],
    source: 'refresh' | 'receipt',
    signal?: AbortSignal
  ) {
    const { mapping }: { mapping: Record<string, MessageDetail> } =
      await http.get(`${base}/details`, {
        params: { ids: ids.join(',') },
        mute: true,
        timeout: 4000,
        signal,
        traceScopeValid: current,
        posthogEventId: undefined,
      });
    if (!current() || signal?.aborted) return;
    for (const id of ids) {
      const feedback = mapping[id]?.feedback;
      if (feedback) store.receive(id, feedback, source);
    }
  }

  function resolveWrite(id: string) {
    // A late receipt must not cancel a failed panel refresh waiting for reconnect.
    if (store.state(id) !== undefined) uncertain.delete(id);
  }

  const save: SaveFeedback = async (id, target, superseded, operation) => {
    if (!current()) throw new Error('Feedback scope changed');
    writes++;
    pending.set(key, session);
    const revision = store.confirmed(id)!.revision;
    try {
      const { feedback } = await http.put(
        `${base}/${id}/feedback`,
        {
          state: target,
          operation_id: operation?.operationId ?? uuid(),
        },
        {
          params: { expected_revision: revision },
          headers: {
            'X-Client-Version': WEB_BUILD_VERSION,
            ...(operation?.exposureId && {
              'X-PostHog-Exposure-Id': operation.exposureId,
            }),
          },
          posthogEventId: operation?.posthogEventId,
          timeout: 8000,
          mute: true,
          traceScopeValid: current,
        }
      );
      resolveWrite(id);
      return feedback;
    } catch (error) {
      if (!current()) throw error;
      const response = (error as Failure).response;
      const conflict = response?.data?.feedback;
      if (response?.status === 409 && conflict) {
        store.receive(id, conflict, 'receipt');
        resolveWrite(id);
        throw error;
      }
      if (response && ![408, 502, 503, 504].includes(response.status ?? 0))
        throw error;

      // A gateway timeout can precede the commit. Only read back the state.
      // A later choice still needs the first read to advance its base revision.
      for (const delay of [0, 1000, 3000, 5000]) {
        if (delay) {
          if (superseded.aborted) break;
          await wait(delay, superseded);
          if (superseded.aborted || !current()) break;
        }
        try {
          await read([id], 'receipt', delay ? superseded : undefined);
        } catch (readError) {
          const status = (readError as Failure).response?.status;
          if (status === 403 || status === 404) throw readError;
        }
        if (!current()) throw error;
        const latest = store.confirmed(id)!;
        if (latest.revision > revision) {
          resolveWrite(id);
          if (latest.state === target) return latest;
          throw error;
        }
      }
      uncertain.add(id);
      throw error;
    } finally {
      if (--writes === 0 && pending.get(key) === session) pending.delete(key);
    }
  };

  const store = createAnswerFeedbackStore(
    save,
    failure,
    id => {
      if (current()) session.report?.(id, 'saved');
    },
    (id, choice, previous, target, exposureId) => {
      const operationId = uuid();
      if (!current()) return { operationId };
      trackProductAction(`product:${choice}`, {
        chat_id: conversationId,
        message_id: id,
        operation_id: operationId,
        previous_state: previous,
        target_state: target,
        exposure_id: exposureId,
      });
      const posthogEventId = currentClickId();
      return posthogEventId
        ? { operationId, posthogEventId, exposureId }
        : { operationId };
    }
  );

  let reads: AbortController | undefined;
  function refresh(ids: string[]) {
    if (!ids.length || !current()) return;
    const { signal } = (reads ??= new AbortController());
    for (let offset = 0; offset < ids.length; offset += 50) {
      const batch = ids.slice(offset, offset + 50);
      batch.forEach(id => uncertain.delete(id));
      void read(batch, 'refresh', signal).catch((error: Failure) => {
        if (signal.aborted || !current()) return;
        if (error.response?.status === 403) {
          if (store.revokeAccess()) failure(null, true);
        } else if (error.response?.status !== 404) {
          batch.forEach(id => uncertain.add(id));
        }
      });
    }
  }

  const session = {
    store,
    refresh,
    requested: new Set<string>(),
    suspend() {
      reads?.abort();
      reads = undefined;
      session.requested.clear();
      store.invalidate();
    },
    report: undefined as Report | undefined,
    reconcile() {
      if (!uncertain.size || document.visibilityState === 'hidden') return;
      refresh([...uncertain]);
    },
  };
  return session;
}

export function useAnswerFeedback(
  namespaceId: string,
  conversationId: string,
  messages: MessageDetail[],
  generating: boolean,
  active: boolean,
  onUnavailable: () => void
) {
  const userId = getCurrentUserId();
  const { t } = useTranslation();
  const session = useMemo(() => {
    if (!userId || !namespaceId || !conversationId) return null;
    const key = JSON.stringify([userId, namespaceId, conversationId]);
    return (
      pending.get(key) ??
      createSession(key, userId, namespaceId, conversationId)
    );
  }, [userId, namespaceId, conversationId]);

  useLayoutEffect(() => {
    if (!session) return;
    if (!active) return session.suspend();
    return session.store.dismissNotices;
  }, [session, active]);

  useLayoutEffect(() => {
    if (!session || !active) return;
    const answers = completedFeedbackAnswers(messages, generating);
    const { store, requested } = session;
    store.sync(answers);
    session.report = (id, result) => {
      if (id && answers.some(answer => answer.id === id)) {
        if (result === 'saved')
          toast.success(t('chat.messages.actions.feedback_saved'));
        else toast.error(t('chat.messages.actions.feedback_failed'));
      }
      if (result === 'denied') onUnavailable();
    };
    const missing: string[] = [];
    for (const { id } of answers) {
      if (store.state(id) || requested.has(id)) continue;
      requested.add(id);
      missing.push(id);
    }
    session.refresh(missing);
    return () => {
      session.report = undefined;
    };
  }, [session, active, messages, generating, onUnavailable, t]);

  useEffect(() => {
    if (!session || !active) return;
    const { reconcile } = session;
    reconcile();
    window.addEventListener('online', reconcile);
    window.addEventListener('focus', reconcile);
    document.addEventListener('visibilitychange', reconcile);
    return () => {
      window.removeEventListener('online', reconcile);
      window.removeEventListener('focus', reconcile);
      document.removeEventListener('visibilitychange', reconcile);
    };
  }, [session, active]);
  return active && session ? session.store : null;
}
