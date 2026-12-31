import { hasToolCalls } from '../conversation/conversationHistory';
import { readAnswerTiming } from '../core/answerTiming';
/** Groups chat messages for final-answer collapse and message index rendering. */
import {
  isTerminalMessageStatus,
  MessageStatus,
  OpenAIMessageRole,
} from '../core/types/chatResponse';
import type { MessageAttrs, MessageDetail } from '../core/types/conversation';

type MessageDisplayItem =
  | {
      type: 'message';
      message: MessageDetail;
      /** Pro turns render only the answer, without its reasoning or tool UI. */
      suppressProcessUi?: boolean;
      /** Answer rows can own a pending call without a separate process row. */
      latestTurn?: boolean;
      stoppedAnswer?: boolean;
    }
  | {
      type: 'collapsed_process';
      messages: MessageDetail[];
      finalMessage: MessageDetail;
      /** Only the newest turn may report live progress in the reply area. */
      latestTurn: boolean;
      stopped?: boolean;
      /** Projected body copies rendered as `process-message-<id>` inside. */
      processCopyIds?: string[];
    };

interface MessageIndexItem {
  id: string;
  targetMessageId: string;
  answerMessageId: string;
  query: string;
  answer: string;
}

function isResponseMessage(message: MessageDetail) {
  return (
    message.message.role === OpenAIMessageRole.ASSISTANT ||
    message.message.role === OpenAIMessageRole.TOOL
  );
}

function isToolDecisionMessage(message: MessageDetail) {
  return (
    message.message.role === OpenAIMessageRole.USER &&
    (message.attrs?.tool_call?.decisions ?? []).length > 0
  );
}

function isProcessMessage(message: MessageDetail) {
  return isResponseMessage(message) || isToolDecisionMessage(message);
}

export function isStoppedMessage(message: MessageDetail) {
  return (
    message.status === MessageStatus.STOPPED ||
    message.attrs?.turn_status === 'stopped' ||
    readAnswerTiming(message.attrs?.answer_timing)?.status === 'stopped'
  );
}

function isFinalAnswer(message: MessageDetail) {
  return (
    message.message.role === OpenAIMessageRole.ASSISTANT &&
    (isStoppedMessage(message) ||
      (message.status === MessageStatus.SUCCESS &&
        Boolean(message.message.content?.trim()))) &&
    !hasToolCalls(message)
  );
}

/** A user message without decisions opens a turn, even when it only holds images. */
function startsTurn(message: MessageDetail) {
  return (
    message.message.role === OpenAIMessageRole.USER &&
    (message.attrs?.tool_call?.decisions ?? []).length === 0
  );
}

/**
 * Agent 2.1 (`pro`) turns keep reasoning and tool traffic out of the reply area.
 * Agent 1.1 (`basic`) turns and records without `edition` keep the legacy layout.
 */
function isProTurn(message: MessageDetail) {
  return message.attrs?.edition === 'pro';
}

/** Wizard marks the answer call before its first delta. */
function isAnswerPhase(message: MessageDetail) {
  return (
    message.message.role === OpenAIMessageRole.ASSISTANT &&
    message.attrs?.answer_phase === 'answer'
  );
}

/** Phased turns never fall back to known interim text. */
function isPhasedMessage(message: MessageDetail) {
  return message.attrs?.answer_phase !== undefined;
}

function isAnswerCandidate(message: MessageDetail) {
  return (
    message.message.role === OpenAIMessageRole.ASSISTANT &&
    !hasToolCalls(message) &&
    Boolean(message.message.content?.trim())
  );
}

/** Rows that stay visible even inside a marker-less pro turn. */
function isPinnedMessage(message: MessageDetail) {
  return (
    Boolean(message.attrs?.compact) ||
    message.status === MessageStatus.FAILED ||
    Boolean(message.attrs?.error_message)
  );
}

function splitTurns(messages: MessageDetail[]) {
  const turns: MessageDetail[][] = [];
  let start = 0;

  for (let index = 0; index < messages.length; index += 1) {
    if (index > start && startsTurn(messages[index])) {
      turns.push(messages.slice(start, index));
      start = index;
    }
  }
  if (start < messages.length) turns.push(messages.slice(start));

  return turns;
}

/**
 * The newest turn still reports live progress. A process row completes at
 * every model-call boundary, so the last message's own status alone would
 * drop the signal while the turn is still running.
 */
