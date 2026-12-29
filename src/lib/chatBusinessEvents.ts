import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import type { ConversationDetail } from '@/page/chat/core/types/conversation';

import { captureBusiness } from './businessEvents';
import {
  linkChatTurn,
  openChatTurn,
  rememberChatRequest,
  settleChatTurn,
  settledChatRequest,
} from './chatSteps';

interface Attempt {
  conversation: string;
  fields: {
    action_id: string;
    action_started_at: string;
    surface: string;
    channel: string;
    click_event_id?: string;
  };
  /** The latest click that sent this turn; the events keep the first one. */
  clickEventId?: string;
  userMessage?: string;
  assistantMessage?: string;
}
// Only IDs and timing survive a reload. Keep pending turns scoped to this tab and account.
function storageKey() {
  return 'posthog:pending-chat:' + (localStorage.getItem('uid') ?? 'anonymous');
}
function pending(): Record<string, Attempt> {
  if (!posthog.__loaded) return {};
  return JSON.parse(sessionStorage.getItem(storageKey()) ?? '{}');
}
function store(attempts: Record<string, Attempt>) {
  if (Object.keys(attempts).length)
    sessionStorage.setItem(storageKey(), JSON.stringify(attempts));
  else sessionStorage.removeItem(storageKey());
}

export function beginHomeChat(surface: string, posthogEventId?: string) {
  if (!posthog.__loaded) return;
  const id = uuid();
  beginChat(id, '', surface, posthogEventId);
  return id;
}
export function beginChat(
  id: string,
  conversation: string,
  surface: string,
  posthogEventId?: string
) {
  if (!posthog.__loaded) return;
  rememberChatRequest({
    requestId: id,
    chatId: conversation || undefined,
    clickEventId: posthogEventId,
  });
  const attempts = pending();
  const existing = attempts[id];
  if (existing) {
    if (conversation) existing.conversation = conversation;
    if (posthogEventId) existing.clickEventId = posthogEventId;
    store(attempts);
    return;
  }
  const fields = {
    action_id: uuid(),
    action_started_at: new Date().toISOString(),
    channel: 'web',
    surface,
    click_event_id: posthogEventId,
  };
  attempts[id] = { conversation, fields };
  store(attempts);
  captureBusiness('ai_conversation_started', {
    ...fields,
    chat_id: conversation || undefined,
  });
}

/** The given unfinished turn, or the only one of a conversation. */
export function pendingChat(conversation: string, knownRequestId?: string) {
  const matches = Object.entries(pending()).filter(
    ([, attempt]) => attempt.conversation === conversation
  );
  const known = matches.find(([id]) => id === knownRequestId);
  if (known) matches.splice(0, matches.length, known);
  // Answering an approval is not a new conversation turn, only an attempt.
  const open = !known && openChatTurn(knownRequestId);
  if (open) return open;
  if (matches.length !== 1) return undefined;
  const [requestId, attempt] = matches[0];
  return {
    requestId,
    clickEventId: attempt.clickEventId ?? attempt.fields.click_event_id,
  };
}

export function bindChatMessage(
  id: string | undefined,
  message: string | undefined,
  role: 'user' | 'assistant'
) {
  if (!id || !message) return;
  if (role === 'user') linkChatTurn(message, id);
  const attempts = pending();
  const attempt = attempts[id];
  if (attempt) {
    attempt[role === 'user' ? 'userMessage' : 'assistantMessage'] = message;
    store(attempts);
  }
}

export function finishChat(
  id: string | undefined,
  status: 'success' | 'cancelled' | 'failed',
  error_code?: string
) {
  if (!id) return;
  const attempts = pending();
  const attempt = attempts[id];
  if (!attempt) return;
  delete attempts[id];
  store(attempts);
  captureBusiness(`ai_conversation_${status}`, {
    ...attempt.fields,
    status,
    chat_id: attempt.conversation || undefined,
    message_id: attempt.assistantMessage ?? attempt.userMessage,
    error_code,
  });
}

// A queued send or a disconnected stream can finish on the server after the original request.
export function reconcileChatHistory(
  conversation: string,
  page: ConversationDetail
) {
  if (!page?.current_node) return;
  const attempts = pending();
  const leaf = page.mapping?.[page.current_node];
  if (
    leaf?.message.role !== 'assistant' ||
    !['success', 'stopped', 'failed'].includes(leaf.status)
  )
    return;
  const outcome =
    leaf.status === 'stopped'
      ? 'cancelled'
      : leaf.status === 'failed'
        ? 'failed'
        : 'success';
  const phase = leaf.attrs?.answer_phase ?? leaf.attrs?.context?.answer_phase;
  const isAnswer = phase !== 'process' && !leaf.message.tool_calls?.length;
  // Text before a tool call is complete on its own, but the turn goes on.
  if (outcome === 'success' && !isAnswer) return;
  const hasAnswer = isAnswer && Boolean(leaf.message.content?.trim());
  const errorCode = outcome === 'failed' ? leaf.attrs?.error_code : undefined;
  let parent = page.mapping[leaf.parent_id];
  while (parent && parent.message.role !== 'user')
    parent = page.mapping[parent.parent_id];
  const settled = {
    turnId: parent?.id,
    messageId: leaf.id,
    outcome,
    errorCode,
    hasAnswer,
  } as const;
  for (const [id, attempt] of Object.entries(attempts)) {
    if (attempt.conversation !== conversation) continue;
    if (
      attempt.assistantMessage
        ? attempt.assistantMessage !== leaf.id
        : !parent ||
          (parent.id !== attempt.userMessage &&
            parent.attrs?.client_request_id !== id)
    )
      continue;
    bindChatMessage(id, leaf.id, 'assistant');
    finishChat(id, outcome, errorCode);
    settleChatTurn(
      {
        requestId: id,
        chatId: conversation,
        clickEventId: attempt.clickEventId ?? attempt.fields.click_event_id,
      },
      settled
    );
  }
  // An answered approval has steps to finish, but no turn of its own above.
  const requestId =
    settledChatRequest({
      id: leaf.id,
      turnId: parent?.id,
      answered: outcome === 'success' && hasAnswer,
    }) ?? parent?.attrs?.client_request_id;
  if (requestId && !attempts[requestId] && openChatTurn(requestId))
    settleChatTurn({ requestId, chatId: conversation }, settled);
}
