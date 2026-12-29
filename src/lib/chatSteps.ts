import type {
  ChatBOSResponse,
  ChatResponse,
} from '@/page/chat/core/types/chatResponse';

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
  /** First seen after a reload, so its text may have been shown before. */
  isOld?: boolean;
}

const LIMIT = 500;
// Shared by every connection of a turn, so a resumed stream keeps its context
// and a replayed frame is not counted twice.
const requests = new Map<string, ChatTurnContext>();
const messages = new Map<string, MessageState>();
const toolNames = new Map<string, string>();
const recorded = new Map<string, true>();
// Attempts that started here and have not ended yet.
const open = new Map<string, true>();

/** Recording must never break the chat itself. */
export function guarded<T>(record: () => T): T | undefined {
  try {
    return record();
  } catch (error) {
    console.error('Unable to record a chat step', error);
    return undefined;
  }
}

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
  for (const map of [requests, messages, toolNames, recorded, open])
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
  // The replies of the previous attempt say nothing about this one.
  for (const [id, state] of messages)
    if (state.requestId === requestId) messages.delete(id);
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

/** Whether an attempt of this request started here and has not ended. */
export const isChatOpen = (requestId: string) => open.has(requestId);

const hasEnded = (requestId: string) => recorded.has(`ended:${requestId}`);

/** Whether this page followed the request, so its steps are known. */
export const seenChatTurn = (requestId: string) =>
  open.has(requestId) || hasEnded(requestId);

/** A message as the conversation history returns it. */
interface LoadedMessage {
  id: string;
  parent_id?: string;
  status?: string;
  message: { role: string; content?: string; tool_calls?: unknown[] };
  attrs?: {
    turn_id?: string;
    turn_run_id?: string;
    client_request_id?: string;
    answer_phase?: 'process' | 'answer';
    context?: { answer_phase?: 'process' | 'answer' };
    tool_call?: { interrupts?: unknown[] };
  };
}
type LoadedMessages = Record<string, LoadedMessage | undefined>;

const phaseOf = (attrs: LoadedMessage['attrs']) =>
  attrs?.answer_phase ?? attrs?.context?.answer_phase;

/**
 * The user message a loaded one answers, and its request if that is certain:
 * a stream of this page showed the reply, or the request sent the user message
 * and names the run. Anything else stays without a request.
 */
export function loadedChatTurn(
  leaf: LoadedMessage,
  mapping: LoadedMessages = {}
) {
  const seen = new Set<string>();
  let streamed: string | undefined;
  let item: LoadedMessage | undefined = leaf;
  while (item && item.message.role !== 'user' && !seen.has(item.id)) {
    seen.add(item.id);
    streamed ??= messages.get(item.id)?.requestId;
    item = mapping[item.parent_id ?? ''];
  }
  const user = item?.message.role === 'user' ? item : undefined;
  const turnId = user?.id ?? messages.get(leaf.id)?.turnId;
  if (streamed) return { turnId, requestId: streamed };
  const sender = user?.attrs?.client_request_id;
  if (!user || !sender) return { turnId };
  const { turn_id: runTurn, turn_run_id: runId } = leaf.attrs ?? {};
  if (user === leaf)
    // A message that was already answered is being answered by another request.
    return { turnId, requestId: hasEnded(sender) ? undefined : sender };
  // The run of an added message is named after the message that began it.
  const isOtherRun = runTurn === user.id && runId && runId !== sender;
  // A retry may still be looking at the reply that it replaces.
  const isReplaced =
    requests.get(sender)?.trigger === 'retry' &&
    (['failed', 'stopped', 'interrupted'].includes(leaf.status ?? '') ||
      Boolean(leaf.attrs?.tool_call?.interrupts?.length));
  return { turnId, requestId: isOtherRun || isReplaced ? undefined : sender };
}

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
  const { turnId, messageId, outcome } = turn;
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
  // The history is also refreshed after a stream that ended normally.
  if (endAttempt(requestId))
    send('turn_ended', context, {
      ...ids,
      outcome,
      error_code: turn.errorCode,
    });
}

