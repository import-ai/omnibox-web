import { createContext, useContext, useSyncExternalStore } from 'react';

import type {
  AnswerFeedback,
  FeedbackState,
  MessageDetail,
} from '../core/types/conversation';

export type FeedbackChoice = Exclude<FeedbackState, 'none'>;

interface FeedbackOperation {
  operationId: string;
  posthogEventId?: string;
  exposureId?: string;
}

type Prepare = (
  id: string,
  choice: FeedbackChoice,
  previous: FeedbackState,
  target: FeedbackState,
  exposureId?: string
) => FeedbackOperation;

interface Entry {
  confirmed: AnswerFeedback;
  queue: { target: FeedbackState; operation?: FeedbackOperation }[];
  verification?: AbortController;
}

export type SaveFeedback = (
  messageId: string,
  target: FeedbackState,
  superseded: AbortSignal,
  operation?: FeedbackOperation
) => Promise<AnswerFeedback>;

export function createAnswerFeedbackStore(
  save: SaveFeedback,
  onFailure: (id: string, accessLost: boolean) => void,
  onSaved: (id: string) => void,
  prepare: Prepare
) {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  const denied = new Set<string>();
  const stale = new Set<string>();
  // A pending write can outlive the screen or branch where the tap occurred.
  const pendingNotices = new Set<string>();
  const dismissNotices = () => pendingNotices.clear();
  let accessLost = false;
  let visible: Set<string> | undefined;
  const notify = () => listeners.forEach(listener => listener());

  function update(id: string, feedback: AnswerFeedback) {
    if (accessLost || denied.has(id)) return false;
    const entry = entries.get(id);
    if (!entry) {
      entries.set(id, { confirmed: feedback, queue: [] });
    } else if (feedback.revision > entry.confirmed.revision) {
      entry.confirmed = feedback;
    } else {
      return false;
    }
    return true;
  }

  // A hidden panel keeps its messages mounted. Keep revisions and pending
  // writes, but don't let a cached message enable a vote on reopen.
  function invalidate() {
    for (const id of entries.keys()) stale.add(id);
  }

  function receive(
    id: string,
    feedback: AnswerFeedback,
    source: 'refresh' | 'receipt'
  ) {
    // Late write receipts can advance the revision, but cannot validate a reopened panel.
    const refreshed = source === 'refresh' && stale.delete(id);
    if (update(id, feedback) || refreshed) notify();
  }

  // Keep acknowledgements for other branches, but remove the controls as soon
  // as a later frame disqualifies an answer (for example, a failed tool).
  function sync(answers: Pick<MessageDetail, 'id' | 'feedback'>[]) {
    const next = new Set<string>();
    let changed = false;
    for (const { id, feedback } of answers) {
      next.add(id);
      if (feedback && update(id, feedback)) changed = true;
      if (!visible?.has(id)) changed = true;
    }
    if (visible?.size !== next.size) changed = true;
    for (const id of pendingNotices) {
      if (!next.has(id)) pendingNotices.delete(id);
    }
    visible = next;
    if (changed) notify();
  }

  function revokeAccess() {
    if (accessLost) return false;
    accessLost = true;
    for (const entry of entries.values()) entry.verification?.abort();
    dismissNotices();
    entries.clear();
    notify();
    return true;
  }

  // Each answer has one writer. While a request is pending the UI follows
  // the latest tap, but a failure rolls back to the last confirmed revision.
  async function flush(id: string, entry: Entry) {
    while (entry.queue.length && !accessLost) {
      const { target, operation } = entry.queue[0];
      // Serialize writes, but never hold a later tap behind read-only backoff.
      const verification = new AbortController();
      entry.verification = verification;
      if (entry.queue.length > 1) verification.abort();
      let saved = false;
      try {
        const result = await save(id, target, verification.signal, operation);
        update(id, result);
        // A timeout read may have already applied this revision.
        saved =
          result.state === target &&
          entry.confirmed.state === target &&
          entry.confirmed.revision === result.revision;
      } catch (error) {
        if (accessLost) return;
        const status = (error as { response?: { status?: number } })?.response
          ?.status;
        if (status === 403) {
          revokeAccess();
          onFailure(id, true);
          return;
        }
        if (status === 404) {
          denied.add(id);
          entries.delete(id);
          entry.queue.length = 0;
        }
        if (entry.queue.length <= 1 && visible?.has(id)) onFailure(id, false);
      }
      entry.verification = undefined;
      entry.queue.shift();
      if (!entry.queue.length) {
        const shouldAnnounce = pendingNotices.delete(id);
        if (shouldAnnounce && saved) onSaved(id);
      }
      notify();
    }
  }

  function state(id: string) {
    if (stale.has(id) || (visible && !visible.has(id))) return undefined;
    const entry = entries.get(id);
    return entry?.queue.at(-1)?.target ?? entry?.confirmed.state;
  }

  function toggle(id: string, choice: FeedbackChoice, exposureId?: string) {
    const entry = entries.get(id);
    const current = state(id);
    if (!entry || !current) return;
    const target = current === choice ? 'none' : choice;
    if (target === 'none') pendingNotices.delete(id);
    else pendingNotices.add(id);
    // The writer can run long after this press, even on a reopened screen.
    let operation: FeedbackOperation | undefined;
    try {
      operation = prepare(id, choice, current, target, exposureId);
    } catch {
      // A missing click must not block the vote. The writer can still create its own ID.
    }
    entry.queue.push({ target, operation });
    if (entry.queue.length === 1) void flush(id, entry);
    else entry.verification?.abort();
    notify();
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  const confirmed = (id: string) => entries.get(id)?.confirmed;
  return {
    receive,
    invalidate,
    sync,
    state,
    confirmed,
    toggle,
    subscribe,
    revokeAccess,
    dismissNotices,
  };
}

export const AnswerFeedbackContext = createContext<ReturnType<
  typeof createAnswerFeedbackStore
> | null>(null);

const emptySubscribe = () => () => {};

export function useFeedbackButtons(id: string | undefined) {
  const store = useContext(AnswerFeedbackContext);
  const state = useSyncExternalStore(
    id && store ? store.subscribe : emptySubscribe,
    () => (id ? store?.state(id) : undefined)
  );
  if (!store || !id || !state) return undefined;
  return {
    id,
    state,
    toggle: (choice: FeedbackChoice, exposureId?: string) =>
      store.toggle(id, choice, exposureId),
  };
}
