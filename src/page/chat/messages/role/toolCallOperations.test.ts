import {
  MessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse';
import type { MessageDetail } from '@/page/chat/core/types/conversation';
import { ToolCallStatus } from '@/page/chat/core/types/toolCall';

import {
  collectStreamingToolCallOperations,
  fallbackOperationsForToolCall,
} from './toolCallOperations';

describe('streaming tool results', () => {
  const call: MessageDetail = {
    id: 'step',
    clientKey: 1,
    parent_id: '',
    children: ['result'],
    status: MessageStatus.SUCCESS,
    message: {
      role: OpenAIMessageRole.ASSISTANT,
      tool_calls: [
        {
          id: 'call',
          type: 'function',
          function: {
            name: 'move_resource',
            arguments: '{"resource_id":"doc","new_parent_id":"B"}',
          },
        },
      ],
    },
  };
  const children = (resource_id: string) => ({
    name: 'refresh_resource_children',
    args: { resource_id },
  });
  const result: MessageDetail = {
    id: 'result',
    clientKey: 2,
    parent_id: 'step',
    children: [],
    status: MessageStatus.SUCCESS,
    message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'call' },
    attrs: {
      tool_call: {
        status: 'success',
        in_streaming: true,
        operations: [children('A'), children('B'), children('A')],
      },
    },
  };
  const collect = (messages: MessageDetail[], seen = new Set<string>()) =>
    collectStreamingToolCallOperations(messages, seen);
  it('refreshes both parents and the moved resource only once per result', () => {
    const seen = new Set<string>();
    expect(collect([call, result], seen)).toEqual([
      children('A'),
      children('B'),
      { name: 'update_resource', args: { resource_id: 'doc' } },
    ]);
    expect(collect([call, { ...result }], seen)).toEqual([]);
  });
  it.each([
    ToolCallStatus.FAILED,
    ToolCallStatus.REJECTED,
    ToolCallStatus.STOPPED,
    ToolCallStatus.RUNNING,
  ])('does not announce a resource mutation from a %s result', status => {
    const pending = {
      ...result,
      attrs: { tool_call: { ...result.attrs?.tool_call, status } },
    };
    expect(collect([call, pending])).toEqual([]);
  });

  it('processes completed calls without waiting for other results', () => {
    const pending = {
      ...result,
      id: 'pending',
      status: MessageStatus.STREAMING,
    };
    const seen = new Set<string>();
    collect([call, pending, result], seen);
    expect(seen).toEqual(new Set(['result']));
  });

  it('keeps the original call across an approval and deduplicates its fallback', () => {
    const remove = {
      ...call,
      message: {
        ...call.message,
        tool_calls: [
          {
            id: 'call',
            type: 'function' as const,
            function: {
              name: 'delete_resource',
              arguments: '{"resource_id":"doc"}',
            },
          },
        ],
      },
    };
    const approval: MessageDetail = {
      ...call,
      id: 'approved',
      message: { role: OpenAIMessageRole.USER },
      attrs: {
        tool_call: { status: 'success', decisions: [{ type: 'approve' }] },
      },
    };
    const deletion = { name: 'delete_resource', args: { resource_id: 'doc' } };
    const done = {
      ...result,
      attrs: { tool_call: { in_streaming: true, status: 'success' } },
    };
    expect(collect([remove, approval, done])).toEqual([deletion]);
    expect(
      collect([
        remove,
        approval,
        {
          ...done,
          attrs: {
            tool_call: { ...done.attrs.tool_call, operations: [deletion] },
          },
        },
      ])
    ).toEqual([deletion]);
  });

  it('waits for operations if a result has no usable arguments yet', () => {
    const seen = new Set<string>();
    const empty = {
      ...result,
      attrs: { tool_call: { in_streaming: true, status: 'success' } },
    };
    expect(collect([empty], seen)).toEqual([]);
    expect(seen.size).toBe(0);
    expect(collect([result], seen)).toEqual([children('A'), children('B')]);
  });

  it('handles an explicit operation without the call details', () => {
    expect(collect([result])).toEqual([children('A'), children('B')]);
  });
  it('does not reuse arguments from an earlier turn with the same call id', () => {
    const query = {
      ...call,
      id: 'query',
      message: { role: OpenAIMessageRole.USER },
    };
    expect(collect([call, query, result])).toEqual([
      children('A'),
      children('B'),
    ]);
  });
  it('does not replay tool history or rows still streaming', () => {
    const history = {
      ...result,
      attrs: { tool_call: { status: 'success', operations: [children('A')] } },
    };
    expect(collect([call, history])).toEqual([]);
    expect(
      collect([call, { ...result, status: MessageStatus.STREAMING }])
    ).toEqual([]);
  });
});

describe('fallbackOperationsForToolCall', () => {
  it('fires delete_resource when a delete tool succeeds', () => {
    expect(
      fallbackOperationsForToolCall({
        functionName: 'delete_resource',
        resourceId: 'resource-a',
        status: ToolCallStatus.SUCCESS,
      })
    ).toEqual([
      { name: 'delete_resource', args: { resource_id: 'resource-a' } },
    ]);
  });

  it('fires update_resource when an edit tool succeeds', () => {
    expect(
      fallbackOperationsForToolCall({
        functionName: 'edit_resource',
        resourceId: 'resource-a',
        status: ToolCallStatus.SUCCESS,
      })
    ).toEqual([
      { name: 'update_resource', args: { resource_id: 'resource-a' } },
    ]);
  });

  it('ignores failed or incomplete tool calls', () => {
    expect(
      fallbackOperationsForToolCall({
        functionName: 'delete_resource',
        resourceId: 'resource-a',
        status: ToolCallStatus.FAILED,
      })
    ).toEqual([]);
    expect(
      fallbackOperationsForToolCall({
        functionName: 'delete_resource',
        status: ToolCallStatus.SUCCESS,
      })
    ).toEqual([]);
  });
});
