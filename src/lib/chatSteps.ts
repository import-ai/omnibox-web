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
  /** Sent without its request ID, so the server names the run it starts. */
  isServerNamed?: boolean;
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
  /** Known from the history only, so its text may have been shown before. */
  fromHistory?: boolean;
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
// The newest reply of a request.
const lastMessages = new Map<string, string>();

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
  lastMessages.delete(requestId);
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

const hasEnded = (requestId: string) => recorded.has(`ended:${requestId}`);

/** A run is named after the request that started it, if the server was told its ID. */
const isOtherRun = (requestId: string, startedBy?: string) =>
  Boolean(startedBy) &&
  startedBy !== requestId &&
  !requests.get(requestId)?.isServerNamed;

/**
 * The request a message in a live stream belongs to, if that is certain: its
 * own, the one of the message above it, or the one its user message waits for.
 * The same user message can be answered again from elsewhere, so a request that
 * ended or already has a reply does not get an unrelated one.
 */
function streamedRequest(
  id: string,
  parentId = '',
  turnId = '',
  startedBy?: string
) {
  const above = parentId === turnId ? undefined : messages.get(parentId);
  const own = messages.get(id)?.requestId ?? above?.requestId;
  if (own) return own;
  const requestId = turnRequests.get(turnId);
  if (!requestId || hasEnded(requestId)) return undefined;
  if (isOtherRun(requestId, startedBy)) return undefined;
  const unrelated = parentId === turnId || messages.has(parentId);
  return unrelated && lastMessages.has(requestId) ? undefined : requestId;
}

/** A message as the conversation history returns it. */
interface LoadedMessage {
  id: string;
  parent_id?: string;
  message: {
    role: string;
    tool_calls?: { id?: string; function?: { name?: string } }[];
  };
  /** What the history keeps of the tool calls of a finished message. */
  tool_call_summaries?: { id?: string; name?: string }[];
  attrs?: {
    turn_id?: string;
    turn_run_id?: string;
    client_request_id?: string;
  };
}

/** One user message of a run, and the replies loaded under it, newest first. */
export interface LoadedTurn {
  turnId?: string;
  clientRequestId?: string;
  /** The run ID, on the message that began it: the request ID if it had one. */
  startedBy?: string;
  /** Whether the branch was followed up to the user message. */
  complete?: boolean;
  messages: string[];
  tools?: string[];
  /** The names of the tools called, by call ID. */
  calls?: [string, string][];
}

const toolCalls = (loaded?: LoadedMessage) =>
  [
    ...(loaded?.tool_call_summaries ?? []),
    ...(loaded?.message.tool_calls ?? []).map(({ id, function: called }) => ({
      id,
      name: called?.name,
    })),
  ].flatMap(({ id, name }): [string, string][] =>
    id && name ? [[id, name]] : []
  );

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
  const startedBy = leaf.attrs?.turn_run_id;
  const turns: LoadedTurn[] = [];
  const seen = new Set<string>();
  let messages: string[] = [];
  let tools: string[] = [];
  let calls: [string, string][] = [];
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
        startedBy: id === runId ? startedBy : undefined,
        complete: true,
        messages,
        tools,
        calls,
      });
      messages = [];
      tools = [];
      calls = [];
      if (!runId || id === runId) break;
    } else if (!loaded || loaded.message.role === 'assistant') {
      messages.push(id);
      calls.push(...toolCalls(loaded));
    } else tools.push(id);
    id = loaded?.parent_id;
  }
  if (turns.length && (!runId || turns[0].turnId === runId)) return turns;
  // The page may not reach the message that began the run.
  const turnId = turns.length ? runId : answeredTurn(runId);
  return [
    {
      turnId,
      startedBy: turnId === runId ? startedBy : undefined,
      messages,
      tools,
      calls,
    },
    ...turns,
  ];
}

const repliesOf = (turn: LoadedTurn) => [
  ...turn.messages,
  ...(turn.tools ?? []),
];

/** The request already known to have made one of these replies. */
function knownRequest(turn: LoadedTurn) {
  for (const id of repliesOf(turn)) {
    const state = messages.get(id);
    // Only a whole branch can correct the message a reply was recorded under.
    const isSame = !turn.complete || state?.turnId === turn.turnId;
    if (state?.requestId && isSame) return state.requestId;
  }
  return undefined;
}

