import {
  isTerminalMessageStatus,
  MessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse';
import type {
  ConversationDetail,
  MessageDetail,
} from '@/page/chat/core/types/conversation';
import { ToolCallStatus } from '@/page/chat/core/types/toolCall';

import { mergeHistoryPage } from './conversationHistory';

export type StreamState =
  'connected' | 'recovering' | 'offline' | 'interrupted';

// A message the server never accepted keeps its client request ID as its ID.
// This includes local assistant replies (recovery/decision failures), so the
// guards that look below the parent apply to them too.
export function isLocalRequestMessage(message?: MessageDetail) {
  return Boolean(message && message.attrs?.client_request_id === message.id);
}

// Only a local USER message is a request the server may not have accepted; an
// assistant reply marked local is a local-only child, not an undelivered
// question.
export function isLocalUserRequestMessage(message?: MessageDetail) {
  return Boolean(
    message &&
    message.message.role === OpenAIMessageRole.USER &&
    isLocalRequestMessage(message)
  );
}

export function activeLeaf(
  conversation: ConversationDetail
): MessageDetail | undefined {
  const id = conversation.current_node;
  return id ? conversation.mapping[id] : undefined;
}

// Whether returning to the page has anything to reconcile: a reply that is
// still moving, or a request the server may not have accepted yet.
export function hasUnfinishedTurn(conversation: ConversationDetail) {
  const leaf = activeLeaf(conversation);
  if (!leaf) return false;
  if (leaf.status === MessageStatus.FAILED)
    return leaf.attrs?.error_code === 'stream_interrupted';
  return isLocalRequestMessage(leaf) || !isReplyComplete(conversation);
}

// A steer can close a tool message before the background operation finishes.
function isRunningTool(row: MessageDetail) {
  return (
    row.message.role === OpenAIMessageRole.TOOL &&
    row.status === MessageStatus.SUCCESS &&
    row.attrs?.tool_call?.status === ToolCallStatus.RUNNING
  );
}

// A question with no reply is not a finished turn: the answer may still be
// arriving, or the turn may have failed before creating a message.
export function isReplyComplete(conversation: ConversationDetail) {
  const leaf = activeLeaf(conversation);
  if (!leaf) return true;
  if (leaf.message.role === OpenAIMessageRole.USER) return false;
  return isTerminalMessageStatus(leaf.status) && !isRunningTool(leaf);
}

export interface SnapshotQuery {
  branch_node_id?: string;
}

// Ask for the newest branch below the node on screen. `branch_leaf_id` would
// stop at that node and hide the reply the server has already written below
// it, which is exactly what recovery needs to see.
export function snapshotQuery(conversation: ConversationDetail): SnapshotQuery {
  const leaf = activeLeaf(conversation);
  if (!leaf) return {};
  // The server does not know a local-only message, so look below its parent.
  const branchNodeId = isLocalRequestMessage(leaf)
    ? leaf.parent_id || undefined
    : leaf.id;
  return branchNodeId ? { branch_node_id: branchNodeId } : {};
}

// Where a resume should start reading the server stream. A reply already
// loaded from the server has no local event cursor, so replaying the stream
// from the beginning would append the persisted text a second time; follow
// live events instead and let the final snapshot fill in the rest.
export function resumeStreamCursor(conversation: ConversationDetail) {
  const eventId = getBranchEventId(conversation);
  if (eventId) return eventId;
  const leaf = activeLeaf(conversation);
  return leaf && leaf.message.role === OpenAIMessageRole.ASSISTANT
    ? '$'
    : undefined;
}

export function findAcceptedRequest(
  conversation: ConversationDetail,
  local: MessageDetail,
  requireRequestId = false
): MessageDetail | undefined {
  const byRequestId = Object.values(conversation.mapping).find(
    message =>
      message.id !== local.id &&
      message.message.role === OpenAIMessageRole.USER &&
      message.attrs?.client_request_id === local.id
  );
  if (byRequestId || requireRequestId) return byRequestId;
  // Older backends do not echo the client request ID. The question itself is
  // still a new user message under the same parent with the same text.
  // Older identical siblings cannot prove delivery of this request.
  const content = local.message.content?.trim();
  const sentAt = Date.parse(local.created_at ?? '');
  if (!content || !Number.isFinite(sentAt)) return undefined;
  return Object.values(conversation.mapping).find(
    message =>
      message.id !== local.id &&
      message.message.role === OpenAIMessageRole.USER &&
      Date.parse(message.created_at ?? '') >= sentAt &&
      message.parent_id === local.parent_id &&
      message.message.content?.trim() === content
  );
}

// The server answered the request while this page showed a local-only copy:
// drop the copy and move its children to the accepted message.
export function adoptAcceptedRequest(
  conversation: ConversationDetail,
  requestId: string
): ConversationDetail {
  const local = conversation.mapping[requestId];
  if (!local || !isLocalRequestMessage(local)) return conversation;
  const accepted = findAcceptedRequest(conversation, local);
  if (!accepted) return conversation;
  const mapping = { ...conversation.mapping };
  delete mapping[requestId];
  const parent = local.parent_id ? mapping[local.parent_id] : undefined;
  if (parent) {
    const children = parent.children
      .map(id => (id === requestId ? accepted.id : id))
      .filter((id, index, all) => all.indexOf(id) === index);
    mapping[parent.id] = { ...parent, children };
  }
  // Keep the view on a live node when it pointed at the copy just removed.
  const current_node =
    conversation.current_node === requestId
      ? accepted.id
      : conversation.current_node;
  const branch_leaf_id =
    conversation.branch_leaf_id === requestId
      ? accepted.id
      : conversation.branch_leaf_id;
  return { ...conversation, mapping, current_node, branch_leaf_id };
}

// Walk the branch on screen from its leaf to the newest event cursor. Other
// branches may carry a newer cursor from a turn the user already left.
export function getBranchEventId(conversation: ConversationDetail) {
  const seen = new Set<string>();
  let currentId = conversation.current_node;
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const message = conversation.mapping[currentId];
    if (!message) return undefined;
    const eventId = message.attrs?.stream_event_id;
    if (eventId) return eventId;
    if (message.message.role === OpenAIMessageRole.USER) return undefined;
    currentId = message.parent_id;
  }
  return undefined;
}

