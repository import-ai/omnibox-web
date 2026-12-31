import {
  MessageStatus,
  type OpenAIFunction,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse';
import type {
  MessageDetail,
  ToolCallFrontendOperation,
} from '@/page/chat/core/types/conversation';
import { ToolCallStatus } from '@/page/chat/core/types/toolCall';

const RESOURCE_UPDATE_TOOLS = new Set([
  'add_tag_to_resource',
  'edit_file',
  'edit_resource',
  'move_resource',
  'remove_tag_from_resource',
  'rename_resource',
  'write_file',
]);

const RESOURCE_DELETE_TOOLS = new Set(['delete_resource']);

function resourceIdFromArguments(fn: OpenAIFunction): string | undefined {
  if (
    !RESOURCE_UPDATE_TOOLS.has(fn.name) &&
    !RESOURCE_DELETE_TOOLS.has(fn.name)
  )
    return;
  try {
    const id = JSON.parse(fn.arguments)?.resource_id;
    return typeof id === 'string' ? id : undefined;
  } catch {
    // Explicit operations remain usable even if the original arguments are incomplete.
    return undefined;
  }
}

export function fallbackOperationsForToolCall(input: {
  functionName: string;
  resourceId?: string;
  status: string;
}): ToolCallFrontendOperation[] {
  if (input.status !== ToolCallStatus.SUCCESS || !input.resourceId) {
    return [];
  }
  if (RESOURCE_DELETE_TOOLS.has(input.functionName)) {
    return [
      { name: 'delete_resource', args: { resource_id: input.resourceId } },
    ];
  }
  if (RESOURCE_UPDATE_TOOLS.has(input.functionName)) {
    return [
      { name: 'update_resource', args: { resource_id: input.resourceId } },
    ];
  }
  return [];
}

export function dedupeToolCallFrontendOperations(
  operations: ToolCallFrontendOperation[]
): ToolCallFrontendOperation[] {
  const deduplicated: ToolCallFrontendOperation[] = [];
  for (const operation of operations) {
    if (
      !deduplicated.some(
        item =>
          item.name === operation.name &&
          item.args?.resource_id === operation.args?.resource_id
      )
    ) {
      deduplicated.push(operation);
    }
  }
  return deduplicated;
}

/** Match raw results to calls within one turn, including approval receipts. */
export function collectStreamingToolCallOperations(
  messages: MessageDetail[],
  processed: Set<string>
): ToolCallFrontendOperation[] {
  const calls = new Map<string, OpenAIFunction>();
  const operations: ToolCallFrontendOperation[] = [];
  for (const { id, message, attrs, status } of messages) {
    const tool = attrs?.tool_call;
    if (message.role === OpenAIMessageRole.USER && !tool?.decisions?.length) {
      calls.clear();
    }
    if (message.role === OpenAIMessageRole.ASSISTANT) {
      for (const call of message.tool_calls ?? [])
        calls.set(call.id, call.function);
    }
    if (
      message.role !== OpenAIMessageRole.TOOL ||
      !tool?.in_streaming ||
      status !== MessageStatus.SUCCESS ||
      tool.status !== ToolCallStatus.SUCCESS ||
      !id ||
      processed.has(id)
    )
      continue;

    const fn = message.tool_call_id
      ? calls.get(message.tool_call_id)
      : undefined;
    const fallback = fn
      ? fallbackOperationsForToolCall({
          functionName: fn.name,
          resourceId: resourceIdFromArguments(fn),
          status: tool.status,
        })
      : [];
    if (!tool.operations?.length && !fallback.length) continue;
    processed.add(id);
    operations.push(...(tool.operations ?? []));
    for (const operation of fallback) {
      if (
        operation.name === 'update_resource' &&
        tool.operations?.some(
          item =>
            item.name === 'refresh_resource' &&
            item.args?.resource_id === operation.args?.resource_id
        )
      )
        continue;
      operations.push(operation);
    }
  }
  return dedupeToolCallFrontendOperations(operations);
}
