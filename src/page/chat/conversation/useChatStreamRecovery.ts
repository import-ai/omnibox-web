import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';

import {
  chatErrorDetails,
  isChatCancellation,
  isTransientChatError,
} from '@/lib/chatErrors';
import { isChatOpen, recordChatStep } from '@/lib/chatSteps';
import type { MessageOperator } from '@/page/chat/core/messageOperator';
import {
  type ChatBOSResponse,
  MessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse';
import type { ConversationDetail } from '@/page/chat/core/types/conversation';

import {
  activeLeaf,
  adoptAcceptedRequest,
  findAcceptedRequest,
  hasUnfinishedTurn,
  interruptionPlan,
  isLocalRequestMessage,
  isLocalUserRequestMessage,
  isReplyComplete,
  mergeRecoverySnapshot,
  missingToolDetails,
  recoveryAnchor,
  resumeStreamCursor,
  type SnapshotQuery,
  snapshotQuery,
  snapshotRevisions,
  type StreamState,
} from './chatStreamRecovery';

const MAX_RECOVERY_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 8000;

export interface RecoverableStream {
  cancel?: () => Promise<void>;
  destroy?: () => void;
  getLastEventId?: () => string | undefined;
}

export interface ResumableStream extends RecoverableStream {
  start: () => Promise<void>;
  getLastResponseType?: () => string | undefined;
}

interface ChatStreamRecoveryOptions {
  conversationId: string;
  scopeKey?: string;
  conversationRef: MutableRefObject<ConversationDetail>;
  setConversation: Dispatch<SetStateAction<ConversationDetail>>;
  messageOperator: MessageOperator;
  askAbortRef: MutableRefObject<(() => Promise<void>) | null>;
  detachStreamRef: MutableRefObject<(() => void) | null>;
  onUnavailable?: () => void;
  loadSnapshot: (query: SnapshotQuery) => Promise<ConversationDetail>;
  loadToolDetails?: (
    ids: string[]
  ) => Promise<{ mapping: ConversationDetail['mapping'] }>;
  createResumeStream: (
    lastEventId?: string,
    onOpen?: () => void,
    onUserMessage?: (event: ChatBOSResponse) => void,
    ownsDraft?: () => boolean
  ) => ResumableStream;
}

interface PendingEdit {
  pendingRequestId: string;
  branchNodeId: string | null;
  onAccepted: () => void;
  ownsDraft?: () => boolean;
}

interface RecoverOptions {
  branchNodeId?: string | null;
  initialConversation?: ConversationDetail;
  // Local user message whose delivery is in doubt.
  pendingRequestId?: string;
  // Cursor of the stream this page was reading.
  cursor?: string;
  // A page resumed, so the local reader must be dropped even if it looks
  // alive; browsers can leave a suspended fetch without an error.
  force?: boolean;
}

function isOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function delay(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}

function isUnavailable(error: unknown) {
  const { status } = chatErrorDetails(error);
  return status === 401 || status === 403 || status === 404;
}

export default function useChatStreamRecovery(
  options: ChatStreamRecoveryOptions
) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [streamState, setStreamState] = useState<StreamState>('connected');
  const [streamActive, setStreamActive] = useState(false);
  const stateRef = useRef<StreamState>('connected');
  const cursorRef = useRef<string | undefined>(undefined);
  const activeStreamRef = useRef<RecoverableStream | undefined>(undefined);
  const pendingEditRef = useRef<PendingEdit | undefined>(undefined);
  const runningRef = useRef(false);
  const suppressedRef = useRef(false);
  const generationRef = useRef(0);
  const destroyedRef = useRef(false);

  const updateState = useCallback((next: StreamState) => {
    if (stateRef.current === next) return;
    stateRef.current = next;
    setStreamState(next);
  }, []);

  const releaseStream = useCallback(() => {
    setStreamActive(false);
    const current = optionsRef.current;
    const active = activeStreamRef.current;
    if (!active) return;
    if (current.askAbortRef.current === active.cancel) {
      current.askAbortRef.current = null;
    }
    if (current.detachStreamRef.current === active.destroy) {
      current.detachStreamRef.current = null;
    }
    activeStreamRef.current = undefined;
  }, []);

  // Track a stream started elsewhere (a send or the bootstrap resume) so a
  // later recovery can read its cursor and close the reader.
  const track = useCallback((stream: RecoverableStream, edit?: PendingEdit) => {
    activeStreamRef.current = stream;
    setStreamActive(true);
    pendingEditRef.current = edit;
  }, []);

  const settleEdit = useCallback((requestId?: string, accepted = false) => {
    const edit = pendingEditRef.current;
    if (!edit || edit.pendingRequestId !== requestId) return;
    pendingEditRef.current = undefined;
    if (accepted) edit.onAccepted();
  }, []);

  const untrack = useCallback((stream: RecoverableStream) => {
    if (activeStreamRef.current !== stream) return;
    activeStreamRef.current = undefined;
    setStreamActive(false);
  }, []);

  const captureCursor = useCallback(() => {
    const cursor = activeStreamRef.current?.getLastEventId?.();
    if (cursor) cursorRef.current = cursor;
    return cursorRef.current;
  }, []);

  const markUndelivered = useCallback(
    (requestId: string) => {
      // The message can be sent again, so this attempt is over.
      if (isChatOpen(requestId))
        recordChatStep(
          'turn_ended',
          { requestId },
          { outcome: 'failed', error_code: 'stream_send_failed' }
        );
      optionsRef.current.messageOperator.error(
        {
          response_type: 'error',
          message: 'Message not delivered',
          code: 'stream_send_failed',
        },
        requestId
      );
      updateState('interrupted');
    },
    [updateState]
  );

  const markInterrupted = useCallback(
    (error?: unknown, conversation?: ConversationDetail) => {
      const { conversationRef, messageOperator } = optionsRef.current;
      const plan = interruptionPlan(conversation ?? conversationRef.current);
      const details = chatErrorDetails(error);
      if (plan) {
        let messageId = plan.messageId;
        if (plan.assistantParentId) {
          // Reuse the local reply an earlier interruption pass added under the
          // same parent instead of stacking a second one.
          const existing = Object.values(conversationRef.current.mapping).find(
            message =>
              message.parent_id === plan.assistantParentId &&
              message.message.role === OpenAIMessageRole.ASSISTANT &&
              isLocalRequestMessage(message)
          );
          messageId = existing?.id ?? uuidv4();
          // Re-adding keeps the view on the reply (the merge above may have
          // moved it to the server's question) and resets its status so the
          // error below is applied once more.
          messageOperator.add({
            response_type: 'bos',
            id: messageId,
            role: OpenAIMessageRole.ASSISTANT,
            parentId: plan.assistantParentId,
            created_at: existing?.created_at ?? new Date().toISOString(),
            // Client-only: snapshot/refresh must look below its parent,
            // never use it as a server branch.
            attrs: { client_request_id: messageId },
          });
        }
        messageOperator.error(
          {
            response_type: 'error',
            message: details.message || 'Stream interrupted',
            code: details.code ?? 'stream_interrupted',
            status: details.status,
          },
          messageId
        );
      }
      updateState('interrupted');
    },
    [updateState]
  );

  const mergeSnapshot = useCallback(
    async (
      snapshot: ConversationDetail,
      revisions: Record<string, number>,
      anchor: ReturnType<typeof recoveryAnchor>,
      requestId?: string,
      stale: () => boolean = () => false,
      ownsDraft?: () => boolean
    ) => {
      const { loadToolDetails, conversationRef } = optionsRef.current;
      if (loadToolDetails && ownsDraft?.() !== false) {
        const ids = missingToolDetails(
          conversationRef.current,
          snapshot,
          anchor
        );
        for (let i = 0; i < ids.length; i += 50) {
          const batch = ids.slice(i, i + 50);
          const details = await loadToolDetails(batch).catch(async error => {
            const { code, status } = chatErrorDetails(error);
            // Retry only this batch once, before its summary becomes history.
            if (
              isChatCancellation(error) ||
              (!isTransientChatError(error) &&
                code !== 'ECONNABORTED' &&
                (status ?? 0) < 500)
            )
              return;
            await delay(200);
            if (stale() || ownsDraft?.() === false) return;
            return loadToolDetails(batch).catch(() => undefined);
          });
          if (stale()) return;
          // Missing tool details must not prevent recovery of the answer itself.
          if (!details) break;
          const mapping = { ...snapshot.mapping };
          for (const id of batch) {
            const full = details.mapping[id];
            if (full)
              mapping[id] = { ...mapping[id], ...full, details_loaded: true };
          }
          snapshot = { ...snapshot, mapping };
        }
      }
      optionsRef.current.setConversation(previous => {
        if (stale() || previous.id !== snapshot.id) return previous;
        const ownsBranch = ownsDraft?.() !== false;
        const merged = mergeRecoverySnapshot(
          previous,
          snapshot,
          revisions,
          ownsBranch ? anchor : null
        );
        const reconciled = requestId
          ? adoptAcceptedRequest(merged, requestId)
          : merged;
        if (ownsBranch) return reconciled;
        // Reconcile the delivery without replacing the branch hosting a newer draft.
        return {
          ...previous,
          mapping: reconciled.mapping,
        };
      });
    },
    []
  );

  const resumeOnce = useCallback(
    async (
      cursor: string | undefined,
      stale: () => boolean,
      onUserMessage?: (event: ChatBOSResponse) => void,
      ownsDraft?: () => boolean
    ) => {
      const current = optionsRef.current;
      const onOpen = () => {
        if (!stale()) updateState('connected');
      };
      const stream = ownsDraft
        ? current.createResumeStream(cursor, onOpen, onUserMessage, ownsDraft)
        : current.createResumeStream(cursor, onOpen, onUserMessage);
      activeStreamRef.current = stream;
      setStreamActive(true);
      current.askAbortRef.current = stream.cancel ?? null;
      current.detachStreamRef.current = stream.destroy ?? null;
      try {
        await stream.start();
        return ['done', 'error', 'stopped'].includes(
          stream.getLastResponseType?.() ?? ''
        );
      } finally {
        if (!stale()) {
          const lastEventId = stream.getLastEventId?.();
          if (lastEventId) cursorRef.current = lastEventId;
        }
        if (activeStreamRef.current === stream) releaseStream();
      }
    },
    [releaseStream, updateState]
  );

  const recover = useCallback(
    async (params: RecoverOptions = {}) => {
      if (!optionsRef.current.conversationId || destroyedRef.current) return;
      if (suppressedRef.current || (runningRef.current && !params.force))
        return;

      const edit = pendingEditRef.current;
      if (
        edit &&
        (!params.pendingRequestId ||
          params.pendingRequestId === edit.pendingRequestId)
      ) {
        params = {
          ...params,
          pendingRequestId: edit.pendingRequestId,
          branchNodeId: edit.branchNodeId,
        };
      }

      const committed = optionsRef.current.conversationRef.current;
      const local = activeLeaf(committed)
        ? committed
        : (params.initialConversation ?? committed);
      if (!params.pendingRequestId && !hasUnfinishedTurn(local)) {
        if (stateRef.current !== 'connected') updateState('connected');
        return;
      }
      if (!isOnline()) {
        if (params.pendingRequestId || hasUnfinishedTurn(local))
          updateState('offline');
        return;
      }

      const generation = ++generationRef.current;
      const anchor = recoveryAnchor(local, params.pendingRequestId);
      const scope = optionsRef.current.scopeKey;
      const conversationId = optionsRef.current.conversationId;
      const stale = () =>
        destroyedRef.current ||
        suppressedRef.current ||
        optionsRef.current.scopeKey !== scope ||
        optionsRef.current.conversationId !== conversationId ||
        generationRef.current !== generation;
      runningRef.current = true;
      try {
        if (params.force || activeStreamRef.current) {
          captureCursor();
          activeStreamRef.current?.destroy?.();
          releaseStream();
        } else if (params.cursor) {
          cursorRef.current = params.cursor;
        }
        updateState('recovering');

        let attempt = 0;
        let cursorOverride = params.cursor;
        for (;;) {
          try {
            const before =
              attempt === 0
                ? local
                : optionsRef.current.conversationRef.current;
            const leafBefore = activeLeaf(before);
            const requestId =
              params.pendingRequestId ??
              (isLocalUserRequestMessage(leafBefore)
                ? leafBefore?.id
                : undefined);

            // Read the server only to decide whether the turn is still
            // running. Merging its text here would make the resume below
            // replay events this page already shows.
            const revisions = snapshotRevisions(before);
            const snapshot = await optionsRef.current.loadSnapshot(
              params.branchNodeId === null
                ? {}
                : params.branchNodeId
                  ? { branch_node_id: params.branchNodeId }
                  : snapshotQuery(before)
            );
            if (stale()) return;

            const localRequest = requestId
              ? before.mapping[requestId]
              : undefined;
            const resumeCursor =
              cursorOverride ??
              cursorRef.current ??
              resumeStreamCursor(
                params.branchNodeId !== undefined ? snapshot : before
              );

            const acceptedBefore =
              localRequest &&
              findAcceptedRequest(snapshot, localRequest, Boolean(edit));
            if (acceptedBefore) settleEdit(requestId, true);
            if (
              isReplyComplete(snapshot) &&
              (!localRequest || acceptedBefore)
            ) {
              await mergeSnapshot(
                snapshot,
                revisions,
                anchor,
                requestId,
                stale,
                edit?.ownsDraft
              );
              if (stale()) return;
              cursorRef.current = undefined;
              updateState('connected');
              return;
            }
            optionsRef.current.setConversation(previous => {
              if (stale() || previous.id !== snapshot.id) return previous;
              const mapping = { ...previous.mapping };
              let changed = false;
              for (const [id, server] of Object.entries(snapshot.mapping)) {
                const message = mapping[id];
                if (
                  message?.status !== MessageStatus.FAILED ||
                  message.attrs?.error_code !== 'stream_interrupted' ||
                  (message.localRevision ?? 0) !== (revisions[id] ?? 0)
                )
                  continue;
                const attrs = { ...message.attrs };
                delete attrs.error_message;
                delete attrs.error_code;
                delete attrs.error_status;
                changed = true;
                mapping[id] = { ...message, status: server.status, attrs };
              }
              return changed ? { ...previous, mapping } : previous;
            });
            cursorOverride = undefined;
            let acceptedDuringResume = false;
            const terminal = await resumeOnce(
              resumeCursor,
              stale,
              edit && requestId === edit.pendingRequestId
                ? event => {
                    if (stale() || event.attrs?.client_request_id !== requestId)
                      return;
                    acceptedDuringResume = true;
                    settleEdit(requestId, true);
                  }
                : undefined,
              edit?.ownsDraft
            );
            if (stale()) return;
            const current = optionsRef.current.conversationRef.current;
            const afterRevisions = snapshotRevisions(current);
            const after = await optionsRef.current.loadSnapshot(
              acceptedBefore && params.branchNodeId !== undefined
                ? { branch_node_id: acceptedBefore.id }
                : params.branchNodeId === null
                  ? {}
                  : params.branchNodeId && requestId
                    ? { branch_node_id: params.branchNodeId }
                    : snapshotQuery(current)
            );
            if (stale()) return;
            const acceptedAfter =
              localRequest &&
              findAcceptedRequest(after, localRequest, Boolean(edit));
            if (acceptedAfter) settleEdit(requestId, true);
            if (
              localRequest &&
              requestId &&
              !acceptedBefore &&
              !acceptedDuringResume &&
              !acceptedAfter &&
              isLocalRequestMessage(current.mapping[requestId])
            ) {
              cursorRef.current = undefined;
              settleEdit(requestId);
              markUndelivered(requestId);
              return;
            }
            await mergeSnapshot(
              after,
              afterRevisions,
              anchor,
              requestId,
              stale,
              edit?.ownsDraft
            );
            if (stale()) return;
            if (!terminal && activeLeaf(after) && !isReplyComplete(after)) {
              if (edit?.ownsDraft?.() === false) updateState('interrupted');
              else markInterrupted(undefined, after);
              return;
            }
            cursorRef.current = undefined;
            updateState('connected');
            return;
          } catch (error) {
            if (stale() || isChatCancellation(error)) return;
            if (isTransientChatError(error)) {
              if (!isOnline()) {
                updateState('offline');
                return;
              }
              attempt += 1;
              if (attempt >= MAX_RECOVERY_ATTEMPTS) {
                if (
                  edit &&
                  (pendingEditRef.current === edit ||
                    edit.ownsDraft?.() === false)
                ) {
                  updateState('interrupted');
                  return;
                }
                if (
                  isLocalUserRequestMessage(
                    activeLeaf(optionsRef.current.conversationRef.current)
                  )
                )
                  markUndelivered(
                    activeLeaf(optionsRef.current.conversationRef.current)!.id
                  );
                else
                  markInterrupted({
                    code: 'stream_interrupted',
                    message: chatErrorDetails(error).message,
                  });
                return;
              }
              updateState('recovering');
              await delay(Math.min(1000 * 2 ** (attempt - 1), MAX_BACKOFF_MS));
              if (stale()) return;
              continue;
            }
            if (isUnavailable(error)) {
              optionsRef.current.onUnavailable?.();
              updateState('connected');
              return;
            }
            if (
              edit &&
              (pendingEditRef.current === edit || edit.ownsDraft?.() === false)
            )
              updateState('interrupted');
            else markInterrupted(error);
            return;
          }
        }
      } finally {
        if (generationRef.current === generation) runningRef.current = false;
      }
    },
    [
      captureCursor,
      markInterrupted,
      markUndelivered,
      mergeSnapshot,
      releaseStream,
      resumeOnce,
      settleEdit,
      updateState,
    ]
  );

  // A new turn owns the stream: drop the previous cursor and stop recovering
  // a reply the user left behind.
  const reset = useCallback(() => {
    generationRef.current += 1;
    runningRef.current = false;
    suppressedRef.current = false;
    cursorRef.current = undefined;
    pendingEditRef.current = undefined;
    activeStreamRef.current?.destroy?.();
    releaseStream();
    updateState('connected');
  }, [releaseStream, updateState]);

  // The user stopped the turn: never bring it back on the next page resume.
  const stop = useCallback(() => {
    generationRef.current += 1;
    runningRef.current = false;
    suppressedRef.current = true;
    cursorRef.current = undefined;
    pendingEditRef.current = undefined;
    activeStreamRef.current?.destroy?.();
    releaseStream();
    updateState('connected');
  }, [releaseStream, updateState]);

  useEffect(() => {
    destroyedRef.current = false;
    return () => {
      destroyedRef.current = true;
      generationRef.current += 1;
      activeStreamRef.current?.destroy?.();
    };
  }, []);

  useEffect(() => {
    generationRef.current += 1;
    runningRef.current = false;
    activeStreamRef.current?.destroy?.();
    releaseStream();
    cursorRef.current = undefined;
    pendingEditRef.current = undefined;
    suppressedRef.current = false;
    updateState('connected');
  }, [options.conversationId, options.scopeKey, releaseStream, updateState]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      void recover({ force: true });
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void recover({ force: true });
    };
    const onOnline = () => {
      // No stream can be trusted across a network transition: drop the local
      // reader without canceling the server turn, then resume from its cursor.
      void recover({ force: true });
    };
    const onOffline = () => {
      const local = optionsRef.current.conversationRef.current;
      if (hasUnfinishedTurn(local) || stateRef.current !== 'connected') {
        updateState('offline');
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [options.conversationId, recover, updateState]);

  const isRecovering = useCallback(
    () => runningRef.current || stateRef.current === 'offline',
    []
  );
  const hasPendingEdit = useCallback(() => Boolean(pendingEditRef.current), []);
  return {
    streamState,
    streamActive,
    recover,
    reset,
    stop,
    track,
    untrack,
    settleEdit,
    hasPendingEdit,
    isRecovering,
  };
}