export function isLatestTurnGenerating(messages: MessageDetail[]) {
  const turns = splitTurns(messages);
  const turn = turns[turns.length - 1];
  if (!turn) return false;
  const last = turn[turn.length - 1];
  if (!startsTurn(turn[0])) return !isTerminalMessageStatus(last.status);

  // A pending approval pauses the turn until the user decides.
  if ((last.attrs?.tool_call?.interrupts ?? []).length) return false;
  if (last.status === MessageStatus.INTERRUPTED) return false;
  // Any message still moving keeps the turn live, even past the answer row.
  if (!isTerminalMessageStatus(last.status)) return true;

  const newestFirst = [...turn].reverse();
  const answer = turn.some(isPhasedMessage)
    ? newestFirst.find(isAnswerPhase)
    : newestFirst.find(isFinalAnswer);
  if (answer && isTerminalMessageStatus(answer.status)) {
    // The answer call keeps its tools defined, so it can still emit a tool
    // call; the answer row is final only when nothing newer is in flight.
    const laterProcess = turn
      .slice(turn.indexOf(answer) + 1)
      .some(message => isResponseMessage(message) && !message.attrs?.compact);
    if (!laterProcess) return false;
  }
  const lastResponse = newestFirst.find(isResponseMessage);
  if (lastResponse && isStoppedMessage(lastResponse)) return false;
  return !findTerminalFailure(turn, newestFirst, lastResponse);
}

/**
 * The message-derived part of the chat loading signal: a live transport whose
 * newest turn is unfinished, plus a last message that is still moving. Callers
 * OR in their own send/recovery/initial-load states.
 */
export function isConversationGenerating({
  streamActive,
  messages,
}: {
  streamActive: boolean;
  messages: MessageDetail[];
}) {
  return (
    (streamActive && isLatestTurnGenerating(messages)) ||
    !isTerminalMessageStatus(messages.at(-1)?.status)
  );
}

function pushLegacyItems(
  messages: MessageDetail[],
  result: MessageDisplayItem[],
  latestTurn: boolean
) {
  let index = 0;

  while (index < messages.length) {
    const message = messages[index];
    if (!isProcessMessage(message)) {
      result.push({ type: 'message', message });
      index += 1;
      continue;
    }

    const start = index;
    while (index < messages.length && isProcessMessage(messages[index])) {
      index += 1;
    }

    const responseMessages = messages.slice(start, index);
    const finalMessage = responseMessages[responseMessages.length - 1];
    const stopped = isStoppedMessage(finalMessage);
    if (stopped && !isFinalAnswer(finalMessage)) {
      const lastAssistant = responseMessages
        .slice()
        .reverse()
        .find(item => item.message.role === OpenAIMessageRole.ASSISTANT);
      if (lastAssistant) {
        result.push({
          type: 'collapsed_process',
          messages: responseMessages.map(message =>
            message === lastAssistant
              ? {
                  ...message,
                  message: { ...message.message, content: undefined },
                }
              : message
          ),
          finalMessage: lastAssistant,
          latestTurn,
          stopped: true,
        });
        result.push({
          type: 'message',
          stoppedAnswer: true,
          message: {
            ...lastAssistant,
            has_reasoning: false,
            tool_call_summaries: undefined,
            message: {
              role: OpenAIMessageRole.ASSISTANT,
              content: lastAssistant.message.content,
            },
          },
        });
        continue;
      }
    }
    const hasFinalReasoning = Boolean(
      finalMessage.has_reasoning ||
      finalMessage.message.reasoning_content?.trim()
    );
    if (
      (responseMessages.length > 1 || hasFinalReasoning || stopped) &&
      isFinalAnswer(finalMessage)
    ) {
      const processMessages = responseMessages.slice(0, -1);
      let answerMessage = finalMessage;
      if (hasFinalReasoning || (stopped && processMessages.length === 0)) {
        // Project one stored message into process and answer views without changing its identity.
        processMessages.push({
          ...finalMessage,
          message: { ...finalMessage.message, content: undefined },
        });
        answerMessage = {
          ...finalMessage,
          has_reasoning: false,
          message: { ...finalMessage.message, reasoning_content: undefined },
        };
      }
      result.push({
        type: 'collapsed_process',
        messages: processMessages,
        finalMessage,
        latestTurn,
        stopped,
      });
      result.push({
        type: 'message',
        message: answerMessage,
        stoppedAnswer: stopped,
      });
      continue;
    }

    for (const responseMessage of responseMessages) {
      result.push({ type: 'message', message: responseMessage });
    }
  }
}

