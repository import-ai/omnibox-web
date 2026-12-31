import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { useEffect } from 'react';

import type App from '@/hooks/app.class';
import { takePendingChatPayload } from '@/lib/chatBridge';
import { reportChatError } from '@/lib/chatErrorTracking';
import { http } from '@/lib/request';
import {
  createChatInputDraft,
  getChatInputDraft,
  saveChatInputDraft,
  saveChatInputImageDraft,
} from '@/page/chat/chat-input/chatInputDraft';
import { createComposerState } from '@/page/chat/chat-input/composerState';
import type {
  ApprovalMode,
  ChatCreatePayload,
  SendMessageParams,
} from '@/page/chat/chat-input/types';
import { ChatMode } from '@/page/chat/chat-input/types';
import { resumeStream } from '@/page/chat/conversation/utils';
import type { MessageOperator } from '@/page/chat/core/messageOperator';
import { isTerminalMessageStatus } from '@/page/chat/core/types/chatResponse';
import type { ConversationDetail } from '@/page/chat/core/types/conversation';
import { getTitleFromConversationDetail } from '@/page/chat/utils';

import { activeLeaf, resumeStreamCursor } from './chatStreamRecovery';
import {
  clearCachedConversation,
  clearCachedConversationIfUnchanged,
  type ConversationCacheScope,
  getCachedConversationRevision,
  getCurrentUserId,
} from './conversationCache';
import { mergeHistoryPage } from './conversationHistory';
import {
  type ConversationLoadPhase,
  isConversationAccessDenied,
  shouldClearVisibleConversation,
  shouldInvalidateConversation,
} from './conversationLoadPolicy';

export const CHAT_CREATE_PAYLOAD_KEY = 'chat-create-payload';
const bootstrappedConversationIds = new Set<string>();
const openedConversationIds = new Set<string>();

export function resetConversationBootstrapState() {
  bootstrappedConversationIds.clear();
  openedConversationIds.clear();
}

interface ConversationBootstrapOptions {
  app: App;
  getConversation: () => ConversationDetail;
  askAbortRef: MutableRefObject<(() => Promise<void>) | null>;
  cacheScope: ConversationCacheScope;
  conversationId: string;
  messageOperator: MessageOperator;
  namespaceId: string;
  sendMessage: (params: SendMessageParams) => Promise<void>;
  detachActiveStream?: () => void;
  onResumeError?: (
    error: unknown,
    cursor?: string,
    initialConversation?: ConversationDetail
  ) => void;
  detachStreamRef?: { current: (() => void) | null };
  trackStream?: (stream: ReturnType<typeof resumeStream>) => void;
  untrackStream?: (stream: ReturnType<typeof resumeStream>) => void;
  setAccessDenied: Dispatch<SetStateAction<boolean>>;
  setConversation: Dispatch<SetStateAction<ConversationDetail>>;
  setInitialApprovalMode: Dispatch<SetStateAction<ApprovalMode | undefined>>;
  setInitialSendPending: (pending: boolean) => void;
  setSuppressInitialToolRestore: Dispatch<SetStateAction<boolean>>;
  userId: string;
}

interface ConversationBootstrapRuntime {
  destroyed: boolean;
  resumeFN?: ReturnType<typeof resumeStream>;
}

function emptyConversation(conversationId: string): ConversationDetail {
  return { id: conversationId, mapping: {} };
}

function isActiveRequest(
  options: ConversationBootstrapOptions,
  runtime: ConversationBootstrapRuntime
) {
  return !runtime.destroyed && getCurrentUserId() === options.cacheScope.userId;
}

function clearVisibleConversation(
  options: ConversationBootstrapOptions,
  runtime: ConversationBootstrapRuntime
) {
  const { app, askAbortRef, cacheScope, conversationId, setConversation } =
    options;
  clearCachedConversation(cacheScope, conversationId);
  runtime.resumeFN?.destroy();
  if (runtime.resumeFN) options.untrackStream?.(runtime.resumeFN);
  if (askAbortRef.current === runtime.resumeFN?.cancel) {
    askAbortRef.current = null;
  }
  setConversation(emptyConversation(conversationId));
  app.fire('chat:title:clear', { conversationId });
}

