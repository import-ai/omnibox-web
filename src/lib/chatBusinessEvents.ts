import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import type { ConversationDetail } from '@/page/chat/core/types/conversation';

import { captureBusiness } from './businessEvents';
import {
  guarded,
  loadedChatTurn,
  rememberChatRequest,
  seenChatTurn,
  settleChatTurn,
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
  userMessage?: string;
  assistantMessage?: string;
}
// Only IDs and timing survive a reload. Keep pending turns scoped to this tab and account.
function storageKey() {
  return 'posthog:pending-chat:' + (localStorage.getItem('uid') ?? 'anonymous');
}
function pending(): Record<string, Attempt> {
  if (!posthog.__loaded) return {};
  return (
    guarded(() => JSON.parse(sessionStorage.getItem(storageKey()) ?? '{}')) ??
    {}
  );
}
function store(attempts: Record<string, Attempt>) {
  guarded(() => {
    if (Object.keys(attempts).length)
      sessionStorage.setItem(storageKey(), JSON.stringify(attempts));
    else sessionStorage.removeItem(storageKey());
  });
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
    // The reply of an earlier attempt is not the one this waits for.
    delete existing.assistantMessage;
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

export function bindChatMessage(
  id: string | undefined,
  message: string | undefined,
  role: 'user' | 'assistant'
) {
  if (!id || !message) return;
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
  const isPaused = Boolean(leaf.attrs?.tool_call?.interrupts?.length);
  // Text before a tool call is complete on its own, but the turn goes on
  // unless the tool waits for an approval.
  if (outcome === 'success' && !isAnswer && !isPaused) return;
  const hasAnswer = isAnswer && Boolean(leaf.message.content?.trim());
  const errorCode = outcome === 'failed' ? leaf.attrs?.error_code : undefined;
  const { turnId, requestId } = loadedChatTurn(leaf, page.mapping);
  const settled = {
    turnId,
    messageId: leaf.id,
    outcome,
    errorCode,
    hasAnswer,
  } as const;
  for (const [id, attempt] of Object.entries(attempts)) {
    if (attempt.conversation !== conversation) continue;
    // Only the stored attempts survive a reload.
    if (id !== requestId && attempt.assistantMessage !== leaf.id) continue;
    bindChatMessage(id, leaf.id, 'assistant');
    finishChat(id, outcome, errorCode);
    settleChatTurn({ requestId: id, chatId: conversation }, settled);
  }
  // An answered approval has no business record, and a request that was reported
  // as failed can still have been answered.
  if (requestId && !attempts[requestId] && seenChatTurn(requestId))
    settleChatTurn({ requestId, chatId: conversation }, settled);
}
