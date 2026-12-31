import { Ban, Check, CircleHelp, MessageCircleWarning, X } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/Accordion';
import { Spinner } from '@/components/ui/Spinner';
import useApp from '@/hooks/useApp';
import type { ProcessedArg } from '@/lib/toolArgs';
import { processArgs } from '@/lib/toolArgs';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { ToolCallArgs } from '@/page/chat/components/ToolCallArgs';
import { MessageOperator } from '@/page/chat/core/messageOperator.ts';
import {
  type Citation,
  isTerminalMessageStatus,
  MessageStatus,
} from '@/page/chat/core/types/chatResponse';
import {
  type ConversationDetail,
  type MessageDetail,
  type ToolCallFrontendOperation,
} from '@/page/chat/core/types/conversation';
import { ToolCallStatus } from '@/page/chat/core/types/toolCall';
import { useMessageSiblings } from '@/page/chat/core/useMessageSiblings';
import { CitationMarkdown } from '@/page/chat/messages/citations/CitationMarkdown';
import { replaceReasoningCiteMarkers } from '@/page/chat/messages/citations/citationUtils';
import {
  findDecisionForAssistant,
  interruptedToolCallDisplayStatus,
  interruptedToolCallIds,
  toolCallArgumentsMatch,
} from '@/page/chat/messages/decisionTurn';
import { ToolCallExecution } from '@/page/localRuntime/ConversationExecutions';

import {
  DetailLoadState,
  useMessageDetails,
} from '../../conversation/MessageDetailsContext';
import {
  findToolMessageForToolCall,
  isTerminalToolCallStatus,
  isToolTurnStopped,
  resolveToolCallStatus,
} from './assistantMessageUtils';
import {
  collectStreamingToolCallOperations,
  resourceIdFromProcessedArgs,
} from './toolCallOperations';

interface IProps {
  conversation: ConversationDetail;
  message: MessageDetail;
  messages: MessageDetail[];
  citations: Citation[];
  messageOperator: MessageOperator;
  onRegenerate: (messageId: string) => void;
  isLastMessage: boolean;
  regenerateDisabled?: boolean;
  regenerating?: boolean;
  hideActions?: boolean;
  /** Render only the answer body, without reasoning or tool call UI. */
  suppressProcessUi?: boolean;
  expandProcessDetails?: boolean;
  stoppedAnswer?: boolean;
  onShare?: (messageId: string) => void;
  busyDecisionId?: string | null;
}

interface IToolCall {
  toolCallId: string;
  toolMessageId?: string;
  inStreaming?: boolean;
  functionName: string;
  name: string;
  args: ProcessedArg[];
  rawArguments?: string;
  resourceId?: string;
  status: ToolCallStatus;
  operations?: ToolCallFrontendOperation[];
}

function toolStateIcon(status: ToolCallStatus) {
  switch (status) {
    case ToolCallStatus.PENDING:
      return <Spinner className="size-4" />;
    case ToolCallStatus.INTERRUPTED:
      return <MessageCircleWarning className="size-4" />;
    case ToolCallStatus.RUNNING:
      return <Spinner className="size-4" />;
    case ToolCallStatus.SUCCESS:
      return <Check className="size-4 text-green-600" />;
    case ToolCallStatus.FAILED:
      return <X className="size-4 text-red-600" />;
    case ToolCallStatus.STOPPED:
      return <Ban className="size-4" />;
    case ToolCallStatus.REJECTED:
      return <Ban className="size-4 text-red-600" />;
    case ToolCallStatus.UNKNOWN:
      return <CircleHelp className="size-4 text-muted-foreground" />;
    default:
      return null;
  }
}