function invalidateFailedConversation(
  options: ConversationBootstrapOptions,
  runtime: ConversationBootstrapRuntime,
  phase: ConversationLoadPhase,
  error: unknown,
  expectedRevision: number | undefined
) {
  if (!shouldInvalidateConversation(phase, error)) return;
  if (
    shouldClearVisibleConversation({
      currentUserId: getCurrentUserId(),
      destroyed: runtime.destroyed,
      error,
      requestUserId: options.cacheScope.userId,
    })
  ) {
    clearVisibleConversation(options, runtime);
    return;
  }
  clearCachedConversationIfUnchanged(
    options.cacheScope,
    options.conversationId,
    expectedRevision
  );
}

async function loadConversation(
  options: ConversationBootstrapOptions,
  runtime: ConversationBootstrapRuntime,
  phase: ConversationLoadPhase,
  leafSource: 'state' | 'omit' = 'state'
): Promise<ConversationDetail | undefined> {
  const { app, cacheScope, conversationId, namespaceId, setConversation } =
    options;
  const expectedRevision = getCachedConversationRevision(
    cacheScope,
    conversationId
  );
  const before = options.getConversation();
  const revisions = Object.fromEntries(
    Object.entries(before.mapping).map(([id, message]) => [
      id,
      message.localRevision ?? 0,
    ])
  );
  try {
    const branchLeafId =
      leafSource === 'omit'
        ? undefined
        : phase === 'refresh'
          ? before.current_node
          : before.branch_leaf_id;
    const response: ConversationDetail = await http.get(
      `/namespaces/${namespaceId}/conversations/${conversationId}/messages`,
      {
        params: branchLeafId ? { branch_leaf_id: branchLeafId } : {},
      }
    );
    if (!isActiveRequest(options, runtime)) return undefined;

    const title = getTitleFromConversationDetail(response);
    if (title) app.fire('chat:title:update', { conversationId, title });
    setConversation(previous => {
      if (previous.branch_leaf_id !== before.branch_leaf_id) return previous;
      return mergeHistoryPage(previous, response, false, revisions);
    });
    return response;
  } catch (error) {
    if (isActiveRequest(options, runtime)) {
      reportChatError(error, {
        conversationId,
        channel: 'web',
        stage: 'history',
        clientState: 'loading_history',
      });
    }
    if (
      isActiveRequest(options, runtime) &&
      isConversationAccessDenied(error)
    ) {
      options.setAccessDenied(true);
    }
    invalidateFailedConversation(
      options,
      runtime,
      phase,
      error,
      expectedRevision
    );
    return undefined;
  }
}

function replyStillRunning(conversation: ConversationDetail) {
  const leaf = conversation.current_node
    ? conversation.mapping[conversation.current_node]
    : undefined;
  if (!leaf) return false;
  if (leaf.message.role !== 'assistant') return true;
  return !isTerminalMessageStatus(leaf.status);
}

function resumeLoadedConversation(
  options: ConversationBootstrapOptions,
  runtime: ConversationBootstrapRuntime,
  conversation: ConversationDetail,
  refreshLeaf: 'state' | 'omit' = 'state'
) {
  if (!isActiveRequest(options, runtime)) return;
  const { askAbortRef, conversationId, messageOperator, namespaceId } = options;
  runtime.resumeFN = resumeStream(
    conversationId,
    messageOperator,
    `/api/v1/namespaces/${namespaceId}/wizard/stream/resume`,
    resumeStreamCursor(conversation),
    {
      channel: 'web',
      leaf: activeLeaf(conversation),
      mapping: conversation.mapping,
    }
  );
  options.trackStream?.(runtime.resumeFN);
  const resumeFN = runtime.resumeFN;
  askAbortRef.current = runtime.resumeFN.cancel;
  if (options.detachStreamRef)
    options.detachStreamRef.current = resumeFN.destroy;
  let failed = false;
  void resumeFN
    .start()
    .catch(error => {
      failed = true;
      if (
        isActiveRequest(options, runtime) &&
        askAbortRef.current === resumeFN.cancel
      )
        options.onResumeError?.(
          error,
          resumeFN.getLastEventId?.(),
          conversation
        );
    })
    .finally(() => {
      const owned = askAbortRef.current === resumeFN.cancel;
      options.untrackStream?.(resumeFN);
      if (options.detachStreamRef?.current === resumeFN.destroy)
        options.detachStreamRef.current = null;
      if (askAbortRef.current === resumeFN.cancel) {
        askAbortRef.current = null;
      }
      if (!failed && owned && isActiveRequest(options, runtime)) {
        void loadConversation(options, runtime, 'refresh', refreshLeaf).then(
          snapshot => {
            if (
              snapshot &&
              replyStillRunning(snapshot) &&
              !['done', 'error', 'stopped'].includes(
                resumeFN.getLastResponseType?.() ?? ''
              ) &&
              isActiveRequest(options, runtime)
            ) {
              options.onResumeError?.(
                { code: 'STREAM_READ_FAILED' },
                resumeFN.getLastEventId?.(),
                snapshot
              );
            }
          }
        );
      }
    });
}

