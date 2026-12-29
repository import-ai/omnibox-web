import type { ChatResponse } from '@/page/chat/core/types/chatResponse';

import { type AtomicProperties, captureAtomic } from './atomicEvents';

/**
 * Records when a chat turn reaches each step. Events carry the moment a step
 * happened and the IDs to join on; durations are derived later. Message text,
 * tool arguments and tool results are never read into an event.
 */
type StepProperties = AtomicProperties<'chat_step'>;
export type ChatStep = NonNullable<StepProperties['step']>;
export type ChatTrigger = NonNullable<StepProperties['trigger']>;
type BlockedProperties = AtomicProperties<'chat_send_blocked'>;

export interface ChatTurnContext {
  chatId?: string;
  requestId?: string;
  clickEventId?: string;
  trigger?: ChatTrigger;
  /** Whether a retry started without the user asking for it. */
  isAuto?: boolean;
  edition?: string;
  level?: string;
}

interface MessageState {
  role: string;
  requestId?: string;
  turnId?: string;
  phase?: 'process' | 'answer';
  hasToolCalls?: boolean;
  textAt?: string;
}

const LIMIT = 500;
// Shared by every connection of a turn, so a resumed stream keeps its context
// and a replayed frame is not counted twice.
const requests = new Map<string, ChatTurnContext>();
const turnRequests = new Map<string, string>();
const messages = new Map<string, MessageState>();
const toolNames = new Map<string, string>();
const recorded = new Map<string, true>();
// Attempts that started here and have not ended yet.
const open = new Map<string, true>();
// Messages added while a run was answering, by the message that began the run.
const added = new Map<string, string[]>();
const lastMessages = new Map<string, string>();

function remember<V>(map: Map<string, V>, key: string, value: V) {
  map.set(key, value);
  if (map.size > LIMIT) map.delete(map.keys().next().value as string);
}

// A tool moved to the background closes its message while still running, so only
// a final status ends it.
const TOOL_OUTCOMES: Record<string, NonNullable<StepProperties['outcome']>> = {
  success: 'success',
  failed: 'failed',
  rejected: 'cancelled',
  stopped: 'cancelled',
};

const now = () => new Date().toISOString();

export function resetChatSteps() {
  for (const map of [
    requests,
    turnRequests,
    messages,
    toolNames,
    recorded,
    open,
    added,
    lastMessages,
  ])
    map.clear();
}

export function rememberChatRequest(context: ChatTurnContext) {
  if (!context.requestId) return;
  const defined = Object.fromEntries(
    Object.entries(context).filter(([, value]) => value !== undefined)
  );
  remember(requests, context.requestId, {
    ...requests.get(context.requestId),
    ...defined,
  });
}

/**
 * Sending again keeps the request ID, but belongs to the action that started
 * it. An unknown action must not fall back to the previous one.
 */
function startAttempt({ requestId, clickEventId }: ChatTurnContext) {
  const known = requestId && requests.get(requestId);
  if (known) remember(requests, requestId, { ...known, clickEventId });
  if (!requestId) return;
  recorded.delete(`ended:${requestId}`);
  remember(open, requestId, true);
}

/** An attempt ends once, whether its stream, the history or a caller tells. */
function endAttempt(requestId?: string) {
  if (!requestId) return true;
  open.delete(requestId);
  const id = `ended:${requestId}`;
  if (recorded.has(id)) return false;
  remember(recorded, id, true);
  return true;
}

/** The attempt of this request, while it has not ended. */
export function openChatTurn(requestId?: string) {
  if (!requestId || !open.has(requestId)) return undefined;
  return { requestId, clickEventId: requests.get(requestId)?.clickEventId };
}

/**
 * Links the server's user message to the request being answered. Regenerating
 * answers the same message again, so the newest request takes it over.
 */
export function linkChatTurn(turnId?: string, requestId?: string) {
  if (!turnId || !requestId) return;
  const known = turnRequests.get(turnId);
  if (known && known !== requestId) added.delete(turnId);
  remember(turnRequests, turnId, requestId);
}

function addToRun(runId: string | undefined, turnId: string) {
  if (!runId || runId === turnId) return;
  const turns = added.get(runId) ?? [];
  if (!turns.includes(turnId)) remember(added, runId, [...turns, turnId]);
}

/** A run keeps the turn ID it began with, but answers the newest message. */
const answeredTurn = (runId?: string) =>
  (runId && added.get(runId)?.at(-1)) || runId;

/** A message as the conversation history returns it. */
interface LoadedMessage {
  id: string;
  parent_id?: string;
  message: { role: string };
  attrs?: { turn_id?: string; client_request_id?: string };
}

/** One user message of a run, and the replies loaded under it, newest first. */
export interface LoadedTurn {
  turnId?: string;
  clientRequestId?: string;
  messages: string[];
}

