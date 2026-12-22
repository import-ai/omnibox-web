import { safeCode } from './chatErrors';
// Only pass localized, static UI copy. Never spread a diagnostic event into analytics.
export type ErrorDisplay = {
  text: string;
  // Local identity only; never included in displayProps.
  notice?: string;
  surface: 'inline' | 'toast' | 'page_error';
  chatId?: string;
  messageId?: string;
  requestId?: string;
  code?: string;
};
type Attempt = { action_id: string; trace_id?: string };
type Entry = { chat?: string; attempt?: Attempt; shown: Set<string> };
const pending = new Map<string, Entry>();
const displayed = new Map<string, Entry>();
function findEntry(key: string) {
  return displayed.get(key) ?? pending.get(key);
}
let scope: string | null | undefined;
function checkAccount() {
  try {
    const uid = localStorage.getItem('uid');
    if (uid !== scope) {
      pending.clear();
      displayed.clear();
      scope = uid;
    }
  } catch {
    pending.clear();
    displayed.clear();
  }
}
// Keep displayed rows separate from the high-volume request cache.
const activeChats = new Map<string, number>();
export function retainDisplayChat(chatId: string) {
  activeChats.set(chatId, (activeChats.get(chatId) ?? 0) + 1);
  return () => {
    const remaining = (activeChats.get(chatId) ?? 1) - 1;
    if (remaining) activeChats.set(chatId, remaining);
    else activeChats.delete(chatId);
    trim();
  };
}
function trim() {
  if (displayed.size <= 512) return;
  for (const [key, owner] of displayed) {
    if (displayed.size <= 512) break;
    if (!owner.chat || !activeChats.has(owner.chat)) displayed.delete(key);
  }
}
function remember(key: string, entry: Entry) {
  pending.delete(key);
  displayed.delete(key);
  if (entry.shown.size) {
    displayed.set(key, entry);
    trim();
  } else {
    pending.set(key, entry);
    if (pending.size > 512) pending.delete(pending.keys().next().value!);
  }
}
export function startErrorAttempt(id: string, fields: Attempt) {
  checkAccount();
  remember('r:' + id, {
    attempt: { action_id: fields.action_id, trace_id: fields.trace_id },
    shown: new Set(),
  });
}
export function restoreErrorAttempt(id: string, fields: Attempt) {
  checkAccount();
  const entry = findEntry('r:' + id);
  if (!entry) startErrorAttempt(id, fields);
  else if (!entry.attempt)
    entry.attempt = { action_id: fields.action_id, trace_id: fields.trace_id };
}
export function bindErrorMessage(id: string, message?: string) {
  checkAccount();
  const entry = findEntry('r:' + id);
  if (entry && message) remember('m:' + message, entry);
}

export function displayProps(data: ErrorDisplay) {
  return {
    stage: 'display',
    user_visible: true,
    display_message: data.text,
    error_code: data.code && safeCode(data.code) ? data.code : 'unknown',
    error_surface: data.surface,
    chat_id: data.chatId || undefined,
    message_id: data.messageId || undefined,
  };
}
// Decision retries reuse a message, not the original conversation action.
export function restartDecisionDisplay(chatId: string, messageId: string) {
  displayed.delete(JSON.stringify(['decision', chatId, messageId]));
}

function lookup(data: ErrorDisplay) {
  checkAccount();
  if (data.notice === 'decision' && data.messageId) {
    const key = JSON.stringify(['decision', data.chatId, data.messageId]);
    return { key, entry: displayed.get(key) };
  }
  const key = data.requestId
    ? 'r:' + data.requestId
    : data.messageId
      ? 'm:' + data.messageId
      : undefined;
  const entry =
    (key && findEntry(key)) ||
    (data.messageId && findEntry('m:' + data.messageId));

  return { key, entry: entry || undefined };
}

// Freeze attribution when the toast is queued, before a same-ID retry can replace it.
export function snapshotToast(data: ErrorDisplay) {
  const attempt = lookup(data).entry?.attempt;
  const account = scope;
  return () => {
    checkAccount();
    if (!data.text || account !== scope) return;
    return { ...displayProps(data), ...attempt };
  };
}

// Ignore visibility callbacks queued before a same-ID retry.
export function displayAttempt(data: ErrorDisplay) {
  return lookup(data).entry?.attempt?.action_id;
}
export function recordDisplay(
  data: ErrorDisplay,
  send: (props: ReturnType<typeof displayProps> & Partial<Attempt>) => unknown,
  expectedAttempt = displayAttempt(data)
) {
  if (!data.text) return;

  const { key, entry } = lookup(data);
  if (entry?.attempt?.action_id !== expectedAttempt) return;
  const row = data.surface === 'inline' && key;
  const owner: Entry = entry ?? { shown: new Set() };
  const base = [data.chatId, data.notice ?? 'message'];
  const slot = JSON.stringify([...base, data.messageId]);
  const provisional = JSON.stringify([...base, undefined]);
  if (row && data.messageId && owner.shown.delete(provisional)) {
    owner.shown.add(slot);
    remember('m:' + data.messageId, owner);
  }
  if (row && owner.shown.has(slot)) return true;
  // A synchronous refusal is not a delivery. Do not retry accepted SDK events.
  if (send({ ...displayProps(data), ...owner.attempt }) === false) return false;
  if (row) {
    owner.chat = data.chatId;
    owner.shown.add(slot);
    remember(row, owner);
    if (data.messageId && data.notice !== 'decision')
      remember('m:' + data.messageId, owner);
  }
  return true;
}