function startConversationBootstrap(options: ConversationBootstrapOptions) {
  if (!options.conversationId) return;
  options.setAccessDenied(false);
  const state = sessionStorage.getItem(CHAT_CREATE_PAYLOAD_KEY);
  const storedPayload: ChatCreatePayload | undefined = state
    ? JSON.parse(state)
    : undefined;
  const matchingPayload =
    storedPayload?.conversation?.id === options.conversationId
      ? storedPayload
      : undefined;
  const payload =
    takePendingChatPayload(options.conversationId) ?? matchingPayload;
  if (bootstrappedConversationIds.has(options.conversationId)) {
    if (!openedConversationIds.has(options.conversationId)) {
      return () => {
        if (openedConversationIds.has(options.conversationId)) {
          options.detachActiveStream?.();
        }
      };
    }
    const runtime: ConversationBootstrapRuntime = { destroyed: false };
    void loadConversation(options, runtime, 'hydrate', 'omit').then(
      conversation => {
        if (conversation && replyStillRunning(conversation)) {
          resumeLoadedConversation(options, runtime, conversation, 'omit');
        }
      }
    );
    return () => {
      runtime.destroyed = true;
      runtime.resumeFN?.destroy();
      if (runtime.resumeFN) options.untrackStream?.(runtime.resumeFN);
    };
  }
  options.setInitialApprovalMode(payload?.approvalMode);
  options.setSuppressInitialToolRestore(Boolean(payload));
  const runtime: ConversationBootstrapRuntime = { destroyed: false };
  if (payload) {
    bootstrappedConversationIds.add(options.conversationId);
    queueMicrotask(() => {
      openedConversationIds.add(options.conversationId);
    });
    if (matchingPayload) sessionStorage.removeItem(CHAT_CREATE_PAYLOAD_KEY);
    if (payload.mode === ChatMode.ASK) options.setInitialSendPending(true);
    void options
      .sendMessage(payload)
      .catch(() => {
        const scope = options.conversationId;
        if (
          getCurrentUserId() !== options.cacheScope.userId ||
          getChatInputDraft(scope)
        )
          return;
        const draft = payload.composerState
          ? createChatInputDraft(payload.composerState)
          : {
              ...createChatInputDraft(createComposerState(payload.query)),
              selectedResources: payload.selectedResources,
              tools: payload.tools,
            };
        saveChatInputDraft(scope, draft);
        saveChatInputImageDraft(
          scope,
          payload.images?.filter(image => 'file' in image) ?? []
        );
      })
      .finally(() => options.setInitialSendPending(false));
    return () => {
      runtime.destroyed = true;
      runtime.resumeFN?.destroy();
      if (runtime.resumeFN) options.untrackStream?.(runtime.resumeFN);
      if (openedConversationIds.has(options.conversationId)) {
        options.detachActiveStream?.();
      }
    };
  }
  void loadConversation(options, runtime, 'hydrate').then(conversation => {
    if (conversation) resumeLoadedConversation(options, runtime, conversation);
  });
  return () => {
    runtime.destroyed = true;
    runtime.resumeFN?.destroy();
    if (runtime.resumeFN) options.untrackStream?.(runtime.resumeFN);
  };
}

/** Load, resume, and revalidate a routed conversation with scoped failure handling. */
export default function useConversationBootstrap(
  options: ConversationBootstrapOptions
) {
  const { conversationId, namespaceId, userId } = options;
  useEffect(
    () => startConversationBootstrap(options),
    [namespaceId, conversationId, userId]
  );
}