/**
 * The user messages answered by the run of a loaded message, oldest first. The
 * run keeps the turn ID it began with, so only the branch above the message
 * tells which one it answers.
 */
export function loadedChatRun(
  leaf: LoadedMessage,
  mapping: Record<string, LoadedMessage | undefined> = {}
): LoadedTurn[] {
  const runId = leaf.attrs?.turn_id;
  const turns: LoadedTurn[] = [];
  const seen = new Set<string>();
  let messages: string[] = [];
  let id: string | undefined = leaf.id;
  while (id && !seen.has(id)) {
    seen.add(id);
    const loaded: LoadedMessage | undefined =
      id === leaf.id ? leaf : mapping[id];
    if (loaded ? loaded.message.role === 'user' : turnRequests.has(id)) {
      const inRun =
        !runId ||
        id === runId ||
        loaded?.attrs?.turn_id === runId ||
        turnRequests.has(id);
      if (!inRun) break;
      turns.unshift({
        turnId: id,
        clientRequestId: loaded?.attrs?.client_request_id,
        messages,
      });
      messages = [];
      if (!runId || id === runId) break;
    } else if (!loaded || loaded.message.role === 'assistant') {
      messages.push(id);
    }
    id = loaded?.parent_id;
  }
  if (turns.length && (!runId || turns[0].turnId === runId)) return turns;
  // The page may not reach the message that began the run.
  const turnId = turns.length ? runId : answeredTurn(runId);
  return [{ turnId, messages }, ...turns];
}

/** Restores what the opening frames would have told about a loaded run. */
export function linkChatRun(run: LoadedTurn[]) {
  for (const { turnId, clientRequestId } of run)
    if (turnId && !turnRequests.has(turnId))
      linkChatTurn(turnId, clientRequestId);
  const [first, ...later] = run;
  if (first?.turnId && later.length) {
    const ids = later.flatMap(({ turnId }) => turnId ?? []);
    const known = added.get(first.turnId) ?? [];
    remember(added, first.turnId, [
      ...ids,
      ...known.filter(id => !ids.includes(id)),
    ]);
  }
  for (const { turnId, messages: ids } of run) {
    const requestId = turnId && turnRequests.get(turnId);
    for (const id of ids) {
      const state = messages.get(id);
      if (state && requestId && state.turnId !== turnId)
        remember(messages, id, { ...state, turnId, requestId });
    }
  }
}

/** The request that a loaded turn belongs to. */
export function chatTurnRequest({
  turnId,
  clientRequestId,
  messages: ids,
}: LoadedTurn) {
  for (const id of ids) {
    const own = messages.get(id)?.requestId;
    if (own) return own;
  }
  return (turnId && turnRequests.get(turnId)) || clientRequestId;
}

/**
 * The request a loaded answer can end. Only a complete answer is known to be
 * new when no stream opened any reply of its turn, and even that may be the
 * previous one while the same message is being answered again.
 */
export function settledChatRequest(turn: LoadedTurn, answered: boolean) {
  const requestId = chatTurnRequest(turn);
  if (turn.messages.some(id => messages.get(id)?.requestId)) return requestId;
  return answered &&
    requestId &&
    requests.get(requestId)?.trigger !== 'regenerate'
    ? requestId
    : undefined;
}

/** Whether this page followed the request, so its steps are known. */
export const seenChatTurn = (requestId: string) =>
  open.has(requestId) || recorded.has(`ended:${requestId}`);

function send(
  step: ChatStep,
  context: ChatTurnContext,
  properties: StepProperties = {}
) {
  const known = context.requestId ? requests.get(context.requestId) : undefined;
  const merged = { ...context, ...known };
  captureAtomic(
    'chat_step',
    {
      step,
      occurred_at: now(),
      chat_id: merged.chatId || undefined,
      request_id: merged.requestId,
      trigger: merged.trigger,
      is_auto: merged.trigger === 'retry' ? merged.isAuto : undefined,
      edition: merged.edition,
      level: merged.level,
      ...properties,
    },
    { parentEventId: merged.clickEventId ?? null }
  );
}

/** Records a step reported by the caller instead of the stream. */
export function recordChatStep(
  step: ChatStep,
  context: ChatTurnContext,
  properties?: StepProperties
) {
  rememberChatRequest(context);
  if (step === 'loading') startAttempt(context);
  if (step === 'request_accepted' && context.requestId) {
    // The stream repeats the accepted message later.
    const id = `${step}:${context.requestId}`;
    if (recorded.has(id)) return;
    remember(recorded, id, true);
  }
  if (step === 'turn_ended' && !endAttempt(context.requestId)) return;
  send(step, context, properties);
}

