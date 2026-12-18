import posthog from 'posthog-js';
import { v4 as uuid, validate as isUUID } from 'uuid';

import type { ConversationDetail } from '@/page/chat/core/types/conversation';

import {
  type ActionIdentity,
  behaviorUser,
  migrationFields,
} from './behaviorMigration';
import { captureBusiness } from './businessEvents';

interface Attempt {
  conversation: string;
  fields: ActionIdentity & {
    migration_group?: string;
    surface: string;
    channel: string;
    trace_id?: string;
  };
  userMessage?: string;
  assistantMessage?: string;
}
// Only IDs and timing survive a reload. Keep pending turns scoped to this tab and account.
function storageKey() {
  return 'posthog:pending-chat:' + (behaviorUser() || 'anonymous');
}
let unsaved: { key: string; attempts: Record<string, Attempt> } | undefined;
function pending(): Record<string, Attempt> {
  if (!posthog.__loaded) return {};
  const key = storageKey();
  if (unsaved?.key === key) return unsaved.attempts;
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? '{}');
    return stored && typeof stored === 'object' && !Array.isArray(stored)
      ? stored
      : {};
  } catch {
    return {};
  }
}
function store(attempts: Record<string, Attempt>) {
  const key = storageKey();
  try {
    if (Object.keys(attempts).length)
      sessionStorage.setItem(key, JSON.stringify(attempts));
    else sessionStorage.removeItem(key);
    unsaved = undefined;
  } catch {
    // Keep retries paired even when storage is blocked or full.
    unsaved = {
      key,
      attempts: Object.fromEntries(Object.entries(attempts).slice(-100)),
    };
  }
}

export function beginHomeChat(surface: string, traceparent?: string) {
  if (!posthog.__loaded) return;
  const id = uuid();
  beginChat(id, '', surface, traceparent);
  return id;
}
export function beginChat(
  id: string,
  conversation: string,
  surface: string,
  traceparent?: string
): ActionIdentity | undefined {
  if (!posthog.__loaded) return;
  const attempts = pending();
  const existing = attempts[id];
  if (existing?.fields) {
    if (conversation && existing.conversation !== conversation) {
      existing.conversation = conversation;
      store(attempts);
    }
    // Do not allow broken session data to become request headers.
    const { action_id, action_started_at, migration_group } = existing.fields;
    if (
      migration_group === 'shadow' &&
      isUUID(action_id) &&
      Number.isFinite(Date.parse(action_started_at))
    )
      return { action_id, action_started_at };
    return;
  }
  const fields = {
    ...migrationFields(),
    action_type: 'ai_conversation',
    action_id: uuid(),
    action_started_at: new Date().toISOString(),
    channel: 'web',
    surface,
    trace_id: traceparent?.split('-')[1],
  };
  attempts[id] = { conversation, fields };
  store(attempts);
  captureBusiness('ai_conversation_started', {
    ...fields,
    occurred_at: fields.action_started_at,
    chat_id: conversation || undefined,
  });
  return fields.migration_group === 'shadow' ? fields : undefined;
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
    occurred_at: new Date().toISOString(),
    result_source: 'client',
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
          : 'success'
    );
  }
}