/** Copy for the process disclosure: keep the body, drop the divider marker. */
function withoutCompact(message: MessageDetail) {
  if (!message.attrs?.compact) return message;
  const attrs: MessageAttrs = { ...message.attrs };
  delete attrs.compact;
  return { ...message, attrs };
}

function stripMessageBody(message: MessageDetail) {
  return { role: message.message.role };
}

/** A divider row outside the disclosure; its body stays in the process copy. */
function projectCompactDividerRow(message: MessageDetail): MessageDetail {
  const attrs: MessageAttrs = { ...message.attrs };
  delete attrs.citations;
  const failed =
    message.status === MessageStatus.FAILED ||
    attrs.error_message !== undefined ||
    attrs.error_code !== undefined ||
    attrs.error_status !== undefined;
  if (failed) {
    // A turn that continued past this error must not surface it outside.
    delete attrs.error_message;
    delete attrs.error_code;
    delete attrs.error_status;
  }
  return {
    ...message,
    status: failed ? MessageStatus.SUCCESS : message.status,
    attrs,
    has_reasoning: false,
    tool_call_summaries: undefined,
    message: stripMessageBody(message),
  };
}

/** The visible outcome row: same identity and error/status, no process body. */
function projectStatusRow(message: MessageDetail): MessageDetail {
  const attrs: MessageAttrs = { ...message.attrs };
  delete attrs.citations;
  if (attrs.compact) attrs.compact = { status: 'compacted' };
  return {
    ...message,
    attrs,
    has_reasoning: false,
    tool_call_summaries: undefined,
    message: stripMessageBody(message),
  };
}

function isSyntheticFailedToolRow(message: MessageDetail) {
  return (
    message.message.role === OpenAIMessageRole.TOOL &&
    message.status === MessageStatus.FAILED &&
    !message.attrs?.error_message
  );
}

/**
 * The real error source of a terminal failure. Backend error finalization
 * keeps `error_message` on the streaming row and appends synthetic FAILED
 * tool rows for unanswered calls, so the newest malformed row is not a source.
 */
function findTerminalFailure(
  turn: MessageDetail[],
  newestFirst: MessageDetail[],
  lastResponse: MessageDetail | undefined
) {
  const failedSource =
    newestFirst.find(
      message =>
        message.status === MessageStatus.FAILED &&
        Boolean(message.attrs?.error_message)
    ) ??
    newestFirst.find(message => Boolean(message.attrs?.error_message)) ??
    (lastResponse?.status === MessageStatus.FAILED ? lastResponse : undefined);
  if (!failedSource) return undefined;

  const index = turn.indexOf(failedSource);
  const laterResponses = turn.slice(index + 1).filter(isResponseMessage);
  return laterResponses.every(isSyntheticFailedToolRow)
    ? failedSource
    : undefined;
}