export interface InterruptionPlan {
  // Mark this message as failed.
  messageId?: string;
  // Add the failed assistant message under this user message first.
  assistantParentId?: string;
}

export function interruptionPlan(
  conversation: ConversationDetail
): InterruptionPlan | undefined {
  const leaf = activeLeaf(conversation);
  if (!leaf) return undefined;
  // A question with no reply is unfinished even when its own message is
  // already stored: the missing piece is the assistant answer.
  if (leaf.message.role === OpenAIMessageRole.USER) {
    return { assistantParentId: leaf.id };
  }
  if (isTerminalMessageStatus(leaf.status)) return undefined;
  return { messageId: leaf.id };
}

export function snapshotRevisions(conversation: ConversationDetail) {
  return Object.fromEntries(
    Object.entries(conversation.mapping).map(([id, message]) => [
      id,
      message.localRevision ?? 0,
    ])
  );
}

type RecoveryAnchor = { messageId: string } | { requestId: string } | null;

// Keep the original boundary even if a resumed stream advances the active leaf.
export function recoveryAnchor(
  conversation: ConversationDetail,
  requestId?: string
): RecoveryAnchor {
  if (requestId) return { requestId };
  const leaf = activeLeaf(conversation);
  if (!leaf || !hasUnfinishedTurn(conversation)) return null;
  if (isLocalUserRequestMessage(leaf)) return { requestId: leaf.id };
  return { messageId: isLocalRequestMessage(leaf) ? leaf.parent_id : leaf.id };
}

// Only a live background tool can precede the point where recovery started.
function needsToolResult(
  previous: MessageDetail | undefined,
  pastAnchor: boolean
) {
  if (previous?.attrs?.tool_call?.in_streaming && isRunningTool(previous))
    return true;
  return (
    !pastAnchor &&
    (!previous ||
      !isTerminalMessageStatus(previous.status) ||
      (previous.status === MessageStatus.FAILED &&
        previous.attrs?.error_code === 'stream_interrupted'))
  );
}

