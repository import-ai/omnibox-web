import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import type { ConversationDetail } from '@/page/chat/core/types/conversation';

import { captureBusiness } from './businessEvents';
import {
  chatTurnRequest,
  guarded,
  isRetriedReply,
  linkChatRun,
  linkChatTurn,
  loadedChatRun,
  type LoadedTurn,
  openChatTurn,
  recordChatStep,
  rememberChatRequest,
  seenChatTurn,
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
  clickEventId?: string | null;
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
    const key = storageKey();
    // When it cannot be written, no record is better than an outdated one.
    sessionStorage.removeItem(key);
    if (Object.keys(attempts).length)
      sessionStorage.setItem(key, JSON.stringify(attempts));
  });
}
const latestClick = ({ clickEventId, fields }: Attempt) =>
  clickEventId === undefined
    ? fields.click_event_id
    : (clickEventId ?? undefined);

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
    // Sending again without a known click must not fall back to the first one.
    existing.clickEventId = posthogEventId ?? null;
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

/** Whether a loaded turn is the one this attempt is waiting for. */
function awaits(id: string, attempt: Attempt, turn: LoadedTurn) {
  // The same message can be answered again, so a reply seen so far decides.
  if (attempt.assistantMessage)
    return turn.messages.includes(attempt.assistantMessage);
  // The request that sent the message names its run; another run is not its own.
  if (turn.clientRequestId === id && turn.startedBy && turn.startedBy !== id)
    return false;
  return turn.turnId
    ? turn.turnId === attempt.userMessage || turn.clientRequestId === id
    : false;
}

/** The given unfinished turn, or the only one of a conversation. */
export function pendingChat(
  conversation: string,
  knownRequestId?: string,
  turn?: LoadedTurn
) {
  const matches = Object.entries(pending()).filter(
    ([, attempt]) => attempt.conversation === conversation
  );
  const known =
    matches.find(([id]) => id === knownRequestId) ??
    // Only the stored attempts survive a reload.
    (turn && matches.find(([id, attempt]) => awaits(id, attempt, turn)));
  if (known) matches.splice(0, matches.length, known);
  // Answering an approval is not a new conversation turn, only an attempt.
  const open = !known && openChatTurn(knownRequestId);
  if (open) return open;
  if (matches.length !== 1) return undefined;
  const [requestId, attempt] = matches[0];
  return {
    requestId,
    clickEventId: latestClick(attempt),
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
  const isPaused = Boolean(leaf.attrs?.tool_call?.interrupts?.length);
  // Text before a tool call is complete on its own, but the turn goes on
  // unless the tool waits for an approval.
  if (outcome === 'success' && !isAnswer && !isPaused) return;
  const hasAnswer = isAnswer && Boolean(leaf.message.content?.trim());
  const errorCode = outcome === 'failed' ? leaf.attrs?.error_code : undefined;
  const run = loadedChatRun(leaf, page.mapping);
  linkChatRun(run);
  const turn = run[run.length - 1];
  const settled = {
    turnId: turn.turnId,
    messageId: leaf.id,
    outcome,
    errorCode,
    hasAnswer,
    loaded: turn,
  } as const;
  const waiting = Object.entries(attempts).filter(
    ([, attempt]) => attempt.conversation === conversation
  );
  const context = (id: string, attempt: Attempt) => ({
    requestId: id,
    chatId: conversation,
    clickEventId: latestClick(attempt),
  });
  const answered = outcome === 'success' && hasAnswer;
  const isOld = (id: string) =>
    (outcome !== 'success' || isPaused) && isRetriedReply(turn, id);
  const told =
    settledChatRequest(run, answered) ??
    (answered || chatTurnRequest(turn) !== turn.clientRequestId
      ? undefined
      : turn.clientRequestId);
  const requestId = told && !isOld(told) ? told : undefined;
  for (const [id, attempt] of waiting) {
    // A resumed stream can be the only one that showed whose reply this is.
    if (id !== requestId && (isOld(id) || !awaits(id, attempt, turn))) continue;
    bindChatMessage(id, leaf.id, 'assistant');
    finishChat(id, outcome, errorCode);
    settleChatTurn(context(id, attempt), settled);
  }
  // An answered approval has no turn of its own above, and a request that was
  // reported as failed can still have been answered.
  if (requestId && !attempts[requestId] && seenChatTurn(requestId))
    settleChatTurn({ requestId, chatId: conversation }, settled);
  // The run also ends the messages it answered before the newest one.
  for (const earlier of run.slice(0, -1)) {
    const earlierId = settledChatRequest([earlier], true);
    for (const [id, attempt] of waiting) {
      if (id !== earlierId && !awaits(id, attempt, earlier)) continue;
      const messageId = earlier.messages[0];
      bindChatMessage(id, messageId, 'assistant');
      finishChat(id, outcome, errorCode);
      recordChatStep('turn_ended', context(id, attempt), {
        turn_id: earlier.turnId,
        message_id: messageId,
        outcome,
        error_code: errorCode,
      });
    }
  }
}