/** The request that a loaded turn belongs to, if that is certain. */
export function chatTurnRequest(turn: LoadedTurn) {
  const { startedBy } = turn;
  const known = knownRequest(turn);
  if (known) return known;
  if (startedBy && requests.has(startedBy)) return startedBy;
  const requestId =
    (turn.turnId && turnRequests.get(turn.turnId)) || turn.clientRequestId;
  if (!requestId || hasEnded(requestId)) return undefined;
  // The reply may be the one being replaced, or have been made elsewhere.
  if (requests.get(requestId)?.isServerNamed) return undefined;
  if (isOtherRun(requestId, startedBy)) return undefined;
  return turn.messages.length && lastMessages.has(requestId)
    ? undefined
    : requestId;
}

/**
 * Whether a retry may still be looking at the reply that failed: this attempt
 * has not made any of the loaded ones.
 */
export const isRetriedReply = (turn: LoadedTurn, requestId: string) =>
  requests.get(requestId)?.trigger === 'retry' &&
  !turn.messages.includes(lastMessages.get(requestId) ?? '');

/** Remembers whose replies the history loaded, for a stream that goes on. */
function rememberReplies(turn: LoadedTurn, owner?: string, isNew = false) {
  const { turnId } = turn;
  const isOld = !isNew && owner && isRetriedReply(turn, owner);
  const requestId = isOld ? undefined : owner;
  if (requestId && turn.messages.length)
    remember(lastMessages, requestId, turn.messages[0]);
  for (const id of repliesOf(turn)) {
    const state = messages.get(id);
    // Without the opening frame of an added message, its replies went to the
    // message before it.
    const moved =
      state?.requestId && state.turnId !== turnId ? state.requestId : undefined;
    if (moved && !turn.complete) continue;
    if (moved && lastMessages.get(moved) === id) lastMessages.delete(moved);
    remember(messages, id, {
      role: turn.tools?.includes(id) ? 'tool' : 'assistant',
      fromHistory: true,
      ...state,
      turnId,
      requestId: requestId ?? (moved ? undefined : state?.requestId),
    });
  }
}

/** Restores what the opening frames would have told about a loaded run. */
export function linkChatRun(run: LoadedTurn[]) {
  for (const { turnId, clientRequestId, calls } of run) {
    for (const [id, name] of calls ?? []) remember(toolNames, id, name);
    if (turnId && !turnRequests.has(turnId))
      linkChatTurn(turnId, clientRequestId);
  }
  const [first, ...later] = run;
  // An earlier run of a message says nothing about the one answering it now.
  if (
    first?.turnId &&
    (!turnRequests.has(first.turnId) ||
      chatTurnRequest(first) === turnRequests.get(first.turnId))
  )
    for (const { turnId } of later) if (turnId) addToRun(first.turnId, turnId);
  for (const turn of run) rememberReplies(turn, chatTurnRequest(turn));
}

/**
 * The request a loaded answer can end. Unless a reply of its turn is known,
 * only a complete answer or a caller that waits for it tells that it is new.
 */
export function settledChatRequest(
  run: LoadedTurn[],
  answered: boolean,
  knownRequestId?: string
) {
  const turn = run[run.length - 1];
  const isLinked =
    turn.clientRequestId || (turn.turnId && turnRequests.has(turn.turnId));
  const isElsewhere =
    isLinked || run.some(item => chatTurnRequest(item) === knownRequestId);
  const requestId =
    chatTurnRequest(turn) ?? (isElsewhere ? undefined : knownRequestId);
  if (!requestId || answered) return requestId;
  if (isRetriedReply(turn, requestId)) return undefined;
  return knownRequestId || knownRequest(turn) ? requestId : undefined;
}