function pushPhasedItems(
  turn: MessageDetail[],
  result: MessageDisplayItem[],
  latestTurn: boolean
) {
  const newestFirst = [...turn].reverse();
  const answer = newestFirst.find(isAnswerPhase);
  const lastResponse = newestFirst.find(isResponseMessage);
  const failedSource = findTerminalFailure(turn, newestFirst, lastResponse);
  const failedProjection =
    failedSource && isProcessMessage(failedSource) && failedSource !== answer
      ? failedSource
      : undefined;
  const stoppedAssistant =
    !failedProjection &&
    answer === undefined &&
    Boolean(lastResponse && isStoppedMessage(lastResponse))
      ? newestFirst.find(
          message => message.message.role === OpenAIMessageRole.ASSISTANT
        )
      : undefined;
  const statusAnchor = failedProjection ?? stoppedAssistant;
  const answerHasReasoning = Boolean(
    answer && (answer.has_reasoning || answer.message.reasoning_content?.trim())
  );
  let processMessages: MessageDetail[] = [];
  let processCopyIds: string[] = [];
  let statusAnchorCopy: MessageDetail | undefined;

  function pushStatusAnchor(message: MessageDetail) {
    statusAnchorCopy = withoutCompact(message);
    processMessages.push(statusAnchorCopy);
    // The reply area renders the anchor as its outcome row, so the copy inside
    // the disclosure needs the process-message id even when it is not final.
    processCopyIds.push(message.id);
  }

  function flush(options: { stopped?: boolean } = {}) {
    if (processMessages.length === 0) return;
    const finalMessage =
      statusAnchorCopy && processMessages.includes(statusAnchorCopy)
        ? statusAnchorCopy
        : (answer ?? processMessages[processMessages.length - 1]);
    result.push({
      type: 'collapsed_process',
      messages: processMessages,
      finalMessage,
      latestTurn,
      ...(options.stopped ? { stopped: true } : {}),
      ...(processCopyIds.length > 0 ? { processCopyIds } : {}),
    });
    processMessages = [];
    processCopyIds = [];
  }

  for (const message of turn) {
    if (message === answer) {
      if (answerHasReasoning) {
        // The reply area renders the compact divider; the reasoning copy must not.
        processMessages.push({
          ...withoutCompact(answer),
          message: { ...answer.message, content: undefined },
        });
      }
      flush();
      result.push({
        type: 'message',
        message: answer,
        suppressProcessUi: true,
        latestTurn,
        ...(isStoppedMessage(answer) && !answer.message.content?.trim()
          ? { stoppedAnswer: true }
          : {}),
      });
      continue;
    }
    if (isProcessMessage(message) && message.attrs?.compact) {
      if (message === statusAnchor) {
        pushStatusAnchor(message);
      } else {
        flush();
        result.push({
          type: 'message',
          message: projectCompactDividerRow(message),
        });
        processMessages.push(withoutCompact(message));
        processCopyIds.push(message.id);
      }
      continue;
    }
    if (isProcessMessage(message)) {
      if (message === statusAnchor) pushStatusAnchor(message);
      else processMessages.push(message);
      continue;
    }
    flush();
    result.push({ type: 'message', message });
  }
  flush({ stopped: Boolean(stoppedAssistant) });
  if (failedProjection) {
    result.push({
      type: 'message',
      message: projectStatusRow(failedProjection),
    });
  } else if (stoppedAssistant) {
    result.push({
      type: 'message',
      message: projectStatusRow(stoppedAssistant),
      stoppedAnswer: true,
    });
  }
}

function pushHiddenProcessItems(
  turn: MessageDetail[],
  result: MessageDisplayItem[],
  latestTurn: boolean
) {
  if (turn.some(isPhasedMessage)) {
    pushPhasedItems(turn, result, latestTurn);
    return;
  }

  // Marker-less pro-edition turns keep the pinned layout.
  const answer = [...turn].reverse().find(isAnswerCandidate);
  const answerHasReasoning = Boolean(
    answer && (answer.has_reasoning || answer.message.reasoning_content?.trim())
  );
  let processMessages: MessageDetail[] = [];

  function flush() {
    if (processMessages.length === 0) return;
    result.push({
      type: 'collapsed_process',
      messages: processMessages,
      finalMessage: answer ?? processMessages[processMessages.length - 1],
      latestTurn,
    });
    processMessages = [];
  }

  for (const message of turn) {
    if (message === answer) {
      if (answerHasReasoning) {
        // Project the stored message into process and answer views without changing its identity.
        processMessages.push({
          ...answer,
          message: { ...answer.message, content: undefined },
        });
      }
      flush();
      result.push({
        type: 'message',
        message,
        suppressProcessUi: true,
        latestTurn,
      });
      continue;
    }
    if (isPinnedMessage(message)) {
      flush();
      result.push({ type: 'message', message });
      continue;
    }
    if (isProcessMessage(message)) {
      processMessages.push(message);
      continue;
    }
    flush();
    result.push({ type: 'message', message });
  }
  flush();
}

