import { v4 as uuidv4 } from 'uuid';

import { FORCE_PRIVATE_SEARCH } from '@/const';
import { ResourceMeta } from '@/interface.ts';
import {
  beginChat,
  bindChatMessage,
  finishChat,
  pendingChat,
} from '@/lib/chatBusinessEvents';
import {
  chatErrorDetails,
  isChatCancellation,
  isTransientChatError,
} from '@/lib/chatErrors';
import { reportChatError } from '@/lib/chatErrorTracking';
import {
  type ChatTrigger,
  guarded,
  linkChatRun,
  linkChatTurn,
  loadedChatRun,
  observeChatStream,
  resumedChatRequest,
} from '@/lib/chatSteps';
import { http } from '@/lib/request';
import { createStreamTransport } from '@/lib/streamTransport';
import { WizardLang } from '@/lib/wizardLang';
import type {
  ChatImageInput,
  ChatMessageDisplayPart,
} from '@/page/chat/chat-input/types';
import {
  AgentRequestChannel,
  ChatRequestBody,
  ChatTool,
  IResTypeContext,
  PrivateSearch,
  PrivateSearchResource,
  ToolType,
} from '@/page/chat/chat-input/types';
import { MessageOperator } from '@/page/chat/core/messageOperator.ts';
import {
  messageProcessor,
  parseChatResponse,
} from '@/page/chat/core/messageProcessor.ts';
import {
  ChatDeltaResponse,
  isTerminalMessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse.ts';
import {
  ConversationDetail,
  MessageDetail,
} from '@/page/chat/core/types/conversation';
import { cacheMessageDisplayParts } from '@/page/chat/messages/messageDisplayPartsCache';
import { checkInviteTasks } from '@/page/inviteReferral/settlement';

function getPrivateSearchResources(
  context: IResTypeContext[]
): PrivateSearchResource[] {
  return context.map(item => {
    return {
      name: item.resource.name || '',
      id: item.resource.id,
      type: item.type,
      resource_type: item.resource.resource_type,
      attrs: item.resource.attrs,
    };
  });
}

/**
 * Convert ChatTool[] from backend to ToolType[] and IResTypeContext[] for UI
 */
export function extractToolsAndContext(chatTools: ChatTool[]): {
  tools: ToolType[];
  context: IResTypeContext[];
} {
  const tools: ToolType[] = [];
  const context: IResTypeContext[] = [];

  for (const tool of chatTools) {
    if (tool.name === ToolType.PRIVATE_SEARCH) {
      tools.push(ToolType.PRIVATE_SEARCH);
      if ('resources' in tool && tool.resources) {
        for (const res of tool.resources) {
          context.push({
            type: res.type,
            resource: {
              id: res.id,
              name: res.name,
            } as ResourceMeta,
          });
        }
      }
    } else if (tool.name === ToolType.WEB_SEARCH) {
      tools.push(ToolType.WEB_SEARCH);
    } else if (tool.name === ToolType.REASONING) {
      tools.push(ToolType.REASONING);
    }
  }

  return { tools, context };
}

/**
 * Extract original tools/settings from a message's attributes with fallback to current state
 */
export function extractOriginalMessageSettings(message: MessageDetail): {
  originalTools: ToolType[];
  originalContext: IResTypeContext[];
  originalLang: WizardLang;
  originalEnableThinking: boolean | undefined;
} {
  let originalTools: ToolType[] = [];
  let originalContext: IResTypeContext[] = [];
  let originalLang: WizardLang = '简体中文';
  let originalEnableThinking: boolean | undefined = false;

  if (message?.attrs?.tools) {
    const extracted = extractToolsAndContext(message.attrs.tools);
    originalTools = extracted.tools;
    originalContext = extracted.context;
  }
  if (message?.attrs?.lang) {
    originalLang = message.attrs.lang;
  }
  if (message?.attrs?.enable_thinking !== undefined) {
    originalEnableThinking = message.attrs.enable_thinking;
  }

  return {
    originalTools,
    originalContext,
    originalLang,
    originalEnableThinking,
  };
}

export function prepareMessageContent(
  query: string,
  tools: ToolType[],
  context: IResTypeContext[],
  currentResourceId?: string
) {
  const body: Pick<ChatRequestBody, 'query' | 'tools' | 'current_resource_id'> =
    { query };
  if (currentResourceId) {
    body.current_resource_id = currentResourceId;
  }
  if (context.length > 0 && !tools.includes(ToolType.PRIVATE_SEARCH)) {
    tools = [ToolType.PRIVATE_SEARCH, ...tools];
  }
  if (FORCE_PRIVATE_SEARCH && !tools.includes(ToolType.PRIVATE_SEARCH)) {
    tools = [ToolType.PRIVATE_SEARCH, ...tools];
  }
  for (const tool of tools) {
    if (tool === ToolType.REASONING) {
      continue;
    } else if (tool === ToolType.PRIVATE_SEARCH) {
      body.tools = body?.tools || [];
      const tool: PrivateSearch = {
        name: ToolType.PRIVATE_SEARCH,
        resources: getPrivateSearchResources(context),
      };
      body.tools.push(tool);
    } else if (tool === ToolType.WEB_SEARCH) {
      body.tools = body?.tools || [];
      body.tools.push({ name: tool });
    } else {
      throw new Error(`Unknown tool type: ${tool}`);
    }
  }

  return body;
}

export function prepareBody(
  conversationId: string,
  query: string,
  tools: ToolType[],
  context: IResTypeContext[],
  channel: AgentRequestChannel,
  parent_message_id: string | undefined,
  lang: WizardLang | undefined,
  enable_thinking?: boolean,
  currentResourceId?: string,
  edition?: 'basic' | 'pro',
  level?: string
): ChatRequestBody {
  const body: ChatRequestBody = {
    conversation_id: conversationId,
    ...prepareMessageContent(query, tools, context, currentResourceId),
    lang,
    channel,
  };
  if (edition && level) {
    body.edition = edition;
    body.level = level;
  } else {
    body.enable_thinking = enable_thinking ?? false;
  }
  if (!edition && tools.includes(ToolType.REASONING))
    body.enable_thinking = true;
  if (parent_message_id) {
    body.parent_message_id = parent_message_id;
  }
  return body;
}

export function beginPendingQuery(
  operator: MessageOperator,
  query: string,
  parentId?: string,
  attrs?: MessageDetail['attrs'],
  id: string = uuidv4(),
  activate = true
): string {
  operator.add(
    {
      response_type: 'bos',
      id,
      role: OpenAIMessageRole.USER,
      parentId: parentId || '',
      created_at: new Date().toISOString(),
      attrs: { ...attrs, pending_query: true, client_request_id: id },
    },
    activate
  );
  operator.update({ response_type: 'delta', message: { content: query } }, id);
  return id;
}

// What a finished ask left behind, for callers that chain another request
// after it.
export interface AskOutcome {
  // The last assistant or tool message the server created, e.g. the rejected
  // tool result of a decision turn; the next request continues from it. User
  // messages never count: a reply under one would reuse it as the query.
  lastMessageId?: string;
  errorMessage?: string;
  // The server refused the request because the branch waits for a tool
  // decision (reported only when deferPendingInterrupt is set).
  pendingInterrupt?: { messageId: string; count: number };
  // The decisions were refused because another client already decided the
  // interrupt (reported only when reportAlreadyDecided is set).
  alreadyDecided?: boolean;
  failed: boolean;
  // The local pending user message of this request, if one was added.
  requestId?: string;
  // The server ID that local message got once accepted.
  acceptedMessageId?: string;
  // The stream broke while the turn itself may still be running. The caller
  // should reconcile with the server and resume instead of showing a failure.
  transientError?: boolean;
}

export interface AskOptions {
  trigger?: ChatTrigger;
  analyticsSurface?: string;
  posthogEventId?: string;
  approvalMode?: ChatRequestBody['approval_mode'];
  // Report a pending decision in the outcome instead of showing it as an
  // error, so the caller can decide it and send the message again.
  deferPendingInterrupt?: boolean;
  // Report an interrupt decided elsewhere in the outcome instead of showing
  // the refusal on the local decision message.
  reportAlreadyDecided?: boolean;
  // Ask the server to continue from the newest message below the parent
  // once any running reply has finished (a new question from the composer).
  followLatest?: boolean;
  // The server put the user message under another parent than requested.
  onReparented?: (parentId: string) => void;
  onUserMessageAccepted?: () => void;
  keepCurrentBranchUntilAccepted?: boolean;
}

export function ask(
  conversationId: string,
  query: string,
  tools: ToolType[],
  context: IResTypeContext[],
  channel: AgentRequestChannel,
  parent_message_id: string | undefined,
  messageOperator: MessageOperator,
  url: string,
  lang: WizardLang | undefined,
  namespaceId: string | undefined,
  shareId: string | undefined,
  sharePassword: string | undefined,
  enable_thinking?: boolean,
  tool_call?: ChatRequestBody['tool_call'],
  displayParts?: ChatMessageDisplayPart[],
  recommendedQuestionId?: string,
  currentResourceId?: string,
  images?: ChatImageInput[],
  pendingQueryId?: string,
  edition?: 'basic' | 'pro',
  level?: string,
  options: AskOptions = {}
) {
  const chatReq = prepareBody(
    conversationId,
    query,
    tools,
    context,
    channel,
    parent_message_id,
    lang,
    enable_thinking,
    currentResourceId,
    edition,
    level
  );
  chatReq.approval_mode = options.approvalMode;
  chatReq.namespace_id = namespaceId;
  chatReq.share_id = shareId;
  chatReq.share_password = sharePassword;
  if (tool_call) {
    chatReq.tool_call = tool_call;
  }
  if (recommendedQuestionId) {
    chatReq.recommended_question_id = recommendedQuestionId;
  }
  if (images?.length) {
    chatReq.images = images;
  }
  if (options.followLatest) {
    chatReq.follow_latest = true;
  }
  let pendingDisplayParts = displayParts?.length ? displayParts : undefined;
  const pendingId =
    pendingQueryId || !messageOperator.isUserMessage?.(parent_message_id)
      ? beginPendingQuery(
          messageOperator,
          query,
          parent_message_id,
          {
            tools: chatReq.tools,
            lang,
            enable_thinking,
            // Kept on the local message so sending it again keeps the strength.
            edition,
            level,
            composer: displayParts
              ? { display_parts: displayParts }
              : undefined,
            tool_call: tool_call
              ? { ...tool_call, status: 'pending' }
              : undefined,
          },
          pendingQueryId,
          !options.keepCurrentBranchUntilAccepted
        )
      : undefined;
  if (pendingId) chatReq.client_request_id = pendingId;
  let acceptedId = pendingId ? undefined : parent_message_id;
  // A direct send under an existing user message seeds acceptedId with that
  // message, but the server has not accepted this request yet. Preflight
  // refusals must still reach the caller in that case.
  let serverAccepted = false;
  let assistantId: string | undefined;
  const inviteUid =
    typeof window === 'undefined' ? null : window.localStorage.getItem('uid');
  let stopped = false;
  let streamError = false;
  const analyticsId =
    query.trim() && !tool_call?.decisions?.length
      ? (pendingId ?? uuidv4())
      : undefined;
  const errorStage = tool_call?.decisions?.length ? 'decision' : 'stream';
  const outcome: AskOutcome = { failed: false, requestId: pendingId };

  const stepRequestId = pendingId ?? analyticsId ?? uuidv4();
  const observer = observeChatStream({
    chatId: conversationId,
    requestId: stepRequestId,
    clickEventId: options.posthogEventId,
    trigger:
      tool_call?.decisions?.length && options.trigger !== 'retry'
        ? 'approval'
        : (options.trigger ?? 'send'),
    // Only the user can resend through here.
    isAuto: false,
    isServerNamed: !pendingId,
    edition,
    level,
  });

  const transport = createStreamTransport(
    url,
    chatReq,
    async data => {
      const chatResponse = parseChatResponse(data);
      data = JSON.stringify(chatResponse);
      observer.frame(chatResponse);
      if (
        chatResponse.response_type === 'error' &&
        chatResponse.code === 'interrupt_already_decided' &&
        options.reportAlreadyDecided &&
        !serverAccepted
      ) {
        outcome.failed = true;
        outcome.alreadyDecided = true;
        return;
      }
      if (
        chatResponse.response_type === 'error' &&
        // Both name a decision to settle before the question can go out: one
        // still waiting, or one accepted whose resume failed. Either is
        // resolved by a decision turn under that message.
        (chatResponse.code === 'pending_interrupt' ||
          chatResponse.code === 'decision_not_applied') &&
        chatResponse.message_id &&
        options.deferPendingInterrupt &&
        !serverAccepted
      ) {
        outcome.failed = true;
        outcome.pendingInterrupt = {
          messageId: chatResponse.message_id,
          count: chatResponse.interrupt_count || 1,
        };
        return;
      }
      if (
        chatResponse.response_type === 'bos' &&
        chatResponse.id &&
        chatResponse.role !== OpenAIMessageRole.USER
      ) {
        outcome.lastMessageId = chatResponse.id;
      }
      if (chatResponse.response_type === 'eos' && !chatResponse.id) {
        chatResponse.id = acceptedId;
        data = JSON.stringify(chatResponse);
      }
      const acceptsUserMessage =
        !serverAccepted &&
        chatResponse.response_type === 'bos' &&
        chatResponse.role === OpenAIMessageRole.USER;
      if (chatResponse.response_type === 'bos') {
        if (chatResponse.role === OpenAIMessageRole.USER) {
          // The server accepted this request even when the send was seeded
          // with a direct parent; the refusal guards must stop intercepting.
          serverAccepted = true;
          if (!acceptedId) {
            acceptedId = chatResponse.id;
            outcome.acceptedMessageId = chatResponse.id;
            if (
              chatResponse.parentId &&
              parent_message_id &&
              chatResponse.parentId !== parent_message_id
            )
              options.onReparented?.(chatResponse.parentId);
            // Also reconciles an older backend that does not echo the optional request ID.
            chatResponse.attrs = {
              ...chatResponse.attrs,
              client_request_id: pendingId,
            };
            data = JSON.stringify(chatResponse);
          }
        } else if (chatResponse.role === OpenAIMessageRole.ASSISTANT)
          assistantId = chatResponse.id;
      }
      if (
        chatResponse.response_type === 'bos' &&
        // A user message added meanwhile belongs to its own request.
        (chatResponse.role === 'assistant' ||
          (chatResponse.role === 'user' && chatResponse.id === acceptedId))
      )
        bindChatMessage(
          observer.requestId() === stepRequestId
            ? analyticsId
            : observer.requestId(),
          chatResponse.id,
          chatResponse.role
        );
      if (chatResponse.response_type === 'stopped') {
        stopped = true;
        finishChat(analyticsId, 'cancelled');
      }
      if (chatResponse.response_type === 'done' && !streamError && !stopped) {
        finishChat(analyticsId, 'success');
        checkInviteTasks(inviteUid);
      }
      if (chatResponse.response_type === 'error') {
        finishChat(analyticsId, 'failed', chatResponse.code);
        streamError = true;
        outcome.failed = true;
        outcome.errorMessage = chatResponse.message;
        reportChatError(chatResponse, {
          conversationId,
          requestId: pendingId,
          messageId: chatResponse.id || acceptedId || assistantId,
          parentMessageId: parent_message_id,
          channel,
          stage: errorStage,
          shareId,
          clientState: acceptedId ? 'streaming' : 'sending',
        });
        if (!chatResponse.id && !acceptedId) {
          chatResponse.id = pendingId;
          data = JSON.stringify(chatResponse);
        }
      }
      messageProcessor(messageOperator, data);
      if (acceptsUserMessage) options.onUserMessageAccepted?.();

      if (
        pendingDisplayParts &&
        chatResponse.response_type === 'bos' &&
        chatResponse.role === OpenAIMessageRole.USER
      ) {
        cacheMessageDisplayParts(chatResponse.id, pendingDisplayParts);
        messageOperator.update(
          {
            response_type: 'delta',
            message: {},
            attrs: {
              composer: {
                display_parts: pendingDisplayParts,
              },
            },
          } as ChatDeltaResponse,
          chatResponse.id
        );
        pendingDisplayParts = undefined;
      }
    },
    streamCancelUrl(url),
    observer.opened,
    options.posthogEventId
  );
  return {
    ...transport,
    outcome,
    cancel: async () => {
      await observer.cancel(transport.cancel);
      finishChat(analyticsId, 'cancelled');
    },
    start: async () => {
      if (analyticsId)
        beginChat(
          analyticsId,
          conversationId,
          options.analyticsSurface ?? 'conversation',
          options.posthogEventId
        );
      // Answering an existing message: its turn now belongs to this request.
      if (!pendingId) linkChatTurn(parent_message_id, stepRequestId);
      observer.requested(Boolean(tool_call?.decisions?.length));
      try {
        try {
          await transport.start();
        } catch (error) {
          if (!isChatCancellation(error) && !isTransientChatError(error))
            observer.failed(chatErrorDetails(error).code);
          throw error;
        } finally {
          observer.closed(Boolean(transport.isDetached?.()));
        }
        if (
          !transport.isDetached?.() &&
          !streamError &&
          !['done', 'stopped'].includes(transport.getLastResponseType?.() ?? '')
        ) {
          outcome.failed = true;
          outcome.transientError = true;
        }
      } catch (error) {
        if (isChatCancellation(error)) return;
        outcome.failed = true;
        outcome.errorMessage ??=
          error instanceof Error ? error.message : String(error);
        if (isTransientChatError(error)) {
          outcome.transientError = true;
          return;
        }
        finishChat(analyticsId, 'failed', chatErrorDetails(error).code);
        if (!streamError) {
          let id = pendingId;
          if (acceptedId) {
            id = assistantId || uuidv4();
            if (!assistantId)
              messageOperator.add({
                response_type: 'bos',
                id,
                role: OpenAIMessageRole.ASSISTANT,
                parentId: acceptedId,
                created_at: new Date().toISOString(),
                // Client-only: history requests must not use it as a branch.
                attrs: { client_request_id: id },
              });
          }
          reportChatError(error, {
            conversationId,
            requestId: pendingId,
            messageId: id,
            parentMessageId: parent_message_id,
            channel,
            stage: tool_call?.decisions?.length ? 'decision' : 'transport',
            shareId,
            clientState: acceptedId ? 'streaming' : 'sending',
          });
          messageOperator.error(
            {
              response_type: 'error',
              message: 'Unknown error',
              ...chatErrorDetails(error),
            },
            id
          );
        }
      }
    },
  };
}

export function resumeStream(
  conversationId: string,
  messageOperator: MessageOperator,
  url: string,
  lastEventId?: string,
  context: {
    channel?: string;
    shareId?: string;
    requestId?: string;
    /** The message on screen that the stream continues. */
    leaf?: MessageDetail;
    mapping?: ConversationDetail['mapping'];
  } = {},
  onOpen?: () => void
) {
  const requestId = context.requestId || uuidv4();
  const { leaf } = context;
  const run = guarded(() => {
    const loaded = leaf && loadedChatRun(leaf, context.mapping);
    if (loaded) linkChatRun(loaded);
    return loaded;
  });
  const turn = run?.[run.length - 1];
  const known = resumedChatRequest(run, context.requestId);
  const pending = pendingChat(conversationId, known, turn);
  // The click of another request must not go with this one.
  const active =
    context.requestId && pending?.requestId !== known ? undefined : pending;
  const observer = observeChatStream({
    chatId: conversationId,
    ...active,
    ...(context.requestId && { requestId: known }),
  });
  if (leaf)
    observer.loaded({
      id: leaf.id,
      role: leaf.message.role,
      turnId: turn?.turnId,
      startedBy: turn?.startedBy,
      phase: leaf.attrs?.answer_phase ?? leaf.attrs?.context?.answer_phase,
      hasToolCalls: Boolean(leaf.message.tool_calls?.length),
      hasText: Boolean(leaf.message.content?.trim()),
    });
  // The message on screen can turn out to be of another request.
  const clickEventId =
    observer.requestId() === active?.requestId
      ? active?.clickEventId
      : undefined;
  const transport = createStreamTransport(
    url,
    {
      conversation_id: conversationId,
      last_event_id: lastEventId,
      client_request_id: requestId,
    },
    async data => {
      const chatResponse = parseChatResponse(data);
      observer.frame(chatResponse);
      if (chatResponse.response_type === 'error') {
        reportChatError(chatResponse, {
          conversationId,
          requestId,
          messageId: chatResponse.id,
          channel: context.channel || 'web',
          stage: 'resume',
          shareId: context.shareId,
          clientState: 'resuming',
        });
      }
      messageProcessor(messageOperator, data);
    },
    streamCancelUrl(url),
    () => {
      observer.opened();
      onOpen?.();
    },
    clickEventId
  );
  return {
    ...transport,
    cancel: () => observer.cancel(transport.cancel),
    start: async () => {
      observer.connecting();
      try {
        try {
          await transport.start();
        } finally {
          observer.closed(Boolean(transport.isDetached?.()));
        }
      } catch (error) {
        if (!isChatCancellation(error)) {
          reportChatError(error, {
            conversationId,
            requestId,
            channel: context.channel || 'web',
            stage: 'resume',
            shareId: context.shareId,
            clientState: 'resuming',
          });
        }
        throw error;
      }
    },
  };
}

function streamCancelUrl(url: string) {
  return url.replace(/\/(?:ask|write|stream\/resume)$/, '/stream/cancel');
}

export async function stopStream({
  cancel,
  cancelUrl,
  conversationId,
  messageId,
  messageOperator,
  setLoading,
}: {
  cancel?: (() => Promise<void>) | null;
  cancelUrl: string;
  conversationId: string;
  messageId?: string;
  messageOperator: MessageOperator;
  setLoading: (loading: boolean) => void;
}) {
  try {
    if (cancel) {
      await cancel();
    } else {
      await http.post(
        cancelUrl,
        { conversation_id: conversationId },
        { mute: true }
      );
    }
    messageOperator.stop(messageId);
  } finally {
    setLoading(false);
  }
}

/**
 * Find the first message whose parent_id does not exist in the messages array
 * This is typically the root message of a conversation
 */
export function findFirstMessageWithMissingParent(
  messages: MessageDetail[]
): MessageDetail | undefined {
  const idSet = new Set(messages.map(msg => msg.id));
  return messages.find(msg => !idSet.has(msg.parent_id));
}

export { isTerminalMessageStatus };