/** The request a resumed stream answers, which may be a later one of its run. */
export function resumedChatRequest(run?: LoadedTurn[], requestId?: string) {
  if (!run) return requestId;
  const newest = chatTurnRequest(run[run.length - 1]);
  const passed = run
    .slice(0, -1)
    .some(turn => chatTurnRequest(turn) === requestId);
  return requestId && !passed ? requestId : (newest ?? requestId);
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
    /** The branch the answer was loaded with. */
    loaded?: LoadedTurn;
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
  if (outcome === 'success')
    rememberReplies(
      turn.loaded ?? { turnId, messages: [messageId] },
      requestId,
      true
    );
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
      {
        turn_id: turnId,
        message_id: lastMessages.get(requestId),
        ...result,
      }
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
    // A message of another request must not take the click of this one.
    send(
      step,
      requestId === initial.requestId
        ? initial
        : { chatId: initial.chatId, requestId },
      {
        turn_id: turnId,
        ...properties,
      }
    );
  const once = (step: ChatStep, key: string, properties: StepProperties) => {
    const id = `${step}:${key}`;
    if (recorded.has(id)) return;
    remember(recorded, id, true);
    emit(step, properties);
  };
  const follow = (
    id: string,
    parentId?: string,
    nextTurn?: string,
    startedBy?: string
  ) => {
    turnId = nextTurn ?? turnId;
    // A turn nobody linked belongs to the request that opened the stream.
    if (turnId && turnRequests.has(turnId))
      requestId = streamedRequest(id, parentId, turnId, startedBy);
  };
  /** What a message is of was decided when it opened or was loaded. */
  const followKnown = (state: MessageState) => {
    turnId = state.turnId ?? turnId;
    if (turnId && turnRequests.has(turnId)) requestId = state.requestId;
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
    if (endAttempt(requestId ?? messageId))
      emit('turn_ended', { message_id: messageId, ...result });
  };

  const read = (response: ChatResponse) => {
    if (response.response_type === 'bos') {
      const parentId = response.parentId ?? messageId ?? '';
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
        // The branch tells which message of a run is answered.
        const turn =
          messages.get(response.id)?.turnId ??
          (turnRequests.has(parentId)
            ? parentId
            : messages.get(parentId)?.turnId);
        const answered = turn ?? answeredTurn(response.attrs?.turn_id);
        // An added message is answered by the run of an earlier one.
        const startedBy =
          answered === response.attrs?.turn_id
            ? response.attrs?.turn_run_id
            : undefined;
        follow(response.id, parentId, answered, startedBy);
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
      followKnown(state);
      state.requestId ??= requestId;
      const { message, attrs } = response;
      state.phase =
        attrs?.answer_phase ?? attrs?.context?.answer_phase ?? state.phase;
      for (const call of message?.tool_calls ?? []) {
        state.hasToolCalls = true;
        if (call.id && call.function?.name)
          remember(toolNames, call.id, call.function.name);
      }
      if (state.role === 'assistant' && !state.fromHistory) {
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
      // The approval is asked for on the reply that calls the tools.
      const interrupts = attrs?.tool_call?.interrupts;
      if (interrupts?.length)
        once('approval_shown', id, {
          message_id: id,
          tool_name: interrupts[0].name,
        });
      if (state.role === 'tool') {
        const call = message?.tool_call_id;
        const tool = {
          message_id: id,
          tool_call_id: call,
          tool_name: call ? toolNames.get(call) : undefined,
        };
        if (attrs?.tool_call?.status === 'running')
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
      followKnown(state);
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

  const frame = (response: ChatResponse) => {
    const aside =
      (response.response_type === 'delta' ||
        response.response_type === 'eos') &&
      messageId &&
      response.id &&
      response.id !== messageId;
    const current = { requestId, turnId };
    read(response);
    // A background tool can finish while a later message is being answered.
    if (aside) ({ requestId, turnId } = current);
  };

  return {
    /** The request this stream turned out to belong to. */
    requestId: () => requestId,
    /**
     * The history already loaded the start of this message, and the stream goes
     * on after it. Its text was first shown now only if this page sent the turn.
     */
    loaded: (message: {
      id: string;
      role?: string;
      turnId?: string;
      startedBy?: string;
      phase?: MessageState['phase'];
      hasToolCalls: boolean;
      hasText: boolean;
    }) =>
      guarded(() => {
        const { id, hasText } = message;
        messageId = id;
        follow(
          id,
          id,
          messages.get(id)?.turnId ?? message.turnId,
          message.startedBy
        );
        if (message.role && message.role !== 'assistant') return;
        const sentHere =
          requestId === initial.requestId
            ? followed
            : Boolean(requestId && requests.has(requestId));
        if (!sentHere) return;
        if (requestId) remember(lastMessages, requestId, id);
        const state: MessageState = {
          role: 'assistant',
          ...messages.get(id),
          requestId,
          turnId,
          fromHistory: false,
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
      }),
    frame: (response: ChatResponse) => guarded(() => frame(response)),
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