export function AssistantMessage(props: IProps) {
  const {
    message,
    citations,
    messages,
    conversation,
    messageOperator,
    onRegenerate,
    isLastMessage,
    regenerateDisabled = false,
    regenerating = false,
    hideActions = false,
    suppressProcessUi = false,
    expandProcessDetails = false,
    stoppedAnswer = false,
    onShare,
    busyDecisionId,
  } = props;
  const { t } = useTranslation();
  const app = useApp();
  const details = useMessageDetails();
  const loadDetails = () => {
    void details.load([
      message.id,
      ...messages
        .filter(item =>
          message.tool_call_summaries?.some(
            tool => tool.id === item.message.tool_call_id
          )
        )
        .map(item => item.id),
    ]);
  };
  const collapseDetailsByDefault =
    !expandProcessDetails &&
    message.details_loaded !== undefined &&
    isTerminalMessageStatus(message.status);
  const openAIMessage = message.message;
  const channel = message.attrs?.user_context?.channel;

  const { siblings, currentIndex, hasSiblings, handlePrevious, handleNext } =
    useMessageSiblings(message.id, messageOperator);

  const domList: React.ReactNode[] = [];
  if (
    !suppressProcessUi &&
    (openAIMessage.reasoning_content?.trim() || message.has_reasoning)
  ) {
    domList.push(
      <Accordion
        type="single"
        collapsible
        key={'reasoning_' + message.id}
        defaultValue={
          collapseDetailsByDefault ? undefined : 'reasoning_' + message.id
        }
        onValueChange={value => {
          trackButtonClick('chat_reasoning_toggle', { open: Boolean(value) });
          if (value) loadDetails();
        }}
        className="mb-3"
      >
        <AccordionItem value={'reasoning_' + message.id}>
          <AccordionTrigger>{t('chat.tools.reasoning')}</AccordionTrigger>
          <AccordionContent className="text-muted-foreground">
            <DetailLoadState {...details} retry={loadDetails} />
            {replaceReasoningCiteMarkers(
              openAIMessage.reasoning_content?.trim() || ''
            )}
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    );
  }
  const content = openAIMessage.content?.trim() ?? '';
  if (content || (stoppedAnswer && !hideActions)) {
    domList.push(
      <CitationMarkdown
        key={'content_' + message.id}
        status={message.status}
        content={content}
        stoppedAnswer={stoppedAnswer}
        citations={citations}
        conversation={conversation}
        messageId={message.id}
        onRegenerate={onRegenerate}
        regenerateDisabled={regenerateDisabled}
        regenerating={regenerating}
        hasSiblings={hasSiblings}
        currentIndex={currentIndex}
        siblingsLength={siblings.length}
        createdAt={message.created_at}
        channel={channel}
        onPrevious={handlePrevious}
        onNext={handleNext}
        isLastMessage={isLastMessage}
        hideActions={hideActions}
        onShare={onShare}
      />
    );
  }

  const toolCalls: IToolCall[] = [];

  if (openAIMessage.tool_calls) {
    for (const toolCall of openAIMessage.tool_calls) {
      const functionName = t(
        `chat.messages.tool_calls.function_name.${toolCall.function.name}`,
        t('chat.messages.tool_calls.function_name.unknown')
      );
      const args: ProcessedArg[] = processArgs(
        JSON.parse(toolCall.function.arguments),
        t
      );
      const toolMessage = findToolMessageForToolCall(messages, toolCall.id);
      const functionStatus = resolveToolCallStatus(
        toolMessage,
        isToolTurnStopped(messages, message.id)
      );

      toolCalls.push({
        toolCallId: toolCall.id,
        toolMessageId: toolMessage?.id,
        inStreaming: toolMessage?.attrs?.tool_call?.in_streaming,
        operations: toolMessage?.attrs?.tool_call?.operations,
        functionName: toolCall.function.name,
        name: functionName,
        args,
        rawArguments: toolCall.function.arguments,
        resourceId: resourceIdFromProcessedArgs(args),
        status: functionStatus,
      });
    }
  }
  if (!openAIMessage.tool_calls?.length) {
    for (const summary of message.tool_call_summaries ?? []) {
      toolCalls.push({
        toolCallId: summary.id,
        functionName: summary.name,
        name: t(
          `chat.messages.tool_calls.function_name.${summary.name}`,
          t('chat.messages.tool_calls.function_name.unknown')
        ),
        args: [],
        status: resolveToolCallStatus(
          findToolMessageForToolCall(messages, summary.id),
          isToolTurnStopped(messages, message.id)
        ),
      });
    }
  }
  if (message.attrs?.tool_call?.interrupts) {
    const decision = findDecisionForAssistant(message, messages);
    const busy = Boolean(decision && busyDecisionId === decision.id);
    const exactInterruptedIds = interruptedToolCallIds(message);
    if (exactInterruptedIds) {
      for (const toolCall of toolCalls) {
        if (!exactInterruptedIds.includes(toolCall.toolCallId)) continue;
        const result = findToolMessageForToolCall(
          messages,
          toolCall.toolCallId
        );
        if (result?.attrs?.error_message || result?.attrs?.error_code) {
          toolCall.status = ToolCallStatus.UNKNOWN;
          continue;
        }
        if (isTerminalToolCallStatus(toolCall.status)) continue;
        toolCall.status = interruptedToolCallDisplayStatus(
          decision,
          messages,
          busy
        );
      }
    } else {
      for (const interrupt of message.attrs.tool_call.interrupts) {
        const functionName = t(
          `chat.messages.tool_calls.function_name.${interrupt.name}`
        );

        for (const toolCall of toolCalls) {
          if (
            toolCall.name !== functionName ||
            !toolCallArgumentsMatch(toolCall.rawArguments, interrupt.args)
          )
            continue;
          const result = findToolMessageForToolCall(
            messages,
            toolCall.toolCallId
          );
          if (result?.attrs?.error_message || result?.attrs?.error_code) {
            toolCall.status = ToolCallStatus.UNKNOWN;
            continue;
          }
          if (isTerminalToolCallStatus(toolCall.status)) continue;
          toolCall.status = interruptedToolCallDisplayStatus(
            decision,
            messages,
            busy
          );
        }
      }
    }
  }

  const processedToolMessageIds = useRef<Set<string>>(new Set());

  const hasPendingToolCalls =
    toolCalls.length > 0 &&
    toolCalls.some(toolCall => !isTerminalToolCallStatus(toolCall.status));

  useEffect(() => {
    if (toolCalls.length === 0) return;
    const operations = collectStreamingToolCallOperations(
      toolCalls,
      processedToolMessageIds.current
    );
    for (const operation of operations) {
      app.fire(operation.name, operation.args?.resource_id);
    }
  }, [app, toolCalls]);

  if (toolCalls.length > 0 && !suppressProcessUi) {
    domList.push(
      <Accordion
        type="single"
        collapsible
        key={'tool_calls' + message.id}
        defaultValue={
          collapseDetailsByDefault ? undefined : 'tool_calls_' + message.id
        }
        onValueChange={value => {
          trackButtonClick('chat_tools_toggle', { open: Boolean(value) });
          if (value) loadDetails();
        }}
        className="mb-3"
      >
        <AccordionItem value={'tool_calls_' + message.id}>
          <AccordionTrigger>
            <span>
              {hasPendingToolCalls && (
                <span>
                  <Spinner className="inline-block size-4" />
                  &nbsp;
                </span>
              )}
              {t('chat.tools.tool_calls')}
            </span>
          </AccordionTrigger>
          <AccordionContent className="text-muted-foreground">
            <DetailLoadState {...details} retry={loadDetails} />
            <ul>
              {toolCalls.map((toolCall, index) => (
                <li
                  key={'tool_call_' + toolCall.name + '_' + index}
                  className="flex items-center gap-2"
                >
                  {toolStateIcon(toolCall.status)}
                  <b>{toolCall.name}</b>
                  {toolCall.status === ToolCallStatus.STOPPED && (
                    <span>{t('chat.tool_stopped')}</span>
                  )}
                  <ToolCallArgs args={toolCall.args} />
                </li>
              ))}
            </ul>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    );
    for (const toolCall of toolCalls) {
      if (toolCall.functionName !== 'execute_local_command') continue;
      domList.push(
        <div key={'local_execution_' + toolCall.toolCallId} className="mb-3">
          <ToolCallExecution
            placement={expandProcessDetails ? 'details' : 'inline'}
            toolCallId={toolCall.toolCallId}
            toolCallDone={isTerminalToolCallStatus(toolCall.status)}
          />
        </div>
      );
    }
  }
  if (
    !stoppedAnswer &&
    [MessageStatus.PENDING, MessageStatus.STREAMING].includes(message.status)
  ) {
    // Keep position with action button in citation markdown
    domList.push(
      <div
        key={'response_loading_' + message.id}
        className="flex items-center mt-3 mb-1.5 gap-x-2"
      >
        <Spinner className="text-muted-foreground size-4" />
        {message.attrs?.metrics?.tokens && (
          <div className="text-muted-foreground text-sm">
            {t('chat.messages.metrics.tps', {
              tokens: message.attrs?.metrics?.tokens ?? 0,
              tps: message.attrs?.metrics?.tps ?? 0,
            })}
          </div>
        )}
      </div>
    );
  }
  return domList.length === 1 ? domList[0] : domList;
}