export function completedFeedbackAnswers(
  messages: MessageDetail[],
  generating: boolean
) {
  const turns = splitTurns(messages);
  const answers: MessageDetail[] = [];
  for (const turn of turns) {
    const newest = [...turn].reverse();
    const last = newest.find(isResponseMessage);
    if (
      !last ||
      isStoppedMessage(last) ||
      findTerminalFailure(turn, newest, last)
    )
      continue;
    const answer = turn.some(isPhasedMessage)
      ? newest.find(isAnswerPhase)
      : newest.find(isAnswerCandidate);
    if (
      !answer ||
      !answer.message.content?.trim() ||
      answer.attrs?.client_request_id === answer.id ||
      answer.status !== MessageStatus.SUCCESS ||
      isStoppedMessage(answer) ||
      answer.attrs?.stopped_before_output ||
      answer.attrs?.compact ||
      hasToolCalls(answer) ||
      answer.attrs?.tool_call?.interrupts?.length ||
      answer.attrs?.error_message ||
      answer.attrs?.error_code ||
      turn
        .slice(turn.indexOf(answer) + 1)
        .some(m => isResponseMessage(m) && !m.attrs?.compact)
    )
      continue;
    const timing = answer.attrs?.answer_timing;
    if (timing && timing.status !== 'complete') continue;
    // Private history already confirms legacy answers. For a new stream
    // without timing, wait for the turn to settle before asking the server.
    if (!timing && !answer.feedback && generating && turn === turns.at(-1))
      continue;
    answers.push(answer);
  }
  return answers;
}

export function buildMessageDisplayItems(
  messages: MessageDetail[]
): MessageDisplayItem[] {
  const result: MessageDisplayItem[] = [];
  // Keep the server continuation anchor in history and in generation
  // state. Only its empty presentation is omitted.
  const turns = splitTurns(
    messages.filter(
      m =>
        !(
          m.attrs?.stopped_before_output &&
          m.message.role === OpenAIMessageRole.ASSISTANT &&
          m.status === MessageStatus.STOPPED &&
          !m.has_reasoning &&
          !m.message.content &&
          !m.message.reasoning_content &&
          !m.message.tool_calls?.length &&
          !m.attrs.tool_call?.interrupts?.length
        )
    )
  );
  turns.forEach((turn, index) =>
    pushTurn(turn, result, index === turns.length - 1)
  );
  return result;
}

function getTurnQuery(turn: MessageDetail[]) {
  const [first] = turn;
  return first && startsTurn(first) ? first : undefined;
}

function pushTurn(
  turn: MessageDetail[],
  result: MessageDisplayItem[],
  latestTurn: boolean
) {
  const query = getTurnQuery(turn);
  // The server marker is authoritative: a phased turn hides its process even
  // when the client never stored `edition` on the user message.
  if (turn.some(isPhasedMessage) || (query && isProTurn(query))) {
    pushHiddenProcessItems(turn, result, latestTurn);
    return;
  }
  pushLegacyItems(turn, result, latestTurn);
}

export function buildMessageIndexItems(messages: MessageDetail[]) {
  const result: MessageIndexItem[] = [];

  for (const turn of splitTurns(messages)) {
    const queryMessage = getTurnQuery(turn);
    const query = queryMessage?.message.content?.trim();
    if (!queryMessage || !query) continue;

    let answerMessage: MessageDetail | undefined;
    if (turn.some(isPhasedMessage)) {
      // Only the same newest marker the reply area shows; never fall back to
      // interim process text or an older marked answer.
      const newestAnswer = [...turn].reverse().find(isAnswerPhase);
      if (
        newestAnswer &&
        isFinalAnswer(newestAnswer) &&
        newestAnswer.status !== MessageStatus.FAILED &&
        !newestAnswer.attrs?.error_message
      ) {
        answerMessage = newestAnswer;
      }
    } else {
      answerMessage = [...turn].reverse().find(isFinalAnswer);
    }

    const answer = answerMessage?.message.content?.trim();
    if (answerMessage && answer) {
      result.push({
        id: queryMessage.id,
        targetMessageId: queryMessage.id,
        answerMessageId: answerMessage.id,
        query,
        answer,
      });
    }
  }

  return result;
}

/** Preserve the original multi-message history calculation only for pre-protocol records. */
export function getLegacyProcessDurationMs(
  messages: MessageDetail[],
  finalMessage: MessageDetail
) {
  if (
    finalMessage.status !== MessageStatus.SUCCESS ||
    finalMessage.attrs?.turn_status === 'stopped' ||
    [...messages, finalMessage].some(
      message => message.attrs?.answer_timing != null
    )
  )
    return undefined;
  const start = messages
    .filter(message => message.id !== finalMessage.id)
    .map(message => Date.parse(message.created_at ?? ''))
    .find(timestamp => Number.isFinite(timestamp));
  const end = Date.parse(finalMessage.created_at ?? '');
  if (start === undefined || !Number.isFinite(end)) return undefined;
  const duration = end - start;
  return Number.isSafeInteger(duration) && duration > 0 ? duration : undefined;
}
