import {
  MessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse';
import type {
  ConversationDetail,
  MessageDetail,
} from '@/page/chat/core/types/conversation';

import {
  adoptAcceptedRequest,
  findAcceptedRequest,
  getBranchEventId,
  hasUnfinishedTurn,
  interruptionPlan,
  isLocalRequestMessage,
  isReplyComplete,
  mergeRecoverySnapshot,
  missingToolDetails,
  recoveryAnchor,
  resumeStreamCursor,
  snapshotQuery,
  snapshotRevisions,
} from './chatStreamRecovery';

function message(
  id: string,
  role: OpenAIMessageRole,
  status: MessageStatus,
  overrides: Partial<MessageDetail> = {}
): MessageDetail {
  return {
    id,
    parent_id: '',
    children: [],
    status,
    message: { role, content: '' },
    ...overrides,
  } as MessageDetail;
}

function conversation(
  mapping: Record<string, MessageDetail>,
  current_node: string
): ConversationDetail {
  return { id: 'conversation', mapping, current_node };
}

describe('tool results in a recovery snapshot', () => {
  const { ASSISTANT, TOOL, USER } = OpenAIMessageRole;
  const { STREAMING, SUCCESS, FAILED } = MessageStatus;
  const call = message('call', ASSISTANT, STREAMING);
  const result = {
    status: 'success',
    operations: [{ name: 'refresh_resource', args: { resource_id: 'doc' } }],
  };
  const tool = message('tool', TOOL, SUCCESS, {
    parent_id: call.id,
    message: { role: TOOL, tool_call_id: 'edit' },
    attrs: { tool_call: result },
  });
  const answer = message('answer', ASSISTANT, SUCCESS, { parent_id: tool.id });

  function page(...rows: MessageDetail[]) {
    return conversation(
      Object.fromEntries(rows.map(row => [row.id, row])),
      rows.at(-1)?.id ?? ''
    );
  }

  function recover(
    before: ConversationDetail,
    after: ConversationDetail,
    start = before
  ) {
    return mergeRecoverySnapshot(
      before,
      after,
      snapshotRevisions(before),
      recoveryAnchor(start)
    ).mapping;
  }

  it('marks new results across approval but skips history and siblings', () => {
    const decision = message('decision', USER, SUCCESS, {
      parent_id: call.id,
      attrs: {
        tool_call: { status: 'success', decisions: [{ type: 'approve' }] },
      },
    });
    const snapshot = page(
      { ...tool, id: 'old', parent_id: '' },
      { ...call, parent_id: 'old' },
      decision,
      { ...tool, parent_id: decision.id },
      { ...tool, id: 'sibling' },
      answer
    );
    const rows = recover(page(call), snapshot);
    expect(rows.tool.attrs?.tool_call).toEqual({
      ...result,
      in_streaming: true,
    });
    expect(rows.old.attrs?.tool_call?.in_streaming).toBeUndefined();
    expect(rows.sibling.attrs?.tool_call?.in_streaming).toBeUndefined();
    expect(snapshot.mapping.tool.attrs?.tool_call).toEqual(result);
  });

  it('marks a tool completed offline only if it was still running', () => {
    const pending = { ...tool, status: STREAMING, attrs: undefined };
    const snapshot = page(call, tool, answer);
    const rows = recover(page(call, pending), snapshot);
    expect(rows.tool.attrs?.tool_call?.in_streaming).toBe(true);
    for (const before of [
      page(),
      page(call, tool),
      page({ ...call, id: 'other' }),
    ])
      expect(
        recover(before, snapshot).tool.attrs?.tool_call?.in_streaming
      ).toBeUndefined();
  });

  it('recovers only a live background tool after a steer closed its message', () => {
    const query = message('query', USER, SUCCESS);
    const step = {
      ...call,
      parent_id: query.id,
      details_loaded: false,
      tool_call_summaries: [{ id: 'edit', name: 'edit_resource' }],
    };
    const running = {
      ...tool,
      attrs: { tool_call: { status: 'running', in_streaming: true } },
    };
    const steer = message('steer', USER, SUCCESS, {
      parent_id: tool.id,
      attrs: { turn_id: query.id },
    });
    const reply = { ...answer, parent_id: steer.id };
    const summary = {
      ...tool,
      details_loaded: false,
      attrs: { tool_call: { status: 'success' } },
    };
    const before = page(query, step, running, steer);
    const missing = (previous = before, user = steer) =>
      missingToolDetails(
        previous,
        page(query, step, summary, user, reply),
        recoveryAnchor(previous)
      );
    const beforeSteer = page(query, step, running);
    expect(isReplyComplete(beforeSteer)).toBe(false);
    expect(missing(beforeSteer)).toEqual(['tool', 'call']);
    expect(isReplyComplete(page(query, step, tool))).toBe(true);
    expect(missing()).toEqual(['tool', 'call']);
    expect(missing(before, { ...steer, attrs: undefined })).toEqual([
      'tool',
      'call',
    ]);
    expect(
      recover(before, page(query, step, tool, steer, reply)).tool.attrs
        ?.tool_call?.in_streaming
    ).toBe(true);

    const historical = { ...tool, attrs: { tool_call: { status: 'running' } } };
    expect(missing(page(query, step, historical, steer))).toEqual([]);
    expect(missing(page(query, step, tool, steer))).toEqual([]);
    expect(missing(page(query, step, steer))).toEqual([]);
    expect(missing(before, { ...steer, attrs: { turn_id: steer.id } })).toEqual(
      []
    );
  });

  it('recovers locally interrupted tools without retrying a real tool failure', () => {
    const summary = page(call, { ...tool, details_loaded: false }, answer);
    const interrupted = page(call, {
      ...tool,
      status: FAILED,
      attrs: { error_code: 'stream_interrupted' },
    });
    expect(
      missingToolDetails(interrupted, summary, recoveryAnchor(interrupted))
    ).toEqual(['tool']);
    expect(
      recover(interrupted, page(call, tool, answer)).tool.attrs?.tool_call
        ?.in_streaming
    ).toBe(true);
    const failed = page(call, { ...tool, status: FAILED });
    expect(
      recover(failed, page(call, tool, answer), page(call)).tool.attrs
        ?.tool_call?.in_streaming
    ).toBeUndefined();
  });

  it('loads arguments from the same turn even if an older turn reused the call id', () => {
    const summary = {
      ...call,
      details_loaded: false,
      tool_call_summaries: [{ id: 'edit', name: 'edit_resource' }],
    };
    const snapshot = page(
      { ...summary, id: 'old' },
      message('query', USER, SUCCESS, { parent_id: 'old' }),
      { ...summary, parent_id: 'query' },
      {
        ...tool,
        details_loaded: false,
        attrs: { tool_call: { status: 'success' } },
      },
      answer
    );
    const previous = page(call);
    expect(
      missingToolDetails(previous, snapshot, recoveryAnchor(previous))
    ).toEqual(['tool', 'call']);
  });

  it('requires the original request even if a resume advanced the leaf', () => {
    const request = message('request', USER, STREAMING, {
      attrs: { client_request_id: 'request' },
    });
    for (const id of ['request', 'other']) {
      const accepted = message('accepted', USER, SUCCESS, {
        attrs: { client_request_id: id },
      });
      const snapshot = page(
        accepted,
        { ...call, parent_id: accepted.id },
        tool,
        answer
      );
      const rows = recover(page(answer), snapshot, page(request));
      expect(Boolean(rows.tool.attrs?.tool_call?.in_streaming)).toBe(
        id === 'request'
      );
    }
  });

  it('keeps live operations and fallback arguments when the final summary omits them', () => {
    const edit = {
      id: 'edit',
      type: 'function' as const,
      function: { name: 'edit_file', arguments: '{"resource_id":"doc"}' },
    };
    const done = { ...call, status: SUCCESS };
    const live = { ...result, in_streaming: true };
    const before = page(
      { ...done, message: { role: ASSISTANT, tool_calls: [edit] } },
      { ...tool, attrs: { tool_call: live } },
      answer
    );
    const summary = message('tool', TOOL, SUCCESS, {
      parent_id: call.id,
      children: [answer.id],
    });
    const rows = recover(before, page(done, summary, answer));
    expect(rows.call.message.tool_calls).toEqual([edit]);
    expect(rows.tool.message.tool_call_id).toBe(edit.id);
    expect(rows.tool.attrs?.tool_call).toEqual(live);
    expect(rows.tool.children).toEqual([answer.id]);
  });

  it('skips other turns and unverified or unsuccessful tool results', () => {
    const next = message('next', USER, SUCCESS, { parent_id: call.id });
    for (const row of [
      { ...tool, parent_id: next.id },
      { ...tool, attrs: { tool_call: { status: 'success' } } },
      { ...tool, status: FAILED },
      { ...tool, attrs: { tool_call: { ...result, status: 'rejected' } } },
    ]) {
      const rows = recover(page(call), page(call, next, row, answer));
      expect(rows.tool.attrs?.tool_call?.in_streaming).toBeUndefined();
    }
  });
});

describe('chat stream recovery state', () => {
  it('recognizes a request the server never accepted', () => {
    const local = message(
      'request-1',
      OpenAIMessageRole.USER,
      MessageStatus.PENDING,
      {
        attrs: { client_request_id: 'request-1', pending_query: true },
      }
    );
    expect(isLocalRequestMessage(local)).toBe(true);
    expect(isLocalRequestMessage({ ...local, id: 'server-1' })).toBe(false);
  });

  it('reconciles unfinished replies and local-only requests', () => {
    const user = message(
      'user-1',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      {
        children: ['assistant-1'],
      }
    );
    const assistant = message(
      'assistant-1',
      OpenAIMessageRole.ASSISTANT,
      MessageStatus.STREAMING,
      { parent_id: 'user-1' }
    );
    const running = conversation(
      { 'user-1': user, 'assistant-1': assistant },
      'assistant-1'
    );
    expect(hasUnfinishedTurn(running)).toBe(true);
    expect(snapshotQuery(running)).toEqual({ branch_node_id: 'assistant-1' });
    expect(hasUnfinishedTurn(conversation({ 'user-1': user }, 'user-1'))).toBe(
      true
    );

    const finished = conversation(
      {
        'user-1': user,
        'assistant-1': { ...assistant, status: MessageStatus.SUCCESS },
      },
      'assistant-1'
    );
    expect(hasUnfinishedTurn(finished)).toBe(false);

    const local = message(
      'request-1',
      OpenAIMessageRole.USER,
      MessageStatus.PENDING,
      {
        parent_id: 'user-1',
        attrs: { client_request_id: 'request-1', pending_query: true },
      }
    );
    const pending = conversation(
      { 'user-1': user, 'request-1': local },
      'request-1'
    );
    expect(hasUnfinishedTurn(pending)).toBe(true);
    // A local-only message is unknown to the server, so read below its parent.
    expect(snapshotQuery(pending)).toEqual({ branch_node_id: 'user-1' });
  });

  it('reads the cursor from the branch on screen only', () => {
    const root = message(
      'root',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      {
        children: ['mine', 'other'],
      }
    );
    const mine = message(
      'mine',
      OpenAIMessageRole.ASSISTANT,
      MessageStatus.STREAMING,
      {
        parent_id: 'root',
        attrs: { stream_event_id: '1-4' },
      }
    );
    const other = message(
      'other',
      OpenAIMessageRole.ASSISTANT,
      MessageStatus.SUCCESS,
      {
        parent_id: 'root',
        attrs: { stream_event_id: '1-99' },
      }
    );
    expect(getBranchEventId(conversation({ root, mine, other }, 'mine'))).toBe(
      '1-4'
    );
    expect(
      resumeStreamCursor(conversation({ root, mine, other }, 'mine'))
    ).toBe('1-4');
    // A reply loaded from the server has no cursor; replaying from the start
    // would append its text again, so follow live events only.
    const loaded = conversation(
      { root, mine: { ...mine, attrs: undefined }, other },
      'mine'
    );
    expect(resumeStreamCursor(loaded)).toBe('$');
    expect(resumeStreamCursor(conversation({ root }, 'root'))).toBeUndefined();
  });

  it('replaces a local request with the accepted server message', () => {
    const parent = message(
      'parent',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      {
        children: ['request-1'],
      }
    );
    const local = message(
      'request-1',
      OpenAIMessageRole.USER,
      MessageStatus.PENDING,
      {
        parent_id: 'parent',
        attrs: { client_request_id: 'request-1', pending_query: true },
      }
    );
    const accepted = message(
      'server-1',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      {
        parent_id: 'parent',
        attrs: { client_request_id: 'request-1' },
      }
    );
    const adopted = adoptAcceptedRequest(
      conversation(
        { parent, 'request-1': local, 'server-1': accepted },
        'server-1'
      ),
      'request-1'
    );
    expect(adopted.mapping['request-1']).toBeUndefined();
    expect(adopted.mapping['parent'].children).toEqual(['server-1']);
  });

  it('keeps the view on a live node after adopting a request', () => {
    const parent = message(
      'parent',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      { children: ['request-1'] }
    );
    const local = message(
      'request-1',
      OpenAIMessageRole.USER,
      MessageStatus.PENDING,
      {
        parent_id: 'parent',
        attrs: { client_request_id: 'request-1', pending_query: true },
      }
    );
    const accepted = message(
      'server-1',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      { parent_id: 'parent', attrs: { client_request_id: 'request-1' } }
    );
    const adopted = adoptAcceptedRequest(
      conversation(
        { parent, 'request-1': local, 'server-1': accepted },
        'request-1'
      ),
      'request-1'
    );
    expect(adopted.current_node).toBe('server-1');
  });

  it('matches an accepted request without a client request id by parent and text', () => {
    const parent = message(
      'parent',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      {
        children: ['request-1'],
      }
    );
    const local = message(
      'request-1',
      OpenAIMessageRole.USER,
      MessageStatus.PENDING,
      {
        parent_id: 'parent',
        attrs: { client_request_id: 'request-1', pending_query: true },
      }
    );
    local.message.content = 'hello';
    local.created_at = '2026-11-04T02:00:00Z';
    const accepted = message(
      'server-1',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      {
        parent_id: 'parent',
      }
    );
    accepted.message.content = 'hello';
    accepted.created_at = '2026-11-04T02:00:01Z';
    const adopted = adoptAcceptedRequest(
      conversation(
        { parent, 'request-1': local, 'server-1': accepted },
        'server-1'
      ),
      'request-1'
    );
    expect(adopted.mapping['request-1']).toBeUndefined();
    expect(adopted.mapping['parent'].children).toEqual(['server-1']);
  });

  it('plans an assistant placeholder for an interrupted question', () => {
    const user = message(
      'user-1',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS
    );
    expect(
      interruptionPlan(conversation({ 'user-1': user }, 'user-1'))
    ).toEqual({ assistantParentId: 'user-1' });

    const assistant = message(
      'assistant-1',
      OpenAIMessageRole.ASSISTANT,
      MessageStatus.STREAMING,
      { parent_id: 'user-1' }
    );
    expect(
      interruptionPlan(
        conversation(
          { 'user-1': user, 'assistant-1': assistant },
          'assistant-1'
        )
      )
    ).toEqual({ messageId: 'assistant-1' });

    expect(
      interruptionPlan(
        conversation(
          {
            'user-1': user,
            'assistant-1': { ...assistant, status: MessageStatus.SUCCESS },
          },
          'assistant-1'
        )
      )
    ).toBeUndefined();
  });

  it('never treats a question without a reply as complete', () => {
    const user = message(
      'user-1',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS
    );
    expect(isReplyComplete(conversation({ 'user-1': user }, 'user-1'))).toBe(
      false
    );
    expect(isReplyComplete(conversation({}, ''))).toBe(true);
  });
  it('does not reuse a previous turn cursor after the server resets its sequence', () => {
    const previous = message(
      'old-answer',
      OpenAIMessageRole.ASSISTANT,
      MessageStatus.SUCCESS,
      { attrs: { stream_event_id: '1-900' } }
    );
    const pending = message(
      'new-request',
      OpenAIMessageRole.USER,
      MessageStatus.PENDING,
      { parent_id: previous.id, attrs: { client_request_id: 'new-request' } }
    );
    const state = conversation(
      { [previous.id]: previous, [pending.id]: pending },
      pending.id
    );
    expect(resumeStreamCursor(state)).toBeUndefined();
  });
  it('does not adopt an older identical sibling as proof of request delivery', () => {
    const local = message(
      'request',
      OpenAIMessageRole.USER,
      MessageStatus.PENDING,
      {
        parent_id: 'parent',
        created_at: '2026-11-04T02:00:00Z',
        attrs: { client_request_id: 'request' },
        message: { role: OpenAIMessageRole.USER, content: 'hello' },
      }
    );
    const older = message(
      'older',
      OpenAIMessageRole.USER,
      MessageStatus.SUCCESS,
      {
        parent_id: 'parent',
        created_at: '2026-11-04T01:00:00Z',
        message: { role: OpenAIMessageRole.USER, content: 'hello' },
      }
    );
    expect(
      findAcceptedRequest(
        conversation({ request: local, older }, local.id),
        local
      )
    ).toBeUndefined();
  });
});
