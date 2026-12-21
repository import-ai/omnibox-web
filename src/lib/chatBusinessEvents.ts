import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import type { ConversationDetail } from '@/page/chat/core/types/conversation';

import { captureBusiness } from './businessEvents';
import {
  bindErrorMessage,
  restoreErrorAttempt,
  startErrorAttempt,
} from './chatDisplay';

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
  const attempts = pending();
  const existing = attempts[id];
  if (existing) {
    restoreErrorAttempt(id, existing.fields);
    if (conversation && existing.conversation !== conversation) {
      existing.conversation = conversation;
      store(attempts);
    }
    return;
  }
  const fields = {
    action_id: uuid(),
    action_started_at: new Date().toISOString(),
    channel: 'web',
    surface,
    click_event_id: posthogEventId,
  };
  startErrorAttempt(id, fields);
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
    restoreErrorAttempt(id, attempt.fields);
    bindErrorMessage(id, message);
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
  restoreErrorAttempt(id, attempt.fields);
  bindErrorMessage(id, attempt.assistantMessage ?? attempt.userMessage);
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
  let parent = page.mapping[leaf.parent_id];
  while (parent && parent.message.role !== 'user')
    parent = page.mapping[parent.parent_id];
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
    finishChat(
      id,
      leaf.status === 'stopped'
        ? 'cancelled'
        : leaf.status === 'failed'
          ? 'failed'
          : 'success',
      leaf.status === 'failed' ? leaf.attrs?.error_code : undefined
    );
  }
}
