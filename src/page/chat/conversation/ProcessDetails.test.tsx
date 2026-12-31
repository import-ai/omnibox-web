/** @jest-environment jsdom */

import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { ConversationExecutionsProvider } from '@/page/localRuntime/ConversationExecutions';
import { type LocalExecution, runtimeApi } from '@/page/localRuntime/runtime';
import { ShareChatOnlyProvider } from '@/page/share/ShareChatOnlyContext';

import type { MessageOperator } from '../core/messageOperator';
import { MessageStatus, OpenAIMessageRole } from '../core/types/chatResponse';
import type { MessageDetail } from '../core/types/conversation';
import { Messages } from '../messages';
import { MessageDetailsContext } from './MessageDetailsContext';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
const mockFire = jest.fn();
jest.mock('@/hooks/useApp', () => ({
  __esModule: true,
  default: () => ({ fire: mockFire }),
}));
jest.mock('@/page/chat/components/ToolCallArgs', () => ({
  ToolCallArgs: () => null,
}));
jest.mock('@/page/chat/ChatRouteParamsContext', () => ({}));
jest.mock('@/page/chat/components/ChatResourceLink', () => ({}));
jest.mock('@/lib/request', () => ({ http: {} }));
jest.mock('@/page/user/util', () => ({}));
jest.mock('@/page/localRuntime/runtime', () => ({
  ...jest.requireActual('@/page/localRuntime/runtime'),
  useRuntimeUserId: () => 'user',
  useLocalDevices: () => ({ devices: [{ id: 'device', name: 'Mac' }] }),
  useCurrentDeviceId: () => 'device',
  runtimeApi: { executions: jest.fn(), events: jest.fn(), decide: jest.fn() },
}));
jest.mock('../messages/citations/CitationMarkdown', () => ({
  CitationMarkdown: () => <p>Final answer</p>,
}));
jest.mock('../messages/role/ToolMessage', () => ({ ToolMessage: () => null }));
jest.mock('../messages/role/UserMessage', () => ({ UserMessage: () => null }));
jest.mock('../share/ConversationShareMessageRow', () => ({
  ConversationShareMessageRow: () => null,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

test('an expanded history process opens both detail panels and resets them on reopening', async () => {
  const process: MessageDetail = {
    id: 'process',
    clientKey: 1,
    children: [],
    parent_id: '',
    status: MessageStatus.SUCCESS,
    details_loaded: true,
    has_reasoning: true,
    tool_call_summaries: [{ id: 'call-1', name: 'read_resource' }],
    message: {
      role: OpenAIMessageRole.ASSISTANT,
      reasoning_content: 'Reasoning details',
    },
  };
  const answer: MessageDetail = {
    id: 'answer',
    clientKey: 2,
    children: [],
    parent_id: process.id,
    status: MessageStatus.SUCCESS,
    message: { role: OpenAIMessageRole.ASSISTANT, content: 'Final answer' },
  };
  const messageOperator = {
    getParent: () => undefined,
    getSiblings: () => [],
  } as unknown as MessageOperator;
  const load = jest
    .fn()
    .mockRejectedValueOnce(new Error('Detail request failed'))
    .mockResolvedValue({ process });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    act(() => {
      root.render(
        <MessageDetailsContext.Provider value={load}>
          <Messages
            isGenerating={false}
            conversation={{ id: 'chat', mapping: { process, answer } }}
            messages={[process, answer]}
            messageOperator={messageOperator}
            onRegenerate={() => {}}
            onEdit={() => {}}
          />
        </MessageDetailsContext.Provider>
      );
    });

    const details = container.querySelector('details')!;
    const summary = details.querySelector('summary')!;
    const toggleProcess = () =>
      act(async () => {
        summary.click();
        await new Promise(resolve => setTimeout(resolve, 0));
      });
    const openPanelNames = () =>
      [...details.querySelectorAll('button[aria-expanded="true"]')].map(
        button => button.textContent?.trim()
      );

    expect(load).not.toHaveBeenCalled();
    await toggleProcess();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(['process']);
    const retry = details.querySelector('button')!;
    expect(retry.textContent).toBe('chat.history.retry_details');

    await act(async () => retry.click());
    expect(openPanelNames()).toEqual([
      'chat.tools.reasoning',
      'chat.tools.tool_calls',
    ]);
    expect(details.textContent).toContain('Reasoning details');
    expect(details.textContent).toContain('read_resource');
    expect(load).toHaveBeenCalledTimes(2);

    const reasoning = details.querySelector<HTMLButtonElement>(
      'button[aria-expanded="true"]'
    )!;
    act(() => reasoning.click());
    expect(reasoning.getAttribute('aria-expanded')).toBe('false');
    expect(openPanelNames()).toEqual(['chat.tools.tool_calls']);

    await toggleProcess();
    expect(openPanelNames()).toHaveLength(0);
    await toggleProcess();
    expect(openPanelNames()).toHaveLength(2);
    expect(load).toHaveBeenCalledTimes(3);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

describe('tool calls in a collapsed turn', () => {
  const pending: LocalExecution = {
    id: 'exec',
    tool_call_id: 'call',
    device_id: 'device',
    namespace_id: 'space',
    conversation_id: 'chat',
    status: 'awaiting_approval',
    command: 'ls -la',
    cwd: '/work',
    timeout_seconds: 30,
    created_at: '2026-12-29T00:00:00Z',
    approved_at: null,
    approval_expires_at: null,
    started_at: null,
    finished_at: null,
    exit_code: null,
    approvals: [],
  };
  const assistant: MessageDetail = {
    id: 'step',
    clientKey: 2,
    parent_id: 'query',
    children: [],
    status: MessageStatus.SUCCESS,
    attrs: { answer_phase: 'process' },
    message: {
      role: OpenAIMessageRole.ASSISTANT,
      reasoning_content: 'Internal step',
      tool_calls: [
        {
          id: 'call',
          type: 'function',
          function: { name: 'execute_local_command', arguments: '{}' },
        },
      ],
    },
  };
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const load = jest.fn();
  const list = jest.mocked(runtimeApi.executions);
  const decide = jest.mocked(runtimeApi.decide);
  const buttons = (key: string) =>
    [...container.querySelectorAll('button')].filter(
      b => b.textContent === 'local_runtime.' + key
    );
  function render(
    step = assistant,
    conversationId = 'chat',
    extra: MessageDetail[] = [],
    { generating = false, selecting = false, chatOnly = false } = {}
  ) {
    return act(async () =>
      root.render(
        <ConversationExecutionsProvider conversationId={conversationId}>
          <ShareChatOnlyProvider chatOnly={chatOnly}>
            <MessageDetailsContext.Provider value={load}>
              <Messages
                isGenerating={generating}
                shareSelection={
                  selecting
                    ? {
                        isSelecting: true,
                        messageGroupIds: new Map(),
                        selectedGroupIds: new Set(),
                        onToggleGroup: jest.fn(),
                      }
                    : undefined
                }
                conversation={{ id: conversationId, mapping: { step } }}
                messages={[step, ...extra]}
                messageOperator={
                  {
                    getParent: () => undefined,
                    getSiblings: () => [],
                  } as unknown as MessageOperator
                }
                onRegenerate={() => {}}
                onEdit={() => {}}
              />
            </MessageDetailsContext.Provider>
          </ShareChatOnlyProvider>
        </ConversationExecutionsProvider>
      )
    );
  }
  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
    pending.approval_expires_at = new Date(Date.now() + 60000).toISOString();
    list.mockResolvedValue({ items: [pending], total: 1 });
    jest.mocked(runtimeApi.events).mockResolvedValue([]);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  // A steer closes the tool message before its background command finishes.
  const backgroundTool: MessageDetail = {
    id: 'tool',
    clientKey: 3,
    parent_id: assistant.id,
    children: ['follow-up'],
    status: MessageStatus.SUCCESS,
    attrs: { tool_call: { status: 'running' } },
    message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'call' },
  };
  const followUp: MessageDetail = {
    id: 'follow-up',
    clientKey: 4,
    parent_id: backgroundTool.id,
    children: [],
    status: MessageStatus.SUCCESS,
    message: { role: OpenAIMessageRole.USER, content: 'One more thing' },
  };

  it('does not dispatch resource events when opening or reopening a tool result', async () => {
    const step: MessageDetail = {
      ...assistant,
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        tool_calls: [
          {
            id: 'call',
            type: 'function',
            function: { name: 'mkdir', arguments: '{}' },
          },
        ],
      },
    };
    await render(step, 'chat', [
      {
        ...backgroundTool,
        attrs: {
          tool_call: {
            status: 'success',
            in_streaming: true,
            operations: [
              {
                name: 'refresh_resource_children',
                args: { resource_id: 'parent' },
              },
            ],
          },
        },
      },
    ]);
    const details = container.querySelector('details')!;
    for (const open of [true, false, true]) {
      await act(async () => {
        details.open = open;
        details.dispatchEvent(new Event('toggle'));
      });
    }
    expect(details.textContent).toContain('mkdir');
    expect(mockFire).not.toHaveBeenCalledWith(
      'refresh_resource_children',
      'parent'
    );
  });

  it.each(['approve', 'reject'])(
    'keeps a single %s action across tool EOS, steering and toggling details',
    async decision => {
      await render();
      expect(buttons('approve')).toHaveLength(1);
      await render(assistant, 'chat', [backgroundTool]);
      expect(buttons('approve')).toHaveLength(1);
      await render(assistant, 'chat', [backgroundTool, followUp]);
      const details = container.querySelector('details')!;
      expect(details.open).toBe(false);
      expect(container.textContent).toContain(pending.command);
      expect(buttons('reject')).toHaveLength(1);
      for (const open of [true, false]) {
        await act(async () => {
          details.open = open;
          details.dispatchEvent(new Event('toggle'));
        });
        expect(buttons('approve')).toHaveLength(1);
        expect(buttons('reject')).toHaveLength(1);
        expect(buttons(decision)[0].closest('details')).toBeNull();
      }
      await act(async () => buttons(decision)[0].click());
      expect(decide).toHaveBeenCalledTimes(1);
      expect(decide).toHaveBeenCalledWith(pending.id, decision);
      expect(buttons('approve')).toHaveLength(0);
      expect(buttons('reject')).toHaveLength(0);
    }
  );

  it('finds a late approval on an answer without a reasoning or tool row', async () => {
    list.mockResolvedValue({ items: [], total: 0 });
    await render({
      ...assistant,
      attrs: { answer_phase: 'answer' },
      message: { ...assistant.message, reasoning_content: undefined },
    });
    expect(buttons('approve')).toHaveLength(0);
    list.mockResolvedValue({ items: [pending], total: 1 });
    await act(async () => jest.advanceTimersByTime(2000));
    expect(buttons('approve')).toHaveLength(1);
    expect(buttons('reject')).toHaveLength(1);
  });

  it('does not keep polling incomplete history with no execution', async () => {
    list.mockResolvedValue({ items: [], total: 0 });
    await render(assistant, 'chat', [followUp]);
    list.mockClear();
    await act(async () => jest.advanceTimersByTime(6000));
    expect(list).not.toHaveBeenCalled();
    expect(buttons('approve')).toHaveLength(0);
  });

  it('finds a late background approval and removes it when decided elsewhere', async () => {
    list.mockResolvedValue({ items: [], total: 0 });
    await render(assistant, 'chat', [backgroundTool, followUp]);
    expect(buttons('approve')).toHaveLength(0);
    list.mockResolvedValue({ items: [pending], total: 1 });
    await act(async () => jest.advanceTimersByTime(2000));
    expect(buttons('approve')).toHaveLength(1);
    expect(load).not.toHaveBeenCalled();
    list.mockResolvedValue({
      items: [{ ...pending, status: 'approved' }],
      total: 1,
    });
    await act(async () => jest.advanceTimersByTime(2000));
    expect(buttons('approve')).toHaveLength(0);
    expect(buttons('reject')).toHaveLength(0);
    expect(decide).not.toHaveBeenCalled();
  });

  it.each([MessageStatus.SUCCESS, MessageStatus.STOPPED])(
    'does not revive or poll a %s tool in an earlier turn',
    async status => {
      const result = {
        ...backgroundTool,
        status,
        attrs: { tool_call: { status } },
      };
      await render(assistant, 'chat', [result, followUp]);
      expect(buttons('approve')).toHaveLength(0);
      list.mockClear();
      await act(async () => jest.advanceTimersByTime(6000));
      expect(list).not.toHaveBeenCalled();
    }
  );

  it('keeps one decision in flight across rapid clicks and selection changes', async () => {
    let finish!: () => void;
    decide.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    await render();
    await act(async () => {
      buttons('reject')[0].click();
      buttons('approve')[0].click();
    });
    expect(decide).toHaveBeenCalledTimes(1);
    expect(decide).toHaveBeenCalledWith(pending.id, 'reject');
    await render(assistant, 'chat', [], { selecting: true });
    await render();
    expect(buttons('approve')[0].disabled).toBe(true);
    expect(buttons('reject')[0].disabled).toBe(true);
    await act(async () => finish());
    // The next poll may still have the old awaiting_approval snapshot.
    await render(assistant, 'chat', [], { selecting: true });
    await render();
    expect(buttons('approve')).toHaveLength(0);
    expect(buttons('reject')).toHaveLength(0);
  });

  it('discovers late approvals without loading process details and renders only one decision', async () => {
    list.mockResolvedValue({ items: [], total: 0 });
    await render(assistant, 'chat', [], { generating: true });
    expect(container.querySelector('summary')?.textContent).toContain(
      'chat.messages.process.running'
    );
    expect(buttons('approve')).toHaveLength(0);
    list.mockResolvedValue({ items: [pending], total: 1 });
    await act(async () => jest.advanceTimersByTime(2000));
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Internal step');
    expect(container.textContent).toContain('ls -la');
    expect(container.textContent).toContain('/work');
    expect(container.textContent).toContain('Mac');
    expect(runtimeApi.events).not.toHaveBeenCalled();
    expect(buttons('approve')).toHaveLength(1);
    expect(buttons('reject')).toHaveLength(1);
    await act(async () => {
      details.open = true;
      details.dispatchEvent(new Event('toggle'));
    });
    expect(details.textContent).toContain('Internal step');
    expect(buttons('approve')).toHaveLength(1);
    expect(buttons('approve')[0].closest('details')).toBeNull();
    await act(async () => buttons('approve')[0].click());
    expect(decide).toHaveBeenCalledWith('exec', 'approve');
    expect(buttons('approve')).toHaveLength(0);
  });

  it('matches summary-only calls independently and allows retry after a failed decision', async () => {
    list.mockResolvedValue({
      items: [
        pending,
        { ...pending, id: 'other', tool_call_id: 'second', command: 'pwd' },
        {
          ...pending,
          id: 'foreign',
          tool_call_id: 'foreign',
          conversation_id: 'other',
        },
      ],
      total: 3,
    });
    await render({
      ...assistant,
      details_loaded: false,
      message: { role: OpenAIMessageRole.ASSISTANT },
      tool_call_summaries: ['call', 'second', 'foreign'].map(id => ({
        id,
        name: 'execute_local_command',
      })),
    });
    expect(buttons('reject')).toHaveLength(2);
    expect(load).not.toHaveBeenCalled();
    decide.mockRejectedValueOnce(new Error('Try again'));
    await act(async () => buttons('reject')[1].click());
    expect(container.querySelector('[role=alert]')?.textContent).toContain(
      'Try again'
    );
    expect(buttons('reject')[1].disabled).toBe(false);
    let finish!: () => void;
    decide.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    await act(async () => buttons('reject')[1].click());
    expect(buttons('approve')[1].disabled).toBe(true);
    expect(buttons('reject')[1].disabled).toBe(true);
    expect(buttons('approve')[0].disabled).toBe(false);
    await act(async () => finish());
    expect(decide).toHaveBeenLastCalledWith('other', 'reject');
    expect(buttons('approve')).toHaveLength(1);
    expect(container.textContent).not.toContain('pwd');
  });

  it('expires approvals without waiting for a poll and ignores stale rows after stop', async () => {
    list.mockResolvedValue({
      items: [
        {
          ...pending,
          approval_expires_at: new Date(Date.now() + 500).toISOString(),
        },
      ],
      total: 1,
    });
    await render();
    expect(buttons('approve')).toHaveLength(1);
    await act(async () => jest.advanceTimersByTime(501));
    expect(container.textContent).not.toContain('ls -la');
    list.mockResolvedValue({ items: [pending], total: 1 });
    await act(async () => jest.advanceTimersByTime(2000));
    expect(buttons('approve')).toHaveLength(1);
    await render({ ...assistant, status: MessageStatus.STOPPED });
    expect(buttons('approve')).toHaveLength(0);
    expect(decide).not.toHaveBeenCalled();
  });

  it.each([null, 'invalid'])(
    'requires a valid approval deadline (%s)',
    async deadline => {
      list.mockResolvedValue({
        items: [{ ...pending, approval_expires_at: deadline }],
        total: 1,
      });
      await render();
      expect(buttons('approve')).toHaveLength(0);
      expect(buttons('reject')).toHaveLength(0);
    }
  );

  it.each([{ selecting: true }, { chatOnly: true }])(
    'hides approvals in share mode %j',
    async mode => {
      await render(assistant, 'chat', [], mode);
      expect(container.textContent).not.toContain('ls -la');
      expect(buttons('approve')).toHaveLength(0);
      await render();
      expect(buttons('approve')).toHaveLength(1);
    }
  );

  it('keeps ordinary execution hidden and stops polling after completion', async () => {
    list.mockResolvedValue({
      items: [{ ...pending, status: 'running' }],
      total: 1,
    });
    await render();
    expect(container.textContent).not.toContain('ls -la');
    list.mockResolvedValue({
      items: [{ ...pending, status: 'succeeded' }],
      total: 1,
    });
    await act(async () => jest.advanceTimersByTime(2000));
    list.mockClear();
    await act(async () => jest.advanceTimersByTime(6000));
    expect(list).not.toHaveBeenCalled();
    expect(runtimeApi.events).not.toHaveBeenCalled();
    expect(buttons('approve')).toHaveLength(0);
  });

  it('drops approvals on conversation changes and when a tool result arrives', async () => {
    await render();
    expect(buttons('approve')).toHaveLength(1);
    await render(assistant, 'other');
    expect(buttons('approve')).toHaveLength(0);
    await render(assistant, 'chat', [
      {
        ...assistant,
        id: 'result',
        clientKey: 3,
        parent_id: assistant.id,
        message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'call' },
      },
    ]);
    expect(buttons('approve')).toHaveLength(0);
    expect(decide).not.toHaveBeenCalled();
  });
});