export function recordChatBlocked(
  action: NonNullable<BlockedProperties['action']>,
  reason: NonNullable<BlockedProperties['reason']>,
  properties: Pick<BlockedProperties, 'chat_id' | 'message_id'> = {}
) {
  captureAtomic('chat_send_blocked', {
    action,
    reason,
    occurred_at: now(),
    chat_id: properties.chat_id || undefined,
    message_id: properties.message_id || undefined,
  });
}

/**
 * A turn can finish while its stream is down, so its answer arrives whole from
 * the history. The steps the stream did not deliver happen at that moment.
 */
export function settleChatTurn(
  context: ChatTurnContext & { requestId: string },
  turn: {
    turnId?: string;
    messageId: string;
    outcome: NonNullable<StepProperties['outcome']>;
    errorCode?: string;
    hasAnswer: boolean;
  }
) {
  const { requestId } = context;
  const { messageId, outcome } = turn;
  const turnId = messages.get(messageId)?.turnId ?? turn.turnId;
  const ids = { turn_id: turnId, message_id: messageId };
  // A turn first seen after a reload may have shown its answer long ago.
  if (outcome === 'success' && turn.hasAnswer && requests.has(requestId)) {
    for (const step of ['final_started', 'final_ended'] as const) {
      const id = `${step}:${messageId}`;
      if (recorded.has(id)) continue;
      remember(recorded, id, true);
      const textAt =
        step === 'final_started' && messages.get(messageId)?.textAt;
      send(step, context, { ...ids, ...(textAt && { occurred_at: textAt }) });
    }
  }
  const result = { outcome, error_code: turn.errorCode };
  endRun(turnId, result);
  // The history is also refreshed after a stream that ended normally.
  if (endAttempt(requestId)) send('turn_ended', context, { ...ids, ...result });
}

/** Ends the messages a run answered before its newest one. */
function endRun(newestTurnId: string | undefined, result: StepProperties) {
  const run = [...added].find(([, turns]) => turns.at(-1) === newestTurnId);
  if (!run || !newestTurnId) return;
  for (const turnId of [run[0], ...run[1]]) {
    const requestId = turnRequests.get(turnId);
    if (turnId === newestTurnId || !requestId || !open.has(requestId)) continue;
    endAttempt(requestId);
    send(
      'turn_ended',
      { requestId },
      { turn_id: turnId, message_id: lastMessages.get(requestId), ...result }
    );
  }
}

