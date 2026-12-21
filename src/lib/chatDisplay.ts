import { safeCode } from './chatErrors';
// Only pass localized, static UI copy. Never spread a diagnostic event into analytics.
export type ErrorDisplay = {
  text: string;
  surface: 'inline' | 'toast' | 'page_error';
  chatId?: string;
  messageId?: string;
  requestId?: string;
  code?: string;
};
type Attempt = { action_id: string; trace_id?: string };
type Entry = { attempt?: Attempt; shown: Set<string> };
const entries = new Map<string, Entry>();
let scope: string | null | undefined;
function checkAccount() {
  try {
    const uid = localStorage.getItem('uid');
    if (uid !== scope) {
      entries.clear();
      scope = uid;
    }
  } catch {
    entries.clear();
  }
}
function remember(key: string, entry: Entry) {
  entries.set(key, entry);
  if (entries.size > 512) entries.delete(entries.keys().next().value!);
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
  const entry = entries.get('r:' + id);
  if (!entry) startErrorAttempt(id, fields);
  else if (!entry.attempt)
    entry.attempt = { action_id: fields.action_id, trace_id: fields.trace_id };
}
export function bindErrorMessage(id: string, message?: string) {
  checkAccount();
  const entry = entries.get('r:' + id);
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
function lookup(data: ErrorDisplay) {
  checkAccount();
  const key = data.requestId
    ? 'r:' + data.requestId
    : data.messageId
      ? 'm:' + data.messageId
      : undefined;
  const entry =
    (key && entries.get(key)) ||
    (data.messageId && entries.get('m:' + data.messageId));

  return { key, entry: entry || undefined };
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
  const slot = JSON.stringify([data.surface, data.messageId || '']);
  // A toast/page instance owns its own once guard. Recycled rows also need attempt-level dedupe.
  const row = data.surface === 'inline' && key;
  if (row) {
    const owner = entry || { shown: new Set<string>() };
    if (owner.shown.has(slot)) return;
    owner.shown.add(slot);
    if (!entry) remember(row, owner);
    if (data.messageId) remember('m:' + data.messageId, owner);
  }
  send({ ...displayProps(data), ...(entry ? entry.attempt : undefined) });
}
