import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { v4 as uuidv4 } from 'uuid';

import { FORCE_ASK } from '@/const';
import useApp from '@/hooks/useApp';
import {
  type BehaviorCorrelation,
  captureBehaviorCorrelation,
  restoreBehaviorHeaders,
} from '@/lib/behaviorRequest';
import { currentClickId } from '@/lib/buttonInteraction';
import {
  beginChat,
  bindChatMessage,
  finishChat,
} from '@/lib/chatBusinessEvents';
import {
  chatErrorDetails,
  isChatCancellation,
  isTransientChatError,
} from '@/lib/chatErrors';
import { reportChatError } from '@/lib/chatErrorTracking';
import { recordChatBlocked, recordChatStep } from '@/lib/chatSteps';
import { http } from '@/lib/request';
import { getWizardLang } from '@/lib/wizardLang';
import { beginChatSubmissionPreparation } from '@/page/chat/chat-input/chatSubmissionStore';
import {
  AgentRequestChannel,
  ApprovalMode,
  ChatMode,
  Decision,
  SendMessageParams,
} from '@/page/chat/chat-input/types';
import { useChatRouteParams } from '@/page/chat/ChatRouteParamsContext';
import {
  type PendingDecision,
  sendRejectingPending,
  type SendTurnOutcome,
} from '@/page/chat/conversation/pendingDecisionSend';
import {
  resolveConversationImages,
  withUploadedImageParts,
} from '@/page/chat/conversation/uploadConversationImages';
import {
  ask,
  beginPendingQuery,
  extractOriginalMessageSettings,
  findFirstMessageWithMissingParent,
  prepareBody,
  resumeStream,
  stopStream,
} from '@/page/chat/conversation/utils.ts';
import {
  clearProvisionalConversation,
  messagePreviewTitle,
  provisionalTitleForSend,
  rememberProvisionalConversation,
} from '@/page/chat/conversations/provisionalConversation';
import {
  createMessageOperator,
  MessageOperator,
} from '@/page/chat/core/messageOperator.ts';
import {
  MessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse.ts';
import { MessageDetail } from '@/page/chat/core/types/conversation';
import { cacheMessageDisplayParts } from '@/page/chat/messages/messageDisplayPartsCache';
import { isConversationGenerating } from '@/page/chat/messages/messageGroups';
import { getUserMessageImages } from '@/page/chat/messages/role/userMessageTokens';
import useGlobalContext from '@/page/chat/useSelectedResources.ts';
import {
  getCopilotWorkspace,
  useCopilotStore,
} from '@/page/copilot/copilotStore';

import { activeLeaf } from './chatStreamRecovery';
import {
  clearCachedConversation,
  type ConversationCacheScope,
  getCurrentUserId,
} from './conversationCache';
import useChatStreamRecovery from './useChatStreamRecovery';
import useConversationBootstrap, {
  CHAT_CREATE_PAYLOAD_KEY,
} from './useConversationBootstrap';
import useConversationHistory, {
  type LatestMessage,
  latestMessageOf,
} from './useConversationHistory';
import useConversationSubmissions, {
  failedReceiptOutcome,
} from './useConversationSubmissions';
import useScopedConversationState from './useScopedConversationState';
import useToolCallOperations from './useToolCallOperations';

// A message the server never accepted keeps its client request ID as its ID.
function isLocalMessage(message: MessageDetail | undefined) {
  return Boolean(message && message.attrs?.client_request_id === message.id);
}

function isQuestion(message: LatestMessage) {
  return message.role === OpenAIMessageRole.USER && !message.decisions.length;
}

// Where a new question continues from the newest message of the branch. A
// user message is never its parent: the server would take the new question as
// a retry of that message.
function continuationOf(leaf: LatestMessage | undefined): {
  leafId?: string;
  pending?: PendingDecision;
} {
  if (!leaf) return {};
  if (leaf.interrupts.length)
    return {
      leafId: leaf.id,
      pending: { messageId: leaf.id, count: leaf.interrupts.length },
    };
  // A decision the server accepted but never applied (no tool result): send
  // it again under itself; the server reuses it and produces the results.
  if (leaf.role === OpenAIMessageRole.USER && leaf.decisions.length)
    return {
      leafId: leaf.id,
      pending: { messageId: leaf.id, count: leaf.decisions.length },
    };
  // The same when the resume failed: the server wrote the decision and an
  // empty, unfinished assistant message under it, but no tool results. A
  // question under that message would leave the rejected call unanswered.
  if (
    leaf.role === OpenAIMessageRole.ASSISTANT &&
    leaf.status !== MessageStatus.SUCCESS &&
    !leaf.hasContent &&
    !leaf.interrupts.length &&
    leaf.parent?.role === OpenAIMessageRole.USER &&
    leaf.parent.decisions.length
  )
    return {
      leafId: leaf.parent.id,
      pending: {
        messageId: leaf.parent.id,
        count: leaf.parent.decisions.length,
      },
    };
  // A question whose reply never came: ask beside it.
  if (leaf.role === OpenAIMessageRole.USER) return { leafId: leaf.parentId };
  return { leafId: leaf.id };
}

function lastServerMessage(messages: MessageDetail[]) {
  return [...messages].reverse().find(message => !isLocalMessage(message));
}

function serverAncestorId(
  conversation: { mapping: Record<string, MessageDetail> },
  id: string | undefined
) {
  let current = id;
  while (current && isLocalMessage(conversation.mapping[current]))
    current = conversation.mapping[current].parent_id;
  return current;
}

export default function useContext() {
  const app = useApp();
  const { t, i18n } = useTranslation();
  const editTransportRef = useRef<ReturnType<typeof ask> | null>(null);
  const askAbortRef = useRef<(() => Promise<void>) | null>(null);
  const detachStreamRef = useRef<(() => void) | null>(null);
  const detachActiveStream = useCallback(() => {
    detachStreamRef.current?.();
    detachStreamRef.current = null;
  }, []);
  const stoppingRef = useRef<Promise<LatestMessage | undefined> | null>(null);
  const regeneratingRef = useRef(false);
  // Set while a typed message first rejects a pending decision.
  const rejectPhaseRef = useRef<{ rejecting: boolean; stopped: boolean }>(null);
  const uploadRetries = useRef(new Map<string, () => Promise<void>>());
  const { conversationId, namespaceId, compact } = useChatRouteParams();
  const analyticsSurface = compact ? 'copilot' : 'conversation';
  const { resource_id: routeResourceId } = useParams();
  const previewResourceId = useCopilotStore(
    state => getCopilotWorkspace(state, namespaceId).previewResourceId
  );
  const currentResourceId = previewResourceId || routeResourceId;
  const userId = getCurrentUserId();
  const cacheScope = useMemo<ConversationCacheScope>(
    () => ({ userId, namespaceId }),
    [namespaceId, userId]
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [busyDecision, setBusyDecision] = useState<{
    id: string;
    kind: 'retry' | 'reject';
  } | null>(null);
  // The decision a retry must re-send: after a failed reject, D's stored
  // decisions still name the earlier approval, so remember what was attempted.
  const decisionAttempts = useRef(new Map<string, Decision[]>());
  const [accessDenied, setAccessDenied] = useState(false);
  const [waitingForAssistantDelta, setWaitingForAssistantDelta] =
    useState(false);
  const [regeneratingParentId, setRegeneratingParentId] = useState<
    string | null
  >(null);
  const [initialApprovalMode, setInitialApprovalMode] =
    useState<ApprovalMode>();
  const [initialSendConversationId, setInitialSendConversationId] =
    useState<string>();
  const [suppressInitialToolRestore, setSuppressInitialToolRestore] = useState(
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.sessionStorage.getItem(CHAT_CREATE_PAYLOAD_KEY))
  );
  const { selectedResources, setSelectedResources } = useGlobalContext();
  const [conversation, setConversation, awaitingHistory] =
    useScopedConversationState(cacheScope, conversationId);
  const conversationRef = useRef(conversation);
  conversationRef.current = conversation;
  const channel = AgentRequestChannel.WEB;
  const messages = useMemo((): MessageDetail[] => {
    if (conversation.id !== conversationId) return [];
    const result: MessageDetail[] = [];
    let currentNode: string | undefined = conversation.current_node;
    while (currentNode) {
      const message = conversation.mapping[currentNode];
      if (!message) {
        break;
      }
      result.unshift(message);
      currentNode = message.parent_id;
    }
    return result;
  }, [conversation, conversationId]);
  useToolCallOperations(cacheScope, conversationId, messages);
  const history = useConversationHistory(
    namespaceId,
    userId,
    conversation,
    setConversation
  );
  const recoveryResetRef = useRef<(() => void) | null>(null);
  const messageOperator = useMemo((): MessageOperator => {
    return {
      ...createMessageOperator(conversation, setConversation),
      activate: (id: string) => {
        recoveryResetRef.current?.();
        detachActiveStream();
        void history.activateBranch(id);
      },
    };
  }, [
    conversation,
    setConversation,
    history.activateBranch,
    detachActiveStream,
  ]);

  // Refresh a mismatched terminal page once, pinned to the selected branch.
  // Never guess index zero or switch to the latest branch during recovery.
  const retriedSiblingPage = useRef<string | undefined>(undefined);
  const currentAnswer = conversation.current_node
    ? conversation.mapping[conversation.current_node]
    : undefined;
  const refreshSiblingPage = history.refreshHistory;
  useEffect(() => {
    if (
      !currentAnswer ||
      currentAnswer.message.role !== OpenAIMessageRole.ASSISTANT ||
      currentAnswer.status !== MessageStatus.SUCCESS ||
      (currentAnswer.sibling_ids?.length ?? 0) < 2 ||
      retriedSiblingPage.current === currentAnswer.id ||
      messageOperator.getSiblings(currentAnswer.id).includes(currentAnswer.id)
    )
      return;
    retriedSiblingPage.current = currentAnswer.id;
    void refreshSiblingPage().catch(() => undefined);
  }, [currentAnswer, messageOperator, refreshSiblingPage]);

  const onUnavailable = useCallback(() => {
    clearCachedConversation(cacheScope, conversationId);
    setConversation({ id: conversationId, mapping: {} });
    setAccessDenied(true);
  }, [cacheScope, conversationId, setConversation]);

  const recovery = useChatStreamRecovery({
    conversationId,
    scopeKey: `${userId}:${namespaceId}`,
    conversationRef,
    setConversation,
    messageOperator,
    askAbortRef,
    detachStreamRef,
    onUnavailable,
    loadToolDetails: ids =>
      http.get(
        `/namespaces/${namespaceId}/conversations/${conversationId}/messages/details`,
        { params: { ids: ids.join(',') }, mute: true, timeout: 4000 }
      ),
    loadSnapshot: query =>
      http.get(
        `/namespaces/${namespaceId}/conversations/${conversationId}/messages`,
        { params: query, mute: true }
      ),
    createResumeStream: (lastEventId, onOpen, onUserMessage, ownsDraft) =>
      resumeStream(
        conversationId,
        onUserMessage
          ? {
              ...messageOperator,
              add: event => {
                const id = messageOperator.add(event, ownsDraft?.() !== false);
                if (event.role === OpenAIMessageRole.USER) onUserMessage(event);
                return id;
              },
            }
          : messageOperator,
        `/api/v1/namespaces/${namespaceId}/wizard/stream/resume`,
        lastEventId,
        {
          channel: 'web',
          leaf: activeLeaf(conversationRef.current),
          mapping: conversationRef.current.mapping,
        },
        onOpen
      ),
  });

  recoveryResetRef.current = recovery.reset;

  // A decision's resume failure shows as a failed assistant reply under it.
  // The server writes one through errorSession; a client-side refusal adds a
  // local one. Reuse whichever exists so the refusal message lands once.
  const ensureDecisionFailedChild = (decisionId: string): string => {
    const mapping = conversationRef.current.mapping;
    const decision = mapping[decisionId];
    const existing = (decision?.children ?? [])
      .map(id => mapping[id])
      .find(
        message =>
          message?.message.role === OpenAIMessageRole.ASSISTANT &&
          (message.status === MessageStatus.FAILED ||
            Boolean(message.attrs?.error_message || message.attrs?.error_code))
      );
    if (existing) return existing.id;
    const id = uuidv4();
    messageOperator.add({
      response_type: 'bos',
      id,
      role: OpenAIMessageRole.ASSISTANT,
      parentId: decisionId,
      created_at: new Date().toISOString(),
      // A client-only child must never be requested as a server branch.
      attrs: { client_request_id: id },
    });
    return id;
  };

  // A stale page can retry a decision another client already applied. The
  // refusal must show on the decision's failed reply, never on the decision
  // message itself (which would offer a generic resend).
  const applyAlreadyDecidedToDecision = async (decisionId: string) => {
    messageOperator.error(
      {
        response_type: 'error',
        message: i18n.t('chat.errors.already_decided'),
        code: 'interrupt_already_decided',
      },
      ensureDecisionFailedChild(decisionId)
    );
    toast.info(i18n.t('chat.decision.already_decided'));
    await history.syncBelow(decisionId).catch(() => undefined);
  };

  // Sends decisions under an existing decision message without adding a local
  // pending message: the server reuses the decision and sends no BOS for it,
  // so a local child would never be acknowledged.
  const sendDecisionUnderMessage = async ({
    messageId,
    decisions,
    kind,
    posthogEventId,
  }: {
    messageId: string;
    decisions: Decision[];
    kind: 'retry' | 'reject';
    posthogEventId?: string;
  }): Promise<SendTurnOutcome | undefined> => {
    const target = conversationRef.current.mapping[messageId];
    if (
      decisions.length === 0 ||
      loading ||
      busyDecision ||
      !target ||
      target.message.role !== OpenAIMessageRole.USER ||
      !target.attrs?.tool_call?.decisions?.length
    ) {
      recordChatBlocked(
        kind === 'retry' ? 'retry' : 'approval',
        busyDecision
          ? 'decision_pending'
          : loading
            ? 'generating'
            : 'missing_message',
        { chat_id: conversationId, message_id: messageId }
      );
      return undefined;
    }
    const finishPreparation = beginChatSubmissionPreparation(
      namespaceId,
      `turn:${conversationId}`
    );
    if (!finishPreparation) return undefined;
    let askFN: ReturnType<typeof ask> | undefined;
    try {
      const {
        originalTools,
        originalContext,
        originalLang,
        originalEnableThinking,
      } = extractOriginalMessageSettings(target);
      decisionAttempts.current.set(messageId, decisions);
      setBusyDecision({ id: messageId, kind });
      setLoading(true);
      const scopedOperator: MessageOperator = {
        ...messageOperator,
        // An id-less error would otherwise mark the decision itself failed.
        error: (errorResponse, id) =>
          messageOperator.error(
            errorResponse,
            id ?? ensureDecisionFailedChild(messageId)
          ),
      };
      askFN = ask(
        conversationId,
        '',
        originalTools,
        originalContext,
        channel,
        messageId,
        scopedOperator,
        `/api/v1/namespaces/${namespaceId}/wizard/${FORCE_ASK ? 'ask' : ChatMode.ASK}`,
        originalLang,
        namespaceId,
        undefined,
        undefined,
        originalEnableThinking,
        { decisions },
        undefined,
        undefined,
        target.attrs?.current_resource_id || currentResourceId,
        undefined,
        undefined,
        target.attrs?.edition,
        target.attrs?.level,
        {
          reportAlreadyDecided: true,
          posthogEventId,
          ...(kind === 'retry' && { trigger: kind }),
        }
      );
      recovery.reset();
      recovery.track(askFN);
      askAbortRef.current = askFN.cancel;
      detachStreamRef.current = askFN.destroy;
      await askFN.start();
      if (askFN.outcome.transientError) {
        void recovery.recover({ cursor: askFN.getLastEventId?.() });
      }
      return askFN.outcome;
    } finally {
      if (askFN) recovery.untrack(askFN);
      if (!askFN || askAbortRef.current === askFN.cancel)
        askAbortRef.current = null;
      if (!askFN || detachStreamRef.current === askFN.destroy)
        detachStreamRef.current = null;
      setBusyDecision(null);
      setLoading(false);
      if (!recovery.isRecovering())
        void history.refreshHistory().catch(() => undefined);
      finishPreparation();
    }
  };

  const retryDecision = async (decisionId: string) => {
    const target = conversationRef.current.mapping[decisionId];
    const decisions =
      decisionAttempts.current.get(decisionId) ??
      target?.attrs?.tool_call?.decisions;
    if (!decisions?.length) return;
    const outcome = await sendDecisionUnderMessage({
      messageId: decisionId,
      decisions,
      kind: 'retry',
      posthogEventId: currentClickId(),
    });
    if (outcome?.alreadyDecided)
      await applyAlreadyDecidedToDecision(decisionId);
  };

  // Removes the local message of a request the server refused before
  // accepting it, so the retry does not leave a stray branch behind.
  const discardLocalMessage = (id: string | undefined) => {
    if (!id) return;
    uploadRetries.current.delete(id);
    setConversation(prev => {
      const message = prev.mapping[id];
      if (!message) return prev;
      const mapping = { ...prev.mapping };
      delete mapping[id];
      const parent = message.parent_id ? mapping[message.parent_id] : undefined;
      if (parent) {
        mapping[parent.id] = {
          ...parent,
          children: parent.children.filter(child => child !== id),
        };
      }
      return {
        ...prev,
        mapping,
        current_node:
          prev.current_node === id
            ? message.parent_id || undefined
            : prev.current_node,
      };
    });
  };

  // The interrupt was decided in another client after this page showed it:
  // drop the local decision, say so, and show what the server has now.
  const syncAfterDecidedElsewhere = async (
    outcome: SendTurnOutcome,
    nodeId: string
  ) => {
    discardLocalMessage(outcome.requestId);
    toast.info(i18n.t('chat.decision.already_decided'));
    return await history.syncBelow(nodeId).catch(() => undefined);
  };

  const sendTurn = async (
    params: SendMessageParams,
    parentMessageId: string | undefined,
    {
      retryId,
      deferPendingInterrupt = false,
    }: { retryId?: string; deferPendingInterrupt?: boolean } = {}
  ): Promise<SendTurnOutcome | undefined> => {
    const {
      query,
      tools,
      selectedResources,
      mode,
      approvalMode,
      displayParts,
      decisions,
      recommendedQuestionId,
      images,
      edition,
      level,
    } = params;
    const v = query.trim();
    if (
      decisions?.length &&
      parentMessageId &&
      conversationRef.current.mapping[parentMessageId]?.message.role ===
        OpenAIMessageRole.USER &&
      (conversationRef.current.mapping[parentMessageId].attrs?.tool_call
        ?.decisions?.length ?? 0) > 0
    )
      return await sendDecisionUnderMessage({
        messageId: parentMessageId,
        decisions,
        kind: 'reject',
        posthogEventId: params.posthogEventId,
      });
    if (v || (decisions && decisions.length > 0)) {
      // Composer guards cover creation; each actual turn owns its upload phase,
      // including failed-message retries that never re-enter the composer.
      const finishPreparation = beginChatSubmissionPreparation(
        namespaceId,
        `turn:${conversationId}`
      );
      if (!finishPreparation) return undefined;
      try {
        const provisionalTitle = v
          ? provisionalTitleForSend({
              query: v,
              conversationTitle: conversation.title,
              hasEarlierUserMessage: messages.some(
                message =>
                  message.id !== retryId &&
                  message.message.role === OpenAIMessageRole.USER &&
                  Boolean(message.message.content?.trim())
              ),
            })
          : null;
        if (provisionalTitle) {
          const scope = { userId: getCurrentUserId(), namespaceId };
          const provisional = {
            id: conversationId,
            title: provisionalTitle,
            created_at: conversation.created_at || new Date().toISOString(),
          };
          rememberProvisionalConversation(scope, provisional);
          app.fire('chat:conversation:provisional', {
            userId: scope.userId,
            namespaceId,
            conversation: provisional,
          });
        }
        const pendingId = beginPendingQuery(
          messageOperator,
          v,
          parentMessageId,
          {
            composer: displayParts
              ? { display_parts: displayParts }
              : undefined,
            tool_call: decisions ? { decisions, status: 'pending' } : undefined,
            // Kept on the local message so sending it again keeps the strength.
            edition,
            level,
          },
          retryId ?? params.businessRequestId
        );
        if (v)
          beginChat(
            pendingId,
            conversationId,
            analyticsSurface,
            params.posthogEventId
          );
        uploadRetries.current.set(pendingId, async () => {
          const retryParams = {
            ...params,
            posthogEventId: currentClickId(),
          };
          const outcome = await sendTurn(retryParams, parentMessageId, {
            retryId: pendingId,
          });
          if (outcome?.alreadyDecided && parentMessageId)
            await syncAfterDecidedElsewhere(outcome, parentMessageId);
        });
        let askFN: ReturnType<typeof ask> | undefined;
        let uploadedImages: Awaited<
          ReturnType<typeof resolveConversationImages>
        > = [];
        let uploadFailed = false;
        try {
          if (v) {
            setWaitingForAssistantDelta(true);
          }
          setLoading(true);
          try {
            uploadedImages = await resolveConversationImages(
              namespaceId,
              conversationId,
              images,
              false,
              {
                posthogEventId: params.posthogEventId,
                requestId: pendingId,
                parentMessageId,
                channel,
              }
            );
          } catch (error) {
            uploadFailed = true;
            throw error;
          }
          uploadRetries.current.delete(pendingId);
          params.onImagesUploaded?.();
          finishPreparation();
          const url = `/api/v1/namespaces/${namespaceId}/wizard/${FORCE_ASK ? 'ask' : mode}`;
          askFN = ask(
            conversationId,
            v,
            tools,
            selectedResources,
            channel,
            parentMessageId,
            messageOperator,
            url,
            getWizardLang(i18n),
            namespaceId,
            undefined,
            undefined,
            undefined,
            decisions ? { decisions } : undefined,
            withUploadedImageParts(displayParts, uploadedImages),
            recommendedQuestionId,
            currentResourceId,
            uploadedImages,
            pendingId,
            edition,
            level,
            {
              approvalMode,
              deferPendingInterrupt,
              posthogEventId: params.posthogEventId,
              trigger: retryId ? 'retry' : 'send',
              reportAlreadyDecided: true,
              // A new question continues from the newest message once any
              // running reply finished; edits and retries keep their parent.
              followLatest: !decisions?.length && !retryId,
              onReparented: parentId => {
                void history.mergeBranch(parentId).catch(() => undefined);
              },
            }
          );
          recovery.reset();
          recovery.track(askFN);
          askAbortRef.current = askFN.cancel;
          detachStreamRef.current = askFN.destroy;
          await askFN.start();
          if (askFN.outcome.transientError) {
            void recovery.recover({
              pendingRequestId: askFN.outcome.acceptedMessageId
                ? undefined
                : pendingId,
              cursor: askFN.getLastEventId?.(),
            });
          }
        } catch (error) {
          if (!askFN)
            finishChat(
              pendingId,
              isChatCancellation(error) ? 'cancelled' : 'failed',
              chatErrorDetails(error).code
            );
          if (provisionalTitle) {
            const scope = { userId: getCurrentUserId(), namespaceId };
            clearProvisionalConversation(scope, conversationId);
            app.fire('chat:conversation:provisional', {
              userId: scope.userId,
              namespaceId,
              clearId: conversationId,
            });
          }
          if (!isChatCancellation(error)) {
            // `ask()` already reports transport/stream failures, and the
            // upload helper reports upload failures. Only report an error
            // that happens before either boundary has taken ownership.
            if (!uploadFailed && !askFN?.outcome.failed) {
              reportChatError(error, {
                conversationId,
                requestId: pendingId,
                parentMessageId,
                channel,
                stage: 'prepare',
                clientState: 'sending',
              });
            }
            messageOperator.error(
              {
                response_type: 'error',
                message: 'Unknown error',
                ...chatErrorDetails(error),
              },
              pendingId
            );
          }
        } finally {
          if (askFN) recovery.untrack(askFN);
          const stayedOnConversation =
            !askFN || detachStreamRef.current === askFN.destroy;
          if (!askFN || askAbortRef.current === askFN.cancel)
            askAbortRef.current = null;
          if (askFN && detachStreamRef.current === askFN.destroy) {
            detachStreamRef.current = null;
          }
          setWaitingForAssistantDelta(false);
          setLoading(false);
          if (stayedOnConversation && !recovery.isRecovering()) {
            void history.refreshHistory().catch(() => undefined);
          }
        }
        return askFN
          ? { ...askFN.outcome, images: uploadedImages }
          : { failed: true, requestId: pendingId };
      } finally {
        finishPreparation();
      }
    }
    return undefined;
  };

  const sendMessage = async (
    params: SendMessageParams,
    retryId?: string,
    retryParentId?: string
  ) => {
    if (!params.query.trim() && !params.decisions?.length) return;
    const stopping = stoppingRef.current;
    const stoppedLeaf = stopping ? await stopping : undefined;
    if (retryId || params.decisions?.length) {
      const parentId = retryId ? retryParentId : messages.at(-1)?.id;
      const outcome = await sendTurn(params, parentId, { retryId });
      if (outcome?.alreadyDecided && parentId)
        await syncAfterDecidedElsewhere(outcome, parentId);
      return;
    }
    if (
      !stopping &&
      mergedLoading &&
      (FORCE_ASK || params.mode === ChatMode.ASK) &&
      !messages.at(-1)?.attrs?.tool_call?.interrupts?.length
    ) {
      await submitMessage(params);
      return;
    }
    // A failed local message is not a place to continue from.
    const base = lastServerMessage(messages);
    let leaf = stoppedLeaf ?? latestMessageOf(base, conversation.mapping);
    if (base && !stoppedLeaf) {
      const latest = await history.latestBelow(base.id).catch(() => undefined);
      // A question another client is still answering is neither shown nor
      // replied to: the view stays here, and the server waits for that reply
      // and continues from it (follow_latest); the user message's bos then
      // brings in the final branch (mergeBranch).
      if (
        latest &&
        !(isQuestion(latest.message) && latest.message.id !== base.id)
      ) {
        latest.adopt();
        leaf = latest.message;
      }
    }
    const { leafId, pending } = continuationOf(leaf);
    const interruptedTurn = [...messages]
      .reverse()
      .find(message => message.message.role === OpenAIMessageRole.USER)?.attrs;
    const phase = { rejecting: false, stopped: false };
    rejectPhaseRef.current = phase;
    try {
      await sendRejectingPending({
        params,
        leafId,
        pending,
        send: async (turnParams, parentId, options) => {
          phase.rejecting = Boolean(turnParams.decisions?.length);
          try {
            if (
              phase.rejecting ||
              (!FORCE_ASK && turnParams.mode === ChatMode.WRITE)
            )
              return await sendTurn(turnParams, parentId, options);
            await submitMessage(turnParams, parentId);
            return undefined;
          } finally {
            phase.rejecting = false;
          }
        },
        discard: outcome => discardLocalMessage(outcome.requestId),
        abandon: (outcome, stopped, nodeId) => {
          // Accepted decisions were renamed to their server ID.
          discardLocalMessage(outcome?.requestId);
          discardLocalMessage(outcome?.acceptedMessageId);
          if (!stopped) toast.error(i18n.t('chat.decision.reject_failed'));
          // The rejection may have reached the server even though this page
          // saw an error; sync from the interrupted message to find out.
          void history.syncBelow(nodeId).catch(() => undefined);
        },
        alreadyDecided: syncAfterDecidedElsewhere,
        isStopped: () => phase.stopped,
        decisionSettings:
          interruptedTurn?.edition && interruptedTurn.level
            ? { edition: interruptedTurn.edition, level: interruptedTurn.level }
            : {},
      });
    } finally {
      if (rejectPhaseRef.current === phase) rejectPhaseRef.current = null;
    }
  };

  useConversationBootstrap({
    getConversation: () => conversationRef.current,
    app,
    askAbortRef,
    cacheScope,
    conversationId,
    messageOperator,
    namespaceId,
    sendMessage,
    setInitialSendPending: pending =>
      setInitialSendConversationId(current =>
        pending
          ? conversationId
          : current === conversationId
            ? undefined
            : current
      ),
    detachActiveStream,
    detachStreamRef,
    onResumeError: (error, cursor, initialConversation) => {
      if (!isChatCancellation(error))
        void recovery.recover({ cursor, initialConversation });
    },
    trackStream: recovery.track,
    untrackStream: recovery.untrack,
    setAccessDenied,
    setConversation,
    setInitialApprovalMode,
    setSuppressInitialToolRestore,
    userId,
  });

  const mergedLoading =
    loading ||
    recovery.streamState === 'recovering' ||
    (conversation.total === undefined && !conversation.current_node) ||
    isConversationGenerating({ streamActive: recovery.streamActive, messages });

  useEffect(() => {
    if (
      waitingForAssistantDelta &&
      messages.some(
        message =>
          message.message.role === OpenAIMessageRole.ASSISTANT &&
          message.status === MessageStatus.STREAMING
      )
    ) {
      setWaitingForAssistantDelta(false);
    }
  }, [messages, waitingForAssistantDelta]);

  const active = messages.at(-1);
  const submissionUrl = `/namespaces/${namespaceId}/wizard/conversations/${conversationId}`;
  const submissions = useConversationSubmissions(
    submissionUrl + '/submissions',
    `${userId}:${submissionUrl}`,
    async receipt => {
      if (!receipt.id || conversationRef.current.id !== conversationId) return;
      if (receipt.disposition === 'started') {
        recovery.reset();
        await history.activateBranch(receipt.id);
        void recovery.recover({
          force: true,
          pendingRequestId: receipt.client_request_id,
          branchNodeId: receipt.id,
        });
      } else if (!conversationRef.current.mapping[receipt.id]) {
        await history.mergeBranch(receipt.id);
      }
    }
  );
  const submissionRetry = useRef<{
    key: string;
    id: string;
    scope: string;
    posthogEventId?: string;
    body: ReturnType<typeof prepareBody>;
    images?: Awaited<ReturnType<typeof resolveConversationImages>>;
    behavior?: BehaviorCorrelation;
  } | null>(null);
  const submitMessage = async (
    params: SendMessageParams,
    parentOverride?: string
  ) => {
    const parent = lastServerMessage(messages);
    const parentId =
      parentOverride ??
      (parent?.message.role === OpenAIMessageRole.USER
        ? parent.parent_id
        : parent?.id);
    const content = prepareBody(
      conversationId,
      params.query,
      params.tools,
      params.selectedResources,
      channel,
      parentId,
      getWizardLang(i18n),
      undefined,
      currentResourceId,
      params.edition,
      params.level
    );

    content.approval_mode = params.approvalMode;
    content.recommended_question_id = params.recommendedQuestionId;
    const key = JSON.stringify([
      userId,
      submissionUrl,
      content.query,
      content.tools,
      content.current_resource_id,
      content.recommended_question_id,
      params.images?.map(image =>
        'id' in image ? image.id : image.attachment_id
      ),
    ]);
    const resending = submissionRetry.current?.key === key;
    if (submissionRetry.current?.key !== key)
      submissionRetry.current = {
        key,
        id: params.businessRequestId ?? uuidv4(),
        scope: submissionUrl,
        body: content,
        // Freeze the behavior action before the first POST so a retry with the
        // same client_request_id does not start a second, never-completed
        // action.
        behavior: captureBehaviorCorrelation(submissionUrl + '/messages'),
      };
    const retry = submissionRetry.current;
    // A composer submission supplies its own event (even if capture failed).
    // An internal replay without a new trigger keeps the previous event.
    if ('posthogEventId' in params)
      retry.posthogEventId = params.posthogEventId;
    const { posthogEventId } = retry;
    beginChat(retry.id, conversationId, analyticsSurface, posthogEventId);
    const step = {
      requestId: retry.id,
      chatId: conversationId,
      clickEventId: posthogEventId,
      trigger: resending ? ('retry' as const) : ('send' as const),
      isAuto: !('posthogEventId' in params),
      edition: params.edition,
      level: params.level,
    };
    recordChatStep('loading', step);
    try {
      retry.images ??= await resolveConversationImages(
        namespaceId,
        conversationId,
        params.images,
        true,
        { posthogEventId }
      );
      recordChatStep('request_sent', step);
      const saved = await http.post(
        submissionUrl + '/messages',
        {
          ...retry.body,
          images: retry.images,
          client_request_id: retry.id,
        },
        {
          posthogEventId,
          headers: restoreBehaviorHeaders(retry.behavior),
        }
      );
      recordChatStep('request_accepted', step, { message_id: saved.id });
      bindChatMessage(retry.id, saved.id, 'user');
      if (saved.disposition === 'failed') {
        const outcome = failedReceiptOutcome(saved);
        finishChat(retry.id, outcome);
        recordChatStep('turn_ended', step, { outcome });
      }
      const parts = withUploadedImageParts(params.displayParts, retry.images);
      if (parts) cacheMessageDisplayParts(saved.id ?? retry.id, parts);
      submissionRetry.current = null;
      submissions.remember({ ...saved, query: params.query });
    } catch (error) {
      const outcome = isChatCancellation(error) ? 'cancelled' : 'failed';
      const { code } = chatErrorDetails(error);
      if (!isTransientChatError(error)) finishChat(retry.id, outcome, code);
      // This attempt is over even when the message can be sent again.
      recordChatStep('turn_ended', step, { outcome, error_code: code });
      throw error;
    }
  };

  const [approvalMode, setApprovalMode] =
    useState<SendMessageParams['approvalMode']>();

  const onRegenerate = async (messageId: string) => {
    if (regeneratingRef.current) {
      recordChatBlocked('regenerate', 'submitting', {
        chat_id: conversationId,
        message_id: messageId,
      });
      return;
    }

    const parentId = messageOperator.getParent(messageId);
    const parentMessage = conversation.mapping[parentId];
    if (!parentMessage || !parentMessage.message.content) {
      recordChatBlocked('regenerate', 'missing_message', {
        chat_id: conversationId,
        message_id: messageId,
      });
      console.error('Cannot find parent user message to regenerate from');
      return;
    }

    const {
      originalTools,
      originalContext,
      originalLang,
      originalEnableThinking,
    } = extractOriginalMessageSettings(parentMessage);

    regeneratingRef.current = true;
    setRegeneratingParentId(parentId);
    setLoading(true);
    let askFN: ReturnType<typeof ask> | undefined;
    try {
      askFN = ask(
        conversationId,
        parentMessage.message.content,
        originalTools,
        originalContext,
        channel,
        parentId,
        messageOperator,
        `/api/v1/namespaces/${namespaceId}/wizard/${ChatMode.ASK}`,
        originalLang,
        namespaceId,
        undefined,
        undefined,
        originalEnableThinking,
        undefined,
        undefined,
        undefined,
        currentResourceId,
        undefined,
        undefined,
        parentMessage.attrs?.edition,
        parentMessage.attrs?.level,
        {
          approvalMode,
          analyticsSurface,
          trigger: 'regenerate',
          posthogEventId: currentClickId(),
        }
      );
      recovery.reset();
      recovery.track(askFN);
      askAbortRef.current = askFN.cancel;
      detachStreamRef.current = askFN.destroy;
      try {
        await askFN.start();
        if (askFN.outcome.transientError) {
          void recovery.recover({ cursor: askFN.getLastEventId?.() });
        }
      } catch (error) {
        if (isTransientChatError(error))
          void recovery.recover({ cursor: askFN?.getLastEventId?.() });
        else
          toast.error(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (askFN) recovery.untrack(askFN);
      if (!askFN || askAbortRef.current === askFN.cancel)
        askAbortRef.current = null;
      regeneratingRef.current = false;
      setRegeneratingParentId(null);
      setLoading(false);
      if (!recovery.isRecovering())
        void history.refreshHistory().catch(() => undefined);
    }
  };

  const onEdit = async (
    messageId: string,
    newContent: string,
    onAccepted?: () => void,
    ownsDraft?: () => boolean
  ) => {
    const retryUpload = uploadRetries.current.get(messageId);
    if (retryUpload) return retryUpload();
    const editedMessage = conversation.mapping[messageId];
    if (
      !editedMessage ||
      loading ||
      askAbortRef.current ||
      recovery.isRecovering()
    ) {
      recordChatBlocked(
        'edit',
        !editedMessage
          ? 'missing_message'
          : recovery.isRecovering()
            ? 'recovering'
            : 'generating',
        { chat_id: conversationId, message_id: messageId }
      );
      return;
    }
    if (recovery.hasPendingEdit()) {
      await recovery.recover({ force: true });
      return;
    }
    const parentId = serverAncestorId(conversation, editedMessage.parent_id);

    const {
      originalTools,
      originalContext,
      originalLang,
      originalEnableThinking,
    } = extractOriginalMessageSettings(editedMessage);

    setLoading(true);
    let askFN: ReturnType<typeof ask> | undefined;
    try {
      askFN = ask(
        conversationId,
        newContent,
        originalTools,
        originalContext,
        channel,
        parentId,
        messageOperator,
        `/api/v1/namespaces/${namespaceId}/wizard/${ChatMode.ASK}`,
        originalLang,
        namespaceId,
        undefined,
        undefined,
        originalEnableThinking,
        editedMessage.attrs?.tool_call?.decisions
          ? { decisions: editedMessage.attrs.tool_call.decisions }
          : undefined,
        undefined,
        undefined,
        currentResourceId,
        getUserMessageImages(editedMessage.attrs?.composer?.display_parts).map(
          image => ({
            attachment_id: image.attachment_id,
            name: image.name,
            url: image.preview_url,
          })
        ),
        editedMessage.attrs?.pending_query &&
          newContent === editedMessage.message.content
          ? messageId
          : undefined,
        editedMessage.attrs?.edition,
        editedMessage.attrs?.level,
        {
          approvalMode,
          analyticsSurface,
          trigger: editedMessage.attrs?.pending_query ? 'retry' : 'edit',
          posthogEventId: currentClickId(),
          keepCurrentBranchUntilAccepted: Boolean(onAccepted),
          onUserMessageAccepted: () => {
            if (askFN && detachStreamRef.current === askFN.destroy) {
              if (askFN.outcome.requestId)
                recovery.settleEdit(askFN.outcome.requestId, true);
              else onAccepted?.();
            }
          },
        }
      );
      recovery.reset();
      const requestId = askFN.outcome.requestId;
      recovery.track(
        askFN,
        onAccepted && requestId
          ? {
              pendingRequestId: requestId,
              branchNodeId: parentId || null,
              onAccepted,
              ownsDraft,
            }
          : undefined
      );
      editTransportRef.current = askFN;
      askAbortRef.current = askFN.cancel;
      detachStreamRef.current = askFN.destroy;
      await askFN.start();
      if (detachStreamRef.current !== askFN.destroy) return;
      if (askFN.outcome.transientError) {
        await recovery.recover({
          pendingRequestId: askFN.outcome.acceptedMessageId
            ? undefined
            : askFN.outcome.requestId,
          branchNodeId:
            onAccepted && !askFN.outcome.acceptedMessageId
              ? parentId || null
              : undefined,
          cursor: askFN.getLastEventId?.(),
        });
      } else {
        recovery.settleEdit(requestId);
        if (
          onAccepted &&
          askFN.outcome.failed &&
          !askFN.outcome.acceptedMessageId
        ) {
          toast.error(t('chat.delivery.send_failed'));
        }
      }
    } finally {
      if (askFN) recovery.untrack(askFN);
      if (editTransportRef.current === askFN) editTransportRef.current = null;
      if (!askFN || askAbortRef.current === askFN.cancel)
        askAbortRef.current = null;
      if (askFN && detachStreamRef.current === askFN.destroy)
        detachStreamRef.current = null;
      setLoading(false);
      if (!recovery.isRecovering() && ownsDraft?.() !== false)
        void history.refreshHistory().catch(() => undefined);
    }
  };

  const onStop = async () => {
    // The rejection before a typed message is short and never calls the
    // model; let it finish so the conversation does not end at a half-applied
    // decision, and only drop the typed message.
    if (rejectPhaseRef.current?.rejecting) {
      rejectPhaseRef.current.stopped = true;
      return;
    }
    if (stoppingRef.current)
      return stoppingRef.current.then(
        () => undefined,
        () => undefined
      );
    const cancel = askAbortRef.current;
    const edit = editTransportRef.current;
    const editStopTarget =
      edit && edit.cancel === cancel
        ? (edit.outcome.lastMessageId ??
          edit.outcome.acceptedMessageId ??
          edit.outcome.requestId)
        : undefined;
    askAbortRef.current = null;
    const stopping = (async () => {
      await stopStream({
        cancel,
        cancelUrl: `/namespaces/${namespaceId}/wizard/stream/cancel`,
        conversationId,
        messageId: editStopTarget ?? messages.at(-1)?.id,
        messageOperator,
        setLoading,
      });
      recovery.stop();
      const base = lastServerMessage(messages);
      if (
        base?.message.role === OpenAIMessageRole.USER &&
        !base.attrs?.tool_call?.decisions?.length
      ) {
        const leaf = await history.syncBelow(base.id);
        if (!leaf || isQuestion(leaf))
          throw new Error('Stop has no confirmed reply');
        return leaf;
      }
      return undefined;
    })();
    stoppingRef.current = stopping;
    try {
      await stopping;
    } catch {
      toast.error(t('chat.stop_failed'));
      void recovery.recover({ force: true });
    } finally {
      if (stoppingRef.current === stopping) stoppingRef.current = null;
    }
  };

  const firstUserMessage = findFirstMessageWithMissingParent(messages);

  useEffect(() => {
    // Only request title generation for untitled conversations. Copilot history
    // loads otherwise cache chat:title and break chat-home Header (empty id).
    if (
      !conversationId ||
      !firstUserMessage?.message.content ||
      conversation.title ||
      loading ||
      waitingForAssistantDelta ||
      firstUserMessage.status !== MessageStatus.SUCCESS
    ) {
      return;
    }
    const text = messagePreviewTitle(firstUserMessage.message.content);
    if (!text) return;
    app.fire('chat:title', { conversationId, text });
  }, [
    app,
    conversation.title,
    conversationId,
    firstUserMessage?.message.content,
    loading,
    waitingForAssistantDelta,
  ]);

  return {
    ...history,
    loading: mergedLoading,
    submissions: submissions.receipts,
    steerMessage:
      !accessDenied &&
      (mergedLoading ||
        active?.attrs?.tool_call?.interrupts?.length ||
        submissionRetry.current?.scope === submissionUrl ||
        submissions.receipts.some(item => item.disposition === 'queued'))
        ? sendMessage
        : undefined,
    accessDenied,
    awaitingHistory,
    onUnavailable,
    waitingForAssistantDelta,
    regeneratingParentId,
    sendMessage,
    messages,
    selectedResources,
    setSelectedResources,
    initialApprovalMode,
    initialSendPending: initialSendConversationId === conversationId,
    suppressInitialToolRestore,
    namespaceId,
    conversation,
    messageOperator,
    streamState: recovery.streamState,
    onRegenerate,
    onEdit,
    setApprovalMode,
    onStop,
    busyDecision,
    retryDecision,
  };
}
