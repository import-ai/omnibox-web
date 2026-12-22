import { ScrollText } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import ChatErrorText from '@/components/omnibox/ChatErrorText';
import { Separator } from '@/components/ui/Separator';
import { Spinner } from '@/components/ui/Spinner';
import { retainDisplayChat } from '@/lib/chatDisplay';
import { VisibleChatError } from '@/lib/VisibleChatError';
import { MessageOperator } from '@/page/chat/core/messageOperator.ts';
import {
  type Citation,
  MessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse';
import type {
  ConversationDetail,
  MessageDetail,
} from '@/page/chat/core/types/conversation';
import { AssistantMessage } from '@/page/chat/messages/role/AssistantMessage';
import { ToolMessage } from '@/page/chat/messages/role/ToolMessage';
import {
  type EditUserMessage,
  UserMessage,
} from '@/page/chat/messages/role/UserMessage';
import { ConversationShareMessageRow } from '@/page/chat/share/ConversationShareMessageRow';
import { useShareChatOnly } from '@/page/share/ShareChatOnlyContext';

import { hasToolCalls } from '../conversation/conversationHistory';
import { ProcessDetails } from '../conversation/ProcessDetails';
import { formatAnswerDuration } from './answerTiming';
import { resolveDecisionTurn } from './decisionTurn';
import { buildMessageDisplayItems, isStoppedMessage } from './messageGroups';

export interface DecisionBusy {
  id: string;
  kind: 'retry' | 'reject';
}

interface IProps {
  conversation: ConversationDetail;
  messages: MessageDetail[];
  messageOperator: MessageOperator;
  onRegenerate: (messageId: string) => void;
  onEdit: EditUserMessage;
  regeneratingParentId?: string | null;
  onShareMessage?: (messageId: string) => void;
  /** The conversation's ask stream is in flight (whole turn, including tool gaps). */
  isGenerating: boolean;
  decisionBusy?: DecisionBusy | null;
  onRetryDecision?: (messageId: string) => void;
  shareSelection?: {
    isSelecting: boolean;
    messageGroupIds: ReadonlyMap<string, string>;
    selectedGroupIds: ReadonlySet<string>;
    onToggleGroup: (groupId: string) => void;
  };
}

function DecisionReceipt({
  chatId,
  message,
  messages,
  busy,
  onRetryDecision,
}: {
  chatId: string;
  message: MessageDetail;
  messages: MessageDetail[];
  busy?: 'retry' | 'reject';
  onRetryDecision?: (messageId: string) => void;
}) {
  const { t } = useTranslation();
  if (message.status === MessageStatus.FAILED) return null;
  const turn = resolveDecisionTurn(message, messages);
  const spinner =
    Boolean(busy) || ['sending', 'executing'].includes(turn.state);
  let text: string;
  if (busy)
    text =
      busy === 'reject'
        ? 'chat.delivery.decision_rejecting'
        : 'chat.delivery.decision_executing';
  else
    switch (turn.state) {
      case 'sending':
        text = 'chat.delivery.sending';
        break;
      case 'executing':
        text = turn.hasApprove
          ? 'chat.delivery.decision_executing'
          : 'chat.delivery.decision_rejecting';
        break;
      case 'unknown':
        text = 'chat.delivery.decision_unknown';
        break;
      case 'stopped':
        text = 'chat.tool_stopped';
        break;
      case 'failed':
        text = 'chat.delivery.decision_failed';
        break;
      case 'completed':
        text =
          turn.hasApprove && !turn.hasRejectedResult
            ? 'chat.delivery.decision_completed'
            : 'chat.delivery.decision_submitted';
        break;
    }
  const canRetry =
    Boolean(onRetryDecision) &&
    turn.state === 'failed' &&
    turn.canRetry &&
    !busy;
  return (
    <div
      role={spinner ? 'status' : undefined}
      className="flex items-center gap-2 text-sm text-muted-foreground"
    >
      {spinner && <Spinner className="size-4" />}
      {text === 'chat.delivery.decision_failed' ? (
        <VisibleChatError
          data={{
            surface: 'inline',
            notice: 'decision',
            chatId,
            messageId: message.id,
            requestId: message.attrs?.client_request_id,
            code: turn.failureCode ?? message.attrs?.error_code,
            text: t(text),
          }}
        />
      ) : (
        t(text)
      )}
      {canRetry && (
        <Button
          trackName="chat_decision_retry"
          variant="ghost"
          size="sm"
          onClick={() => onRetryDecision?.(message.id)}
        >
          {t('chat.delivery.decision_retry')}
        </Button>
      )}
    </div>
  );
}

function renderMessage(
  message: MessageDetail,
  messages: MessageDetail[],
  citations: Citation[],
  conversation: ConversationDetail,
  messageOperator: MessageOperator,
  onRegenerate: (messageId: string) => void,
  onEdit: EditUserMessage,
  isLastMessage: boolean,
  regeneratingParentId: string | null,
  hideActions: boolean,
  expandProcessDetails: boolean,
  suppressProcessUi: boolean,
  onShareMessage?: (messageId: string) => void,
  decisionBusy?: DecisionBusy | null,
  onRetryDecision?: (messageId: string) => void,
  stoppedAnswer = false
) {
  const openAIMessage = message.message;
  if (
    openAIMessage.role === OpenAIMessageRole.USER &&
    message.attrs?.tool_call?.decisions?.length
  ) {
    return (
      <DecisionReceipt
        chatId={conversation.id}
        message={message}
        messages={messages}
        busy={decisionBusy?.id === message.id ? decisionBusy.kind : undefined}
        onRetryDecision={onRetryDecision}
      />
    );
  }

  if (
    openAIMessage.role === OpenAIMessageRole.USER &&
    (message.attrs?.tool_call?.decisions ?? []).length === 0
  ) {
    return (
      <UserMessage
        message={message}
        messageOperator={messageOperator}
        onEdit={onEdit}
        hideActions={hideActions}
        onShare={onShareMessage}
      />
    );
  }
  if (openAIMessage.role === OpenAIMessageRole.ASSISTANT) {
    const parentId = messageOperator.getParent(message.id);
    return (
      <AssistantMessage
        message={message}
        messages={messages}
        citations={citations}
        conversation={conversation}
        messageOperator={messageOperator}
        onRegenerate={onRegenerate}
        isLastMessage={isLastMessage}
        regenerateDisabled={Boolean(regeneratingParentId)}
        regenerating={regeneratingParentId === parentId}
        stoppedAnswer={stoppedAnswer}
        hideActions={hideActions}
        suppressProcessUi={suppressProcessUi}
        expandProcessDetails={expandProcessDetails}
        onShare={onShareMessage}
        busyDecisionId={decisionBusy?.id}
      />
    );
  }
  if (openAIMessage.role === OpenAIMessageRole.TOOL) {
    return <ToolMessage citations={citations} message={message} />;
  }
  return <></>;
}

function hasVisibleMessageContent(message: MessageDetail, chatOnly = false) {
  const openAIMessage = message.message;

  if (message.attrs?.tool_call?.decisions?.length) return true;
  if (
    message.status === MessageStatus.FAILED ||
    message.attrs?.compact ||
    message.attrs?.error_message
  ) {
    return true;
  }
  if (
    openAIMessage.role === OpenAIMessageRole.USER &&
    (message.attrs?.tool_call?.decisions ?? []).length === 0
  ) {
    return Boolean(openAIMessage.content?.trim());
  }
  if (openAIMessage.role === OpenAIMessageRole.ASSISTANT) {
    const isRunning = [MessageStatus.PENDING, MessageStatus.STREAMING].includes(
      message.status
    );
    return Boolean(
      openAIMessage.content?.trim() ||
      openAIMessage.reasoning_content?.trim() ||
      message.has_reasoning ||
      hasToolCalls(message) ||
      isRunning
    );
  }
  if (openAIMessage.role === OpenAIMessageRole.TOOL) {
    // A tool message is nothing but its citations, which a chat-only share
    // withholds; counting it visible would leave an empty, spaced-out block.
    return !chatOnly && Boolean(message.attrs?.citations?.length);
  }
  return false;
}

function ContextCompactedDivider({
  status,
}: {
  status: 'compacting' | 'compacted';
}) {
  const { t } = useTranslation();
  const isCompacting = status === 'compacting';

  return (
    <div className="flex items-center gap-3 py-4 text-muted-foreground">
      <Separator className="flex-1" />
      <div className="flex items-center gap-2 text-sm">
        {isCompacting ? <Spinner /> : <ScrollText className="size-4" />}
        <span>
          {t(
            isCompacting
              ? 'chat.messages.context_compacting'
              : 'chat.messages.context_compacted'
          )}
        </span>
      </div>
      <Separator className="flex-1" />
    </div>
  );
}

export function Messages(props: IProps) {
  const { t } = useTranslation();
  const chatOnly = useShareChatOnly();
  const lastScrolledMessageRef = useRef<string | null>(null);
  const {
    messages,
    conversation,
    messageOperator,
    onRegenerate,
    onEdit,
    regeneratingParentId = null,
    onShareMessage,
    isGenerating,
    decisionBusy,
    onRetryDecision,
    shareSelection,
  } = props;

  useEffect(() => {
    function scrollToLinkedMessage() {
      const targetId = window.location.hash.slice(1);
      if (!targetId.startsWith('message-')) return;

      const scrollKey = `${conversation.id}:${targetId}`;
      if (lastScrolledMessageRef.current === scrollKey) return;

      const target = document.getElementById(targetId);
      if (!target) return;

      lastScrolledMessageRef.current = scrollKey;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    scrollToLinkedMessage();
    window.addEventListener('hashchange', scrollToLinkedMessage);
    return () => {
      window.removeEventListener('hashchange', scrollToLinkedMessage);
    };
  }, [conversation.id, messages.length]);

  useEffect(() => retainDisplayChat(conversation.id), [conversation.id]);
  const citations = useMemo((): Citation[] => {
    if (conversation.citations) {
      const result = conversation.citations.map(citation => {
        const source = conversation.mapping[citation.source_message_id ?? ''];
        const full = source?.attrs?.citations?.find(
          item => item.id === citation.id
        );
        return full
          ? {
              ...citation,
              ...full,
              index: citation.index,
              source_message_id: citation.source_message_id,
            }
          : citation;
      });
      let nextIndex = conversation.citation_total ?? result.length;
      for (const message of messages) {
        if (!message.localRevision && message.details_loaded !== undefined)
          continue;
        for (const citation of message.attrs?.citations ?? []) {
          if (
            !result.some(
              item =>
                item.id === citation.id && item.source_message_id === message.id
            )
          )
            result.push({
              ...citation,
              index: nextIndex++,
              source_message_id: message.id,
            });
        }
      }
      return result;
    }
    const result: Citation[] = [];
    for (const message of messages) {
      if (message.attrs?.citations && message.attrs.citations.length > 0) {
        message.attrs.citations.forEach(citation => {
          result.push(citation);
        });
      }
    }
    return result;
  }, [messages, conversation]);

  const filteredMessages = messages.filter(
    message => message.message.role !== OpenAIMessageRole.SYSTEM
  );
  const displayItems = buildMessageDisplayItems(filteredMessages);
  // The last assistant row owns the actions, including phased outcome rows
  // rendered outside the process disclosure.
  const lastAssistantId = filteredMessages.reduce((lastId, message) => {
    return message.message.role === OpenAIMessageRole.ASSISTANT
      ? message.id
      : lastId;
  }, '');

  function renderMessageBlock(
    message: MessageDetail,
    isLastInList: boolean,
    {
      isFinalReasoning = false,
      expandProcessDetails = false,
      stoppedAnswer = false,
      hideProcessActions = false,
      suppressProcessUi = false,
      processCopy = false,
    } = {}
  ) {
    if (!stoppedAnswer && !hasVisibleMessageContent(message, chatOnly)) {
      return null;
    }

    const isLastAssistantMessage =
      message.message.role === OpenAIMessageRole.ASSISTANT &&
      message.id === lastAssistantId;
    const isCompacting = message.attrs?.compact?.status === 'compacting';
    const shouldRenderMessage =
      !(isCompacting && !message.message.content) || stoppedAnswer;
    return (
      <div
        key={message.clientKey}
        id={`${isFinalReasoning || processCopy ? 'process-message' : 'message'}-${message.id}`}
        className="scroll-mt-4"
      >
        {message.attrs?.compact && (
          <ContextCompactedDivider status={message.attrs.compact.status} />
        )}
        {shouldRenderMessage &&
          (() => {
            const content = renderMessage(
              message,
              messages,
              citations,
              conversation,
              messageOperator,
              onRegenerate,
              onEdit,
              isLastAssistantMessage,
              regeneratingParentId,
              hideProcessActions || Boolean(shareSelection?.isSelecting),
              expandProcessDetails,
              suppressProcessUi,
              onShareMessage,
              decisionBusy,
              onRetryDecision,
              stoppedAnswer
            );
            const groupId = shareSelection?.messageGroupIds.get(message.id);

            if (!shareSelection?.isSelecting || !groupId) return content;
            return (
              <ConversationShareMessageRow
                groupId={groupId}
                onToggle={shareSelection.onToggleGroup}
                selected={shareSelection.selectedGroupIds.has(groupId)}
              >
                {content}
              </ConversationShareMessageRow>
            );
          })()}
        {(message.status === MessageStatus.FAILED ||
          Boolean(message.attrs?.error_message)) && (
          <div
            role="alert"
            className="mt-2 flex flex-wrap items-center gap-2 text-sm text-destructive"
          >
            <ChatErrorText
              error={{
                message: message.attrs?.error_message,
                code: message.attrs?.error_code,
                status: message.attrs?.error_status,
              }}
              conversationId={conversation.id}
              messageId={message.id}
              requestId={message.attrs?.client_request_id}
              parentMessageId={message.parent_id}
              channel={chatOnly ? 'web_share' : 'web'}
              clientState="failed_message"
            />
            {message.message.role === OpenAIMessageRole.USER &&
              (message.attrs?.pending_query ||
                Boolean(message.attrs?.tool_call?.decisions?.length)) && (
                <Button
                  trackName="chat_message_retry"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onEdit(message.id, message.message.content || '')
                  }
                >
                  {t('chat.delivery.retry_send')}
                </Button>
              )}
          </div>
        )}
        {!isLastInList &&
          ![OpenAIMessageRole.TOOL, OpenAIMessageRole.USER].includes(
            message.message.role
          ) && <div className="py-4" />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {displayItems.map((item, index) => {
        if (item.type === 'collapsed_process') {
          const visibleProcessMessages = item.messages.filter(message =>
            hasVisibleMessageContent(message, chatOnly)
          );
          // Turn-level in-flight signal: stays true through tool-call gaps and
          // the final answer streaming, so the summary never flickers.
          const stopped = Boolean(
            item.stopped || isStoppedMessage(item.finalMessage)
          );
          const running = Boolean(!stopped && item.latestTurn && isGenerating);

          return (
            <ProcessDetails
              key={`process_${item.messages[0].id}`}
              ids={item.messages.map(message => message.id)}
              title={
                stopped
                  ? t('chat.messages.process.stopped')
                  : running
                    ? t('chat.messages.process.running')
                    : (formatAnswerDuration(
                        item.finalMessage,
                        t,
                        item.messages
                      ) ?? t('chat.messages.process.details'))
              }
              running={running}
            >
              {() =>
                visibleProcessMessages.map((message, processIndex) =>
                  renderMessageBlock(
                    message,
                    processIndex === visibleProcessMessages.length - 1,
                    {
                      isFinalReasoning: message.id === item.finalMessage.id,
                      expandProcessDetails: true,
                      hideProcessActions: item.stopped,
                      processCopy: Boolean(
                        item.processCopyIds?.includes(message.id)
                      ),
                    }
                  )
                )
              }
            </ProcessDetails>
          );
        }

        return renderMessageBlock(
          item.message,
          index === displayItems.length - 1,
          {
            stoppedAnswer: item.stoppedAnswer,
            suppressProcessUi: item.suppressProcessUi,
          }
        );
      })}
    </div>
  );
}