/** Follows the frames of one connection. */
export function observeChatStream(initial: ChatTurnContext) {
  const followed = Boolean(
    initial.requestId && requests.has(initial.requestId)
  );
  rememberChatRequest(initial);
  let requestId = initial.requestId;
  let turnId: string | undefined;
  let messageId: string | undefined;
  let ended = false;
  let stopping = false;

  const emit = (step: ChatStep, properties: StepProperties = {}) =>
    send(step, { ...initial, requestId }, { turn_id: turnId, ...properties });
  const once = (step: ChatStep, key: string, properties: StepProperties) => {
    const id = `${step}:${key}`;
    if (recorded.has(id)) return;
    remember(recorded, id, true);
    emit(step, properties);
  };
  const follow = (nextTurn?: string) => {
    if (!nextTurn) return;
    turnId = nextTurn;
    requestId = turnRequests.get(nextTurn) ?? requestId;
  };

  const end = (
    outcome: NonNullable<StepProperties['outcome']>,
    errorCode?: string
  ) => {
    if (ended) return;
    ended = true;
    const result = { outcome, error_code: errorCode };
    messageId ??= requestId && lastMessages.get(requestId);
    turnId ??= messageId && messages.get(messageId)?.turnId;
    endRun(turnId, result);
    // The history may have ended it, or this stream repeats an ended one.
    if (endAttempt(requestId))
      emit('turn_ended', { message_id: messageId, ...result });
  };

  const frame = (response: ChatResponse) => {
    if (response.response_type === 'bos') {
      messageId = response.id;
      if (response.role === 'user') {
        requestId =
          turnRequests.get(response.id) ??
          response.attrs?.client_request_id ??
          requestId;
        linkChatTurn(response.id, requestId);
        turnId = response.id;
        once('request_accepted', requestId ?? response.id, {
          message_id: response.id,
        });
        // Sent while the run was answering: what follows answers this message.
        addToRun(response.attrs?.turn_id, response.id);
      } else {
        // The opening frame of an added message can be missed while disconnected.
        if (response.parentId && turnRequests.has(response.parentId))
          addToRun(response.attrs?.turn_id, response.parentId);
        follow(
          messages.get(response.id)?.turnId ??
            answeredTurn(response.attrs?.turn_id)
        );
        if (response.role === 'assistant' && requestId)
          remember(lastMessages, requestId, response.id);
      }
      remember(messages, response.id, {
        role: response.role,
        requestId,
        turnId,
        phase:
          response.attrs?.answer_phase ?? response.attrs?.context?.answer_phase,
      });
      return;
    }
    if (response.response_type === 'delta') {
      const id = response.id ?? messageId;
      messageId ??= id;
      // Without its opening frame a message was already partly shown, so its
      // first text cannot be told apart from a continuation.
      const state = id ? messages.get(id) : undefined;
      if (!id || !state) return;
      follow(state.turnId);
      const { message, attrs } = response;
      state.phase =
        attrs?.answer_phase ?? attrs?.context?.answer_phase ?? state.phase;
      for (const call of message?.tool_calls ?? []) {
        state.hasToolCalls = true;
        if (call.id && call.function?.name)
          remember(toolNames, call.id, call.function.name);
      }
      if (state.role === 'assistant') {
        if (message?.reasoning_content)
          once('thinking_started', `${requestId}:${turnId ?? id}`, {
            message_id: id,
          });
        if (message?.content?.trim()) state.textAt ??= now();
        if (state.textAt && state.phase === 'answer')
          once('final_started', id, {
            message_id: id,
            occurred_at: state.textAt,
          });
      }
      if (state.role === 'tool') {
        const call = message?.tool_call_id;
        const tool = {
          message_id: id,
          tool_call_id: call,
          tool_name: call ? toolNames.get(call) : undefined,
        };
        if (attrs?.tool_call?.interrupts?.length)
          once('approval_shown', id, tool);
        else if (attrs?.tool_call?.status === 'running')
          once('tool_started', id, tool);
        const outcome = TOOL_OUTCOMES[attrs?.tool_call?.status ?? ''];
        // A rejected tool never runs, and its result is a message of its own.
        if (
          outcome &&
          (attrs?.tool_call?.status === 'rejected' ||
            recorded.has(`tool_started:${id}`))
        )
          once('tool_ended', id, { ...tool, outcome });
      }
      return;
    }
    if (response.response_type === 'eos') {
      const id = response.id ?? messageId;
      messageId ??= id;
      const state = id ? messages.get(id) : undefined;
      if (!id || !state) return;
      follow(state.turnId);
      if (
        state.role === 'assistant' &&
        state.textAt &&
        state.phase !== 'process' &&
        !state.hasToolCalls
      ) {
        once('final_started', id, {
          message_id: id,
          occurred_at: state.textAt,
        });
        once('final_ended', id, { message_id: id });
      }
      return;
    }
    if (
      response.response_type === 'done' ||
      response.response_type === 'stopped' ||
      response.response_type === 'error'
    ) {
      end(
        response.response_type === 'done'
          ? 'success'
          : response.response_type === 'stopped'
            ? 'cancelled'
            : 'failed',
        response.response_type === 'error' ? response.code : undefined
      );
    }
  };

  return {
    /** The request this stream turned out to belong to. */
    requestId: () => requestId,
    /**
     * The history already loaded the start of this answer, and the stream goes
     * on after it. Its text was first shown now only if this page sent the turn.
     */
    loaded: (message: {
      id: string;
      turnId?: string;
      phase?: MessageState['phase'];
      hasToolCalls: boolean;
      hasText: boolean;
    }) => {
      const { id, hasText } = message;
      messageId = id;
      turnId = messages.get(id)?.turnId ?? message.turnId;
      if (!followed) return;
      follow(turnId);
      if (requestId) remember(lastMessages, requestId, id);
      const state: MessageState = {
        role: 'assistant',
        requestId,
        ...messages.get(id),
        turnId,
      };
      state.phase = message.phase ?? state.phase;
      state.hasToolCalls ||= message.hasToolCalls;
      if (hasText) state.textAt ??= now();
      remember(messages, id, state);
      if (state.textAt && state.phase === 'answer')
        once('final_started', id, {
          message_id: id,
          occurred_at: state.textAt,
        });
    },
    frame: (response: ChatResponse) => {
      try {
        frame(response);
      } catch (error) {
        console.error('Unable to record a chat step', error);
      }
    },
    /** The user stops the turn, which also closes its connection. */
    cancel: async (stop: () => Promise<void>) => {
      stopping = true;
      try {
        await stop();
      } catch (error) {
        stopping = false;
        throw error;
      }
      end('cancelled');
    },
    /** The request goes out and its stream starts to connect. */
    requested: (approval = false) => {
      startAttempt(initial);
      if (approval) emit('approval_submitted');
      emit('loading');
      emit('request_sent');
      emit('stream_connecting');
    },
    connecting: () => emit('stream_connecting'),
    opened: () => emit('stream_opened'),
    /** The request was refused, so there is no stream to come back to. */
    failed: (errorCode?: string) => end('failed', errorCode),
    /** The connection closed; without a final frame it was cut off. */
    closed: (detached: boolean) => {
      if (!ended && !stopping && !detached) emit('stream_interrupted');
    },
  };
}