interface FollowedTurn {
  requestId?: string;
  turnId?: string;
  messageId?: string;
}

/**
 * Follows the frames of one connection: of a request being sent, or of a run
 * resumed after the messages on screen.
 */
export function observeChatStream(
  initial: ChatTurnContext & {
    /** The existing user message this request answers again. */
    turnId?: string;
  },
  resumed?: { leaf?: LoadedMessage; mapping?: LoadedMessages }
) {
  const { chatId } = initial;
  if (!resumed) rememberChatRequest(initial);
  let current: FollowedTurn = {
    requestId: initial.requestId,
    turnId: initial.turnId,
  };
  // The turns this connection showed; they all end with it.
  const followed = new Map<string | undefined, FollowedTurn>();
  let runName: string | undefined;
  let ended = false;
  let stopping = false;

  const emit = (
    step: ChatStep,
    properties: StepProperties = {},
    { requestId, turnId }: FollowedTurn = current
  ) => send(step, { chatId, requestId }, { turn_id: turnId, ...properties });
  const once = (
    step: ChatStep,
    key: string,
    properties: StepProperties,
    turn?: FollowedTurn
  ) => {
    const id = `${step}:${key}`;
    if (recorded.has(id)) return;
    remember(recorded, id, true);
    emit(step, properties, turn);
  };
  const follow = (turn: FollowedTurn) => {
    current = turn;
    followed.set(turn.requestId, turn);
  };

  const end = (
    outcome: NonNullable<StepProperties['outcome']>,
    errorCode?: string
  ) => {
    if (ended) return;
    ended = true;
    if (!followed.size) followed.set(current.requestId, current);
    for (const turn of followed.values())
      // The history may have ended it, or this stream repeats an ended one.
      if (endAttempt(turn.requestId ?? turn.messageId))
        emit(
          'turn_ended',
          { message_id: turn.messageId, outcome, error_code: errorCode },
          turn
        );
  };

  /** The turn that a message of the stream belongs to. */
  const turnOf = (
    { id, role, attrs }: ChatBOSResponse,
    parentId?: string
  ): FollowedTurn => {
    const own = messages.get(id);
    if (own) return own;
    if (role === 'user')
      return {
        turnId: id,
        // A message added meanwhile was sent by a request of its own.
        requestId:
          attrs?.client_request_id ??
          (resumed || current.turnId ? undefined : initial.requestId),
      };
    const above = messages.get(parentId ?? '');
    if (above && above.role !== 'user') return above;
    const isAnswered = !parentId || parentId === current.turnId;
    const base = isAnswered || (!above && !resumed) ? current : above;
    if (!base) return { turnId: attrs?.turn_id };
    const turn = { ...base, turnId: base.turnId ?? attrs?.turn_id };
    if (!attrs?.turn_run_id || attrs.turn_id !== turn.turnId) return turn;
    // Without a request ID of its own, the server names the run.
    const isUnnamed = initial.turnId && turn.requestId === initial.requestId;
    const name = isUnnamed ? (runName ??= attrs.turn_run_id) : turn.requestId;
    if (attrs.turn_run_id === name) return turn;
    // The message was sent before, and is answered again by someone else.
    followed.delete(turn.requestId);
    return { turnId: turn.turnId };
  };

  const startFinal = (id: string, state: MessageState) =>
    once(
      'final_started',
      id,
      { message_id: id, occurred_at: state.textAt },
      state
    );

  const read = (response: ChatResponse) => {
    if (response.response_type === 'bos') {
      const { id, role } = response;
      const { requestId, turnId } = turnOf(
        response,
        response.parentId ?? current.messageId
      );
      const own = messages.get(id);
      remember(messages, id, {
        ...own,
        role,
        requestId,
        turnId,
        phase: phaseOf(response.attrs) ?? own?.phase,
      });
      follow({ requestId, turnId, messageId: id });
      // After a reload, it was accepted before.
      const isNew = !resumed || requests.has(requestId ?? '');
      if (role === 'user' && isNew)
        once('request_accepted', requestId ?? id, { message_id: id });
      return;
    }
    if (response.response_type === 'delta') {
      const id = response.id ?? current.messageId;
      // Without its opening frame a message was already partly shown, so its
      // first text cannot be told apart from a continuation.
      const state = id ? messages.get(id) : undefined;
      if (!id || !state) return;
      const { message, attrs } = response;
      state.phase = phaseOf(attrs) ?? state.phase;
      for (const call of message?.tool_calls ?? []) {
        state.hasToolCalls = true;
        if (call.id && call.function?.name)
          remember(toolNames, call.id, call.function.name);
      }
      if (state.role === 'assistant' && !state.isOld) {
        if (message?.reasoning_content)
          once(
            'thinking_started',
            `${state.requestId}:${state.turnId ?? id}`,
            { message_id: id },
            state
          );
        if (message?.content?.trim()) state.textAt ??= now();
        if (state.textAt && state.phase === 'answer') startFinal(id, state);
      }
      // The approval is asked for on the reply that calls the tools.
      const interrupts = attrs?.tool_call?.interrupts;
      if (interrupts?.length)
        once(
          'approval_shown',
          id,
          { message_id: id, tool_name: interrupts[0].name },
          state
        );
      if (state.role === 'tool') {
        const call = message?.tool_call_id;
        const tool = {
          message_id: id,
          tool_call_id: call,
          tool_name: call ? toolNames.get(call) : undefined,
        };
        if (attrs?.tool_call?.status === 'running')
          once('tool_started', id, tool, state);
        const outcome = TOOL_OUTCOMES[attrs?.tool_call?.status ?? ''];
        // A rejected tool never runs, and its result is a message of its own.
        if (
          outcome &&
          (attrs?.tool_call?.status === 'rejected' ||
            recorded.has(`tool_started:${id}`))
        )
          once('tool_ended', id, { ...tool, outcome }, state);
      }
      return;
    }
    if (response.response_type === 'eos') {
      const id = response.id ?? current.messageId;
      const state = id ? messages.get(id) : undefined;
      if (!id || !state) return;
      if (
        state.role === 'assistant' &&
        state.textAt &&
        state.phase !== 'process' &&
        !state.hasToolCalls
      ) {
        startFinal(id, state);
        once('final_ended', id, { message_id: id }, state);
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

  /** The history loaded the start of the message the stream goes on after. */
  const load = (leaf: LoadedMessage, mapping?: LoadedMessages) => {
    const { turnId, requestId } = loadedChatTurn(leaf, mapping);
    const { role, content, tool_calls } = leaf.message;
    const state: MessageState = {
      // Its text was first shown now only if this page sent the turn.
      isOld: !requestId || !requests.has(requestId),
      ...messages.get(leaf.id),
      role,
      requestId,
      turnId,
    };
    state.phase = phaseOf(leaf.attrs) ?? state.phase;
    state.hasToolCalls ||= Boolean(tool_calls?.length);
    remember(messages, leaf.id, state);
    follow({ requestId, turnId, messageId: leaf.id });
    if (role !== 'assistant' || state.isOld) return;
    if (content?.trim()) state.textAt ??= now();
    if (state.textAt && state.phase === 'answer') startFinal(leaf.id, state);
  };
  if (resumed?.leaf) {
    const { leaf, mapping } = resumed;
    guarded(() => load(leaf, mapping));
  }

  return {
    /** The request this stream turned out to belong to. */
    requestId: () => current.requestId,
    clickEventId: () => requests.get(current.requestId ?? '')?.clickEventId,
    frame: (response: ChatResponse) => guarded(() => read(response)),
    /** The user stops the turn, which also closes its connection. */
    cancel: async (stop: () => Promise<void>) => {
      stopping = true;
      try {
        await stop();
      } catch (error) {
        stopping = false;
        throw error;
      }
      guarded(() => end('cancelled'));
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