// Walk the active turn once. A result precedes its call on this backward walk,
// so only fetch arguments belonging to a tool we intend to consume.
function recoveredTools(
  previous: ConversationDetail,
  snapshot: ConversationDetail,
  anchor: RecoveryAnchor
) {
  if (!anchor) return;
  const results = new Set<string>();
  const details = new Set<string>();
  const calls = new Set<string>();
  const seen = new Set<string>();
  let found = false;
  let row = activeLeaf(snapshot);
  while (row && !seen.has(row.id)) {
    seen.add(row.id);
    const { id, message, attrs } = row;
    const old = previous.mapping[id];
    if (
      message.role === OpenAIMessageRole.TOOL &&
      row.status === MessageStatus.SUCCESS &&
      attrs?.tool_call?.status === ToolCallStatus.SUCCESS &&
      needsToolResult(old, found)
    ) {
      results.add(id);
      if (row.details_loaded === false) {
        details.add(id);
        if (message.tool_call_id) calls.add(message.tool_call_id);
      }
    }
    for (const call of row.tool_call_summaries ?? []) {
      if (
        calls.delete(call.id) &&
        row.details_loaded === false &&
        !message.tool_calls?.length
      )
        details.add(id);
    }
    const user = message.role === OpenAIMessageRole.USER;
    if (
      'messageId' in anchor
        ? id === anchor.messageId
        : user && attrs?.client_request_id === anchor.requestId
    )
      found = true;
    const turnId = attrs?.turn_id ?? old?.attrs?.turn_id;
    if (
      user &&
      !attrs?.tool_call?.decisions?.length &&
      (!turnId || turnId === id)
    )
      break;
    row = snapshot.mapping[row.parent_id];
  }
  if (found) return { results, details };
}

export function missingToolDetails(
  previous: ConversationDetail,
  snapshot: ConversationDetail,
  anchor: RecoveryAnchor
) {
  return [...(recoveredTools(previous, snapshot, anchor)?.details ?? [])];
}

// Recovery snapshots replace partial details, even when persistence has not
// advanced updated_at yet. Never replace events delivered during the request.
export function mergeRecoverySnapshot(
  previous: ConversationDetail,
  snapshot: ConversationDetail,
  revisions: Record<string, number>,
  anchor = recoveryAnchor(previous)
) {
  const merged = mergeHistoryPage(previous, snapshot, false, revisions);
  if (merged === previous) return previous;
  const recovered = recoveredTools(previous, snapshot, anchor);
  for (const [id, message] of Object.entries(snapshot.mapping)) {
    if (!merged.mapping[id]) continue;
    const existing = previous.mapping[id];
    if (existing && (existing.localRevision ?? 0) !== (revisions[id] ?? 0))
      continue;
    if (
      existing &&
      isTerminalMessageStatus(existing.status) &&
      !isTerminalMessageStatus(message.status)
    ) {
      merged.mapping[id] = existing;
      continue;
    }
    const row = { ...message, clientKey: merged.mapping[id].clientKey };
    merged.mapping[id] = row;
    if (row.status !== MessageStatus.SUCCESS) continue;

    // The last page can replace the stream with summaries before effects run.
    // Keep the original arguments for calls that need a fallback operation.
    if (
      existing?.status === MessageStatus.SUCCESS &&
      existing.message.tool_calls?.length &&
      !row.message.tool_calls?.length
    )
      row.message = { ...row.message, tool_calls: existing.message.tool_calls };
    if (row.message.role !== OpenAIMessageRole.TOOL) continue;

    const live = existing?.attrs?.tool_call;
    const tool = row.attrs?.tool_call;
    if (live?.in_streaming && live.status === ToolCallStatus.SUCCESS) {
      if (!row.message.tool_call_id && existing.message.tool_call_id)
        row.message = {
          ...row.message,
          tool_call_id: existing.message.tool_call_id,
        };
      row.attrs = { ...row.attrs, tool_call: { ...tool, ...live } };
    } else if (
      recovered?.results.has(id) &&
      tool &&
      (tool.operations?.length || row.details_loaded)
    ) {
      row.attrs = {
        ...row.attrs,
        tool_call: { ...tool, in_streaming: true },
      };
    }
  }
  return merged;
}
