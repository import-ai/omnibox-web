/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "node-addons"]}
 */

import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';

import type { MessageOperator } from '../core/messageOperator';
import type { Citation } from '../core/types/chatResponse';
import { MessageStatus, OpenAIMessageRole } from '../core/types/chatResponse';
import type {
  ConversationDetail,
  MessageAttrs,
  MessageDetail,
} from '../core/types/conversation';
import { Messages } from './index';
const mockVisible = jest.fn();
jest.mock('@/lib/VisibleChatError', () => ({
  VisibleChatError: ({ data }: { data: { text: string } }) => {
    mockVisible(data);
    return data.text;
  },
}));
let mockLanguage = 'en';
let mockChatOnly = false;
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values: Record<string, string | number> = {}) => {
      if (!key.startsWith('chat.messages.process.')) return key;
      const locale = require(`@/i18n/locales/${mockLanguage}.json`);
      const value = key
        .split('.')
        .reduce((item: any, part) => item?.[part], locale);
      return typeof value === 'string'
        ? value.replace(/{{(\w+)}}/g, (_, name) => String(values[name]))
        : key;
    },
  }),
}));
jest.mock('@/page/share/ShareChatOnlyContext', () => ({
  useShareChatOnly: () => mockChatOnly,
}));
jest.mock('@/page/chat/messages/role/AssistantMessage', () => ({
  AssistantMessage: ({
    citations,
    message,
    stoppedAnswer,
    suppressProcessUi,
  }: {
    citations: Citation[];
    message: MessageDetail;
    stoppedAnswer?: boolean;
    suppressProcessUi?: boolean;
  }) => (
    <>
      <output>{JSON.stringify(citations)}</output>
      <i data-body={message.message.content ?? ''} />
      <i data-reasoning={message.message.reasoning_content ?? ''} />
      {suppressProcessUi ? <i data-suppress="true" /> : null}
      {stoppedAnswer ? <i data-stopped-answer="true" /> : null}
    </>
  ),
}));
jest.mock('@/page/chat/messages/role/ToolMessage', () => ({
  ToolMessage: ({ message }: { message: MessageDetail }) => (
    <i
      data-tool-body={message.message.content ?? ''}
      data-tool-citations={(message.attrs?.citations ?? [])
        .map(citation => citation.id)
        .join(',')}
    />
  ),
}));
jest.mock('@/page/chat/messages/role/UserMessage', () => ({
  UserMessage: () => null,
}));
jest.mock('@/page/chat/share/ConversationShareMessageRow', () => ({
  ConversationShareMessageRow: ({ children }: { children: React.ReactNode }) =>
    children,
}));
const node = (
  id: string,
  extra: Partial<MessageDetail> = {}
): MessageDetail => ({
  id,
  clientKey: 1,
  children: [],
  parent_id: '',
  status: MessageStatus.SUCCESS,
  message: { role: OpenAIMessageRole.ASSISTANT, content: 'answer' },
  ...extra,
});

test('streamed citations remain visible after paginated bootstrap', () => {
  const citation = {
    id: 'C1',
    title: 'source',
    link: 'https://example.com',
    snippet: 'full',
  };
  const tool = node('tool', {
    message: { role: OpenAIMessageRole.TOOL },
    attrs: { citations: [citation] },
  });
  const answer = node('answer', {
    status: MessageStatus.STREAMING,
    message: { role: OpenAIMessageRole.ASSISTANT, content: 'answer [[1]]' },
  });
  const conversation: ConversationDetail = {
    id: 'c',
    citations: [],
    current_node: 'answer',
    mapping: { tool, answer },
  };
  const html = renderToStaticMarkup(
    <Messages
      isGenerating={false}
      conversation={conversation}
      messages={[tool, answer]}
      messageOperator={
        { getParent: () => undefined } as unknown as MessageOperator
      }
      onEdit={() => {}}
      onRegenerate={() => {}}
    />
  );
  expect(html).toContain('C1');
});

test.each([
  ['Software caused connection abort', undefined, 'connection_interrupted'],
  ['provider detail', undefined, 'unknown'],
  ['', 'CONVERSATION_BUSY', 'busy'],
  [undefined, undefined, 'unknown'],
])(
  'localizes failed message %s without rendering its raw details',
  (message, code, key) => {
    const failed = node('failed', {
      status: MessageStatus.FAILED,
      attrs: { error_message: message, error_code: code },
    });
    const html = renderToStaticMarkup(
      <Messages
        isGenerating={false}
        conversation={{ id: 'c', mapping: { failed } }}
        messages={[failed]}
        messageOperator={
          { getParent: () => undefined } as unknown as MessageOperator
        }
        onEdit={() => {}}
        onRegenerate={() => {}}
      />
    );
    expect(html).toContain(`chat.errors.${key}`);
    if (message) expect(html).not.toContain(message);
  }
);

const timing = (extra: Record<string, unknown> = {}) => ({
  version: 1,
  answer_id: 'first-assistant',
  run_id: 'run-1',
  status: 'complete',
  started_at: '2026-11-09T00:00:00.000Z',
  completed_at: '2026-11-09T00:10:00.000Z',
  duration_ms: 68000,
  ...extra,
});

function timedAnswer(
  extra: Record<string, unknown> = {},
  overrides: Partial<MessageDetail> = {}
) {
  return node('answer', {
    message: {
      role: OpenAIMessageRole.ASSISTANT,
      content: 'answer',
      reasoning_content: 'reasoning',
    },
    attrs: { answer_timing: timing(extra) } as unknown as MessageAttrs,
    ...overrides,
  });
}

function renderAnswer(messages: MessageDetail[], isGenerating = false) {
  return renderToStaticMarkup(
    <Messages
      isGenerating={isGenerating}
      conversation={{
        id: 'c',
        mapping: Object.fromEntries(
          messages.map(message => [message.id, message])
        ),
      }}
      messages={messages}
      messageOperator={
        { getParent: () => undefined } as unknown as MessageOperator
      }
      onEdit={() => {}}
      onRegenerate={() => {}}
    />
  );
}

afterEach(() => {
  mockLanguage = 'en';
  mockChatOnly = false;
});

test('reuses the closed process disclosure above a single reasoning answer', () => {
  const html = renderAnswer([timedAnswer()]);
  expect(html).toContain('1m 8s');
  expect(html.indexOf('<summary')).toBeLessThan(html.indexOf('<output>'));
  expect(html).not.toContain('Response time');
  expect(html).not.toContain('回答耗时');
});

test('shows the same top-level summary for lazy reasoning history without loading details', () => {
  const html = renderAnswer([
    timedAnswer(
      {},
      {
        details_loaded: false,
        has_reasoning: true,
        message: { role: OpenAIMessageRole.ASSISTANT, content: 'answer' },
      }
    ),
  ]);
  expect(html).toContain('1m 8s');
});

test('uses one answer summary for multiple tool steps and final reasoning', () => {
  const html = renderAnswer([
    node('tool-1', {
      created_at: '2026-11-09T00:00:00Z',
      message: { role: OpenAIMessageRole.TOOL },
      attrs: {
        answer_timing: timing({ duration_ms: 1000 }),
      } as unknown as MessageAttrs,
    }),
    node('tool-2', { message: { role: OpenAIMessageRole.TOOL } }),
    timedAnswer({}, { created_at: '2026-11-09T00:30:00Z' }),
  ]);
  expect(html).toContain('1m 8s');
  expect(html.match(/<summary/g)).toHaveLength(1);
  expect(html.indexOf('<summary')).toBeLessThan(html.indexOf('<output>'));
  expect(html).not.toContain('Response time');
  expect(html).not.toContain('回答耗时');
});

test.each([
  ['en', 'Less than 1 second'],
  ['zh', '不足 1 秒'],
])('localizes positive subsecond durations in %s', (language, expected) => {
  mockLanguage = language;
  expect(renderAnswer([timedAnswer({ duration_ms: 50 })])).toContain(expected);
});

test.each([
  undefined,
  {},
  { duration_ms: undefined },
  { duration_ms: 0 },
  { duration_ms: -1 },
  { duration_ms: NaN },
  { duration_ms: Infinity },
  { duration_ms: Number.MAX_SAFE_INTEGER + 1 },
  { duration_ms: '68000' },
  { duration_ms: 0.5 },
  { version: 2 },
  { answer_id: '' },
  { run_id: ' ' },
  { started_at: 'invalid' },
  { completed_at: undefined },
  { completed_at: 'invalid' },
  { completed_at: '2026-11-08T00:00:00Z' },
  { status: 'running' },
  { status: 'paused' },
])('shows unavailable for missing or invalid final timing %#', invalid => {
  const answer =
    invalid === undefined
      ? timedAnswer({}, { attrs: undefined })
      : invalid && Object.keys(invalid).length === 0
        ? timedAnswer(
            {},
            { attrs: { answer_timing: {} } as unknown as MessageAttrs }
          )
        : timedAnswer(invalid);
  expect(renderAnswer([answer])).toContain('Process details');
});

test('preserves the original legacy multi-step duration without using updated_at', () => {
  const html = renderAnswer([
    node('tool', {
      created_at: '2026-11-09T00:00:00Z',
      message: { role: OpenAIMessageRole.TOOL },
    }),
    timedAnswer(
      {},
      {
        attrs: undefined,
        created_at: '2026-11-09T00:01:08Z',
        updated_at: '2026-11-09T00:30:00Z',
      }
    ),
  ]);
  expect(html).toContain('1m 8s');
  expect(html).not.toContain('Duration unavailable');
});

test.each([
  MessageStatus.STOPPED,
  MessageStatus.FAILED,
  MessageStatus.STREAMING,
  MessageStatus.PENDING,
])('does not show completed-answer time for %s messages', status => {
  const html = renderAnswer([timedAnswer({}, { status })]);
  expect(html).not.toContain('Response time');
  if (status !== MessageStatus.STOPPED)
    expect(html).not.toContain('Process details');
});

test('preserves stopped process folding without claiming a completed duration', () => {
  const html = renderAnswer([
    node('tool', { message: { role: OpenAIMessageRole.TOOL } }),
    timedAnswer({}, { status: MessageStatus.STOPPED }),
  ]);
  expect(html).toContain('Stopped');
  expect(html).not.toContain('Response time');
});

test('leaves an ordinary single answer unchanged even if timing exists', () => {
  expect(
    renderAnswer([
      timedAnswer(
        {},
        {
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'answer' },
        }
      ),
    ])
  ).not.toContain('Response time');
});

test('renders each selected branch using its own answer timing', () => {
  const first = timedAnswer({ answer_id: 'a', duration_ms: 2000 });
  const second = timedAnswer({
    answer_id: 'b',
    run_id: 'run-2',
    duration_ms: 9000,
  });
  expect(renderAnswer([first])).toContain('2s');
  expect(renderAnswer([second])).toContain('9s');
});

test('formats hours, minutes and seconds from active time despite a longer wall time', () => {
  const html = renderAnswer([
    timedAnswer({ duration_ms: 3661000, completed_at: '2026-11-09T02:00:00Z' }),
  ]);
  expect(html).toContain('1h 1m 1s');
});

test('localizes unavailable timing without inventing zero seconds', () => {
  mockLanguage = 'zh';
  expect(renderAnswer([timedAnswer({}, { attrs: undefined })])).toContain(
    '处理过程'
  );
});

test('does not show time on an earlier successful message in a stopped turn', () => {
  const answer = timedAnswer();
  answer.attrs!.turn_status = 'stopped';
  expect(renderAnswer([answer])).not.toContain('Response time');
});

test('preserves the same duration summary on a chat-only share', () => {
  mockChatOnly = true;
  expect(renderAnswer([timedAnswer()])).toContain('1m 8s');
});

test.each(['stopped', 'failed'])(
  'does not show a completion summary for %s timing before terminal message status arrives',
  status => {
    expect(
      renderAnswer([timedAnswer({ status, duration_ms: undefined })])
    ).not.toContain('Response time');
  }
);

test('single reasoning uses the original disclosure and only one final answer anchor', () => {
  const html = renderAnswer([timedAnswer()]);
  expect(html).toContain('<details');
  expect(html).toContain('<summary');
  expect(html.match(/id="message-answer"/g)).toHaveLength(1);
  expect(html.match(/<output>/g)).toHaveLength(1);
  expect(html).not.toContain('Response time');
});

test('does not disguise malformed new timing as legacy timing', () => {
  const html = renderAnswer([
    node('tool', {
      created_at: '2026-11-09T00:00:00Z',
      message: { role: OpenAIMessageRole.TOOL },
    }),
    timedAnswer({ run_id: '' }, { created_at: '2026-11-09T00:00:19Z' }),
  ]);
  expect(html).toContain('Process details');
  expect(html).not.toContain('19s');
});

describe('stopped answer disclosure', () => {
  test.each([
    ['thinking', '', 'partial thought'],
    ['body', 'partial body', 'partial thought'],
    ['empty', '', ''],
    ['body without reasoning', 'partial body', ''],
  ])(
    'shows stopped for %s without a completion duration',
    (_phase, content, reasoning) => {
      const source = timedAnswer(
        { status: 'stopped', duration_ms: undefined },
        {
          status: MessageStatus.STOPPED,
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            content,
            reasoning_content: reasoning,
          },
        }
      );
      const html = renderAnswer([source]);
      expect(html).toContain('Stopped');
      expect(html.match(/<summary/g)).toHaveLength(1);
      expect(html).not.toContain('Process details');
      expect(html).not.toContain('1m 8s');
      expect(html).not.toContain('Response time');
      expect(html.match(/<output>/g)).toHaveLength(1);
      expect(html.match(/id="message-answer"/g)).toHaveLength(1);
      expect(renderAnswer([JSON.parse(JSON.stringify(source))])).toBe(html);
    }
  );
  test.each(['en', 'zh'])(
    'localizes the stopped outcome in %s before final status refresh',
    language => {
      mockLanguage = language;
      const html = renderAnswer([
        timedAnswer({ status: 'stopped', duration_ms: undefined }),
      ]);
      expect(html).toContain(language === 'zh' ? '已停止' : 'Stopped');
      expect(html).not.toContain('1m 8s');
    }
  );
  test('retains a lazy stopped thought even when the body has not started', () => {
    const html = renderAnswer([
      timedAnswer(
        { status: 'stopped', duration_ms: undefined },
        {
          status: MessageStatus.STOPPED,
          details_loaded: false,
          has_reasoning: true,
          message: { role: OpenAIMessageRole.ASSISTANT },
        }
      ),
    ]);
    expect(html).toContain('Stopped');
    expect(html.match(/<output>/g)).toHaveLength(1);
  });
});

test('uses a persisted stopped timing snapshot before a stale streaming status is refreshed', () => {
  const source = timedAnswer(
    { status: 'stopped', duration_ms: undefined },
    {
      status: MessageStatus.STREAMING,
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        reasoning_content: 'thought',
      },
    }
  );
  const html = renderAnswer([source]);
  expect(html).toContain('Stopped');
  expect(html.match(/<output>/g)).toHaveLength(1);
});

test('shows stopped for a persisted turn outcome without timing metadata', () => {
  const source = timedAnswer(
    {},
    {
      attrs: { turn_status: 'stopped' } as MessageAttrs,
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        reasoning_content: 'thought',
      },
    }
  );
  expect(renderAnswer([source])).toContain('Stopped');
});

describe('agent 2.1 streaming', () => {
  const toolCall = (status: MessageStatus) =>
    node('tool-call', {
      status,
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        reasoning_content: 'thinking',
        tool_calls: [
          {
            id: 'call',
            type: 'function',
            function: { name: 'web_search', arguments: '{}' },
          },
        ],
      },
    });
  const toolResult = node('tool-result', {
    message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'call' },
  });
  const proQuery = (edition: 'pro' | 'basic') =>
    node('user', {
      message: { role: OpenAIMessageRole.USER, content: 'Question?' },
      attrs: { edition },
    });

  test('reports progress and hides the tool round before the answer starts', () => {
    const html = renderAnswer(
      [proQuery('pro'), toolCall(MessageStatus.STREAMING), toolResult],
      true
    );
    expect(html).toContain('Processing…');
    expect(html).toContain('data-slot="spinner"');
    expect(html.match(/<summary/g)).toHaveLength(1);
    expect(html).not.toContain('data-suppress="true"');
    expect(html).not.toContain('<output>');
  });

  test('keeps the process summary running through the answer stream and completes after EOS', () => {
    const messages = [
      proQuery('pro'),
      toolCall(MessageStatus.SUCCESS),
      toolResult,
      node('answer', {
        status: MessageStatus.STREAMING,
        message: { role: OpenAIMessageRole.ASSISTANT, content: 'Partial' },
      }),
    ];
    const streaming = renderAnswer(messages, true);
    expect(streaming).toContain('Processing…');
    expect(streaming).toContain('data-slot="spinner"');
    expect(streaming).not.toContain('Process details');
    expect(streaming.match(/<summary/g)).toHaveLength(1);
    expect(streaming.match(/<output>/g)).toHaveLength(1);
    expect(streaming).toContain('data-suppress="true"');

    const eos = renderAnswer(messages, false);
    expect(eos).toContain('Process details');
    expect(eos).not.toContain('Processing…');
    expect(eos).not.toContain('data-slot="spinner"');
  });

  test('stays running between tool rounds when no message is streaming', () => {
    const html = renderAnswer(
      [proQuery('pro'), toolCall(MessageStatus.SUCCESS), toolResult],
      true
    );
    expect(html).toContain('Processing…');
    expect(html).toContain('data-slot="spinner"');
  });

  test('never reports progress for an earlier turn while the latest turn generates', () => {
    const html = renderAnswer(
      [
        proQuery('pro'),
        toolCall(MessageStatus.SUCCESS),
        toolResult,
        node('answer', {
          status: MessageStatus.SUCCESS,
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            content: 'First answer',
          },
        }),
        node('user-2', {
          message: { role: OpenAIMessageRole.USER, content: 'Second question' },
          attrs: { edition: 'pro' },
        }),
        node('tool-2', {
          status: MessageStatus.STREAMING,
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            tool_calls: [
              {
                id: 'call-2',
                type: 'function',
                function: { name: 'web_search', arguments: '{}' },
              },
            ],
          },
        }),
      ],
      true
    );
    expect(html.match(/Processing…/g)).toHaveLength(1);
    expect(html).toContain('Process details');
  });

  test('keeps stopped groups stopped even while the turn is still generating', () => {
    const html = renderAnswer(
      [
        node('stopped-tool', {
          status: MessageStatus.STOPPED,
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Partial' },
          attrs: { turn_status: 'stopped' },
        }),
      ],
      true
    );
    expect(html).toContain('Stopped');
    expect(html).not.toContain('Processing…');
    expect(html).not.toContain('data-slot="spinner"');
  });

  test('keeps a stopped answer with content stopped and never shows the spinner', () => {
    const messages = [
      proQuery('pro'),
      toolCall(MessageStatus.SUCCESS),
      toolResult,
      node('stopped-answer', {
        status: MessageStatus.STOPPED,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'Partial answer',
        },
        attrs: { answer_phase: 'answer', turn_status: 'stopped' },
      }),
    ];
    const completed = renderAnswer(messages, false);
    expect(completed).toContain('Stopped');
    expect(completed).not.toContain('Process details');
    expect(completed).not.toContain('data-slot="spinner"');

    const stopping = renderAnswer(messages, true);
    expect(stopping).toContain('Stopped');
    expect(stopping).not.toContain('Processing…');
    expect(stopping).not.toContain('data-slot="spinner"');
  });

  test('keeps agent 1.1 turns expanded while streaming', () => {
    const html = renderAnswer([
      proQuery('basic'),
      toolCall(MessageStatus.STREAMING),
      toolResult,
      node('answer', {
        status: MessageStatus.STREAMING,
        message: { role: OpenAIMessageRole.ASSISTANT, content: 'Partial' },
      }),
    ]);
    expect(html).not.toContain('<summary');
    expect(html).not.toContain('data-suppress="true"');
    // Agent 1.1 keeps the tool round and the answer in the reply area.
    expect(html.match(/<output>/g)).toHaveLength(2);
  });
});

describe('decision receipt', () => {
  function interruptAssistant(): MessageDetail {
    return node('a', {
      parent_id: 'q',
      children: ['d'],
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: { name: 'edit_resource', arguments: '{"id":"r1"}' },
          },
        ],
      },
      attrs: {
        tool_call: {
          status: 'pending',
          interrupts: [
            {
              name: 'edit_resource',
              args: { id: 'r1' },
              decisions: ['approve', 'reject'],
            },
          ],
        },
      } as MessageAttrs,
    });
  }

  function decisionMessage(
    overrides: Partial<MessageDetail> = {}
  ): MessageDetail {
    return node('d', {
      parent_id: 'a',
      message: { role: OpenAIMessageRole.USER, content: '' },
      attrs: {
        tool_call: { status: 'success', decisions: [{ type: 'approve' }] },
      },
      ...overrides,
    });
  }

  function toolResult(overrides: Partial<MessageDetail> = {}): MessageDetail {
    return node('t', {
      parent_id: 'd',
      message: {
        role: OpenAIMessageRole.TOOL,
        tool_call_id: 'call-1',
        content: 'done',
      },
      attrs: { tool_call: { status: 'success' } } as MessageAttrs,
      ...overrides,
    });
  }

  function renderReceipt(
    messages: MessageDetail[],
    props: {
      decisionBusy?: { id: string; kind: 'retry' | 'reject' } | null;
      onRetryDecision?: (messageId: string) => void;
    } = {}
  ) {
    return renderToStaticMarkup(
      <Messages
        isGenerating={false}
        conversation={{
          id: 'c',
          mapping: Object.fromEntries(
            messages.map(message => [message.id, message])
          ),
        }}
        messages={messages}
        messageOperator={
          { getParent: () => undefined } as unknown as MessageOperator
        }
        onEdit={() => {}}
        onRegenerate={() => {}}
        {...props}
      />
    );
  }

  test('shows the executing state instead of the submitted receipt', () => {
    const html = renderReceipt([interruptAssistant(), decisionMessage()]);
    expect(html).toContain('chat.delivery.decision_executing');
    expect(html).not.toContain('chat.delivery.decision_submitted');
    expect(html).toContain('role="status"');
  });

  test('shows the rejecting state for a rejected decision', () => {
    const html = renderReceipt([
      interruptAssistant(),
      decisionMessage({
        attrs: {
          tool_call: { status: 'success', decisions: [{ type: 'reject' }] },
        },
      }),
    ]);
    expect(html).toContain('chat.delivery.decision_rejecting');
  });

  test('shows the busy retry and reject hints', () => {
    const retrying = renderReceipt([interruptAssistant(), decisionMessage()], {
      decisionBusy: { id: 'd', kind: 'retry' },
    });
    expect(retrying).toContain('chat.delivery.decision_executing');
    expect(retrying).not.toContain('chat.delivery.decision_retry');
    const rejecting = renderReceipt([interruptAssistant(), decisionMessage()], {
      decisionBusy: { id: 'd', kind: 'reject' },
    });
    expect(rejecting).toContain('chat.delivery.decision_rejecting');
  });

  test('shows completed when the tool result is the last message', () => {
    const html = renderReceipt([
      interruptAssistant(),
      decisionMessage(),
      toolResult(),
    ]);
    expect(html).toContain('chat.delivery.decision_completed');
    expect(html).not.toContain('chat.delivery.decision_retry');
  });

  test('shows failed with a retry for a failed empty reply', () => {
    const failed = node('f', {
      parent_id: 'd',
      status: MessageStatus.FAILED,
      message: { role: OpenAIMessageRole.ASSISTANT, content: '' },
      attrs: {
        error_message: 'gateway timeout',
        error_code: 'upstream_timeout',
      },
    });
    const html = renderReceipt(
      [interruptAssistant(), decisionMessage(), failed],
      {
        onRetryDecision: () => {},
      }
    );
    expect(html).toContain('chat.delivery.decision_failed');
    expect(html).toContain('chat.delivery.decision_retry');
    expect(mockVisible).toHaveBeenCalledWith(
      expect.objectContaining({
        notice: 'decision',
        code: 'upstream_timeout',
        messageId: 'd',
        chatId: 'c',
        surface: 'inline',
        text: 'chat.delivery.decision_failed',
      })
    );
  });

  test('shows a failed tool result without a retry', () => {
    const failed = toolResult({
      status: MessageStatus.FAILED,
      attrs: { tool_call: { status: 'failed' } } as MessageAttrs,
    });
    const html = renderReceipt(
      [interruptAssistant(), decisionMessage(), failed],
      { onRetryDecision: () => {} }
    );
    expect(html).toContain('chat.delivery.decision_failed');
    expect(html).not.toContain('chat.delivery.decision_retry');
  });

  test('shows an unknown result without a retry', () => {
    const unknown = toolResult({
      status: MessageStatus.FAILED,
      attrs: {
        tool_call: { status: 'failed' },
        error_message: 'upstream timeout',
        error_code: 'upstream_timeout',
      } as MessageAttrs,
    });
    const html = renderReceipt(
      [interruptAssistant(), decisionMessage(), unknown],
      { onRetryDecision: () => {} }
    );
    expect(html).toContain('chat.delivery.decision_unknown');
    expect(html).not.toContain('chat.delivery.decision_failed');
    expect(html).not.toContain('chat.delivery.decision_retry');
  });

  test('shows a stopped decision without a retry', () => {
    const html = renderReceipt([
      interruptAssistant(),
      decisionMessage({
        attrs: {
          tool_call: { status: 'success', decisions: [{ type: 'approve' }] },
          stopped_runs: ['run-1'],
        },
      }),
    ]);
    expect(html).toContain('chat.tool_stopped');
    expect(html).not.toContain('chat.delivery.decision_retry');
  });

  test('a share receipt never offers a retry', () => {
    const failed = node('f', {
      parent_id: 'd',
      status: MessageStatus.FAILED,
      message: { role: OpenAIMessageRole.ASSISTANT, content: '' },
    });
    const html = renderReceipt([
      interruptAssistant(),
      decisionMessage(),
      failed,
    ]);
    expect(html).toContain('chat.delivery.decision_failed');
    expect(html).not.toContain('chat.delivery.decision_retry');
  });
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('phased terminal rows', () => {
  const phasedQuery = () =>
    node('user', {
      message: { role: OpenAIMessageRole.USER, content: 'Question?' },
      attrs: { edition: 'pro' },
    });

  const phasedNode = (id: string, overrides: Partial<MessageDetail> = {}) =>
    node(id, {
      ...overrides,
      attrs: { ...overrides.attrs, answer_phase: 'process' },
    });

  const toolCallNode = (overrides: Partial<MessageDetail> = {}) =>
    phasedNode('tool-call', {
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'leaked body',
        reasoning_content: 'leaked reasoning',
        tool_calls: [
          {
            id: 'call',
            type: 'function',
            function: { name: 'web_search', arguments: '{}' },
          },
        ],
      },
      ...overrides,
    });

  test('shows only the error alert for a failed process body', () => {
    const failed = phasedNode('failed', {
      status: MessageStatus.FAILED,
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'half body',
        reasoning_content: 'secret thought',
      },
      attrs: { error_message: 'boom', error_code: 'E_BOOM' },
    });
    const html = renderAnswer([phasedQuery(), toolCallNode(), failed]);

    expect(html).toContain('role="alert"');
    expect(html).toContain('chat.errors.unknown');
    expect(html).not.toContain('half body');
    expect(html).not.toContain('secret thought');
    expect(html).not.toContain('leaked body');
    expect(html.match(/id="message-failed"/g)).toHaveLength(1);
    expect(html).not.toContain('id="process-message-failed"');
    expect(html.match(/<summary/g)).toHaveLength(1);
  });

  test('keeps failed tool citations and body out of the reply area', () => {
    const failedTool = phasedNode('failed-tool', {
      status: MessageStatus.FAILED,
      message: {
        role: OpenAIMessageRole.TOOL,
        tool_call_id: 'call',
        content: 'tool body',
      },
      attrs: {
        error_message: 'tool boom',
        citations: [
          { id: 'C-tool', title: 'source', link: 'https://example.com' },
        ],
      },
    });
    const html = renderAnswer([phasedQuery(), toolCallNode(), failedTool]);

    expect(html).toContain('role="alert"');
    expect(html).toContain('data-tool-body=""');
    expect(html).toContain('data-tool-citations=""');
    expect(html).not.toContain('tool body');
    expect(html).not.toContain('C-tool');
  });

  test('shows a stopped outcome row for a process stopped before the answer', () => {
    const stoppedTool = phasedNode('stopped-tool', {
      status: MessageStatus.STOPPED,
      message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'call' },
      attrs: { turn_status: 'stopped' },
    });
    const html = renderAnswer([phasedQuery(), toolCallNode(), stoppedTool]);

    expect(html).toContain('Stopped');
    expect(html).toContain('data-stopped-answer="true"');
    expect(html).not.toContain('leaked body');
    expect(html).not.toContain('leaked reasoning');
    expect(html.match(/data-stopped-answer="true"/g)).toHaveLength(1);
  });

  test('merges compact and stopped into a single divider outcome row', () => {
    const stopped = phasedNode('compact-stopped', {
      status: MessageStatus.STOPPED,
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'compacting body',
      },
      attrs: { compact: { status: 'compacting' } },
    });
    const html = renderAnswer([phasedQuery(), stopped]);

    expect(html.match(/chat\.messages\.context_compacted/g)).toHaveLength(1);
    expect(html).not.toContain('chat.messages.context_compacting');
    expect(html.match(/data-stopped-answer="true"/g)).toHaveLength(1);
    expect(html).not.toContain('compacting body');
    expect(html.match(/id="message-compact-stopped"/g)).toHaveLength(1);
  });

  test('merges compact and failed into a single divider alert row', () => {
    const failed = phasedNode('compact-failed', {
      status: MessageStatus.FAILED,
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'compacting body',
      },
      attrs: { compact: { status: 'compacting' }, error_message: 'boom' },
    });
    const html = renderAnswer([phasedQuery(), failed]);

    expect(html.match(/chat\.messages\.context_compacted/g)).toHaveLength(1);
    expect(html).not.toContain('chat.messages.context_compacting');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('compacting body');
  });

  test('renders the stopped action block on a compacting empty answer', () => {
    const answer = node('answer', {
      status: MessageStatus.STOPPED,
      message: { role: OpenAIMessageRole.ASSISTANT },
      attrs: {
        answer_phase: 'answer',
        compact: { status: 'compacting' },
      },
    });
    const html = renderAnswer([phasedQuery(), answer]);

    expect(html).toContain('chat.messages.context_compacting');
    expect(html).toContain('data-stopped-answer="true"');
  });

  test('renders one divider and the outside anchor for a non-anchor compact message', () => {
    const compact = phasedNode('compact', {
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'middle body',
      },
      attrs: { compact: { status: 'compacted' } },
    });
    const answer = node('answer', {
      message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
      attrs: { answer_phase: 'answer' },
    });
    const html = renderAnswer([phasedQuery(), toolCallNode(), compact, answer]);

    expect(html.match(/chat\.messages\.context_compacted/g)).toHaveLength(1);
    expect(html.match(/id="message-compact"/g)).toHaveLength(1);
    expect(html).not.toContain('id="process-message-compact"');
    expect(html).not.toContain('middle body');
    expect(html.match(/<summary/g)).toHaveLength(2);
  });

  test('renders the non-anchor compact body copy as a process message inside', async () => {
    const compact = phasedNode('compact', {
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'middle body',
      },
      attrs: { compact: { status: 'compacted' } },
    });
    const answer = node('answer', {
      message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
      attrs: { answer_phase: 'answer' },
    });
    const messages = [phasedQuery(), toolCallNode(), compact, answer].map(
      (message, index) => ({ ...message, clientKey: index + 1 })
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <Messages
          isGenerating={false}
          conversation={{
            id: 'c',
            mapping: Object.fromEntries(
              messages.map(message => [message.id, message])
            ),
          }}
          messages={messages}
          messageOperator={
            { getParent: () => undefined } as unknown as MessageOperator
          }
          onEdit={() => {}}
          onRegenerate={() => {}}
        />
      );
    });
    const details = Array.from(container.querySelectorAll('details'));
    expect(details).toHaveLength(2);
    await act(async () => {
      for (const detail of details) {
        detail.open = true;
        detail.dispatchEvent(new Event('toggle'));
      }
    });
    expect(container.querySelectorAll('#message-compact')).toHaveLength(1);
    expect(container.querySelectorAll('#process-message-compact')).toHaveLength(
      1
    );
    expect(
      container
        .querySelector('#process-message-compact [data-body]')
        ?.getAttribute('data-body')
    ).toBe('middle body');
    await act(async () => root.unmount());
    container.remove();
  });

  test('keeps a chat-only share alert without leaking the process body', () => {
    mockChatOnly = true;
    const failed = phasedNode('failed', {
      status: MessageStatus.FAILED,
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'half body',
        reasoning_content: 'secret thought',
      },
      attrs: { error_message: 'boom' },
    });
    const html = renderAnswer([phasedQuery(), toolCallNode(), failed]);

    expect(html).toContain('role="alert"');
    expect(html).not.toContain('half body');
    expect(html).not.toContain('secret thought');
  });

  test('renders a compact stopped anchor as the only visible row and one process copy', async () => {
    const compactAssistant = phasedNode('compact-assistant', {
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'streaming tools',
        tool_calls: [
          {
            id: 'call',
            type: 'function',
            function: { name: 'web_search', arguments: '{}' },
          },
        ],
      },
      attrs: { compact: { status: 'compacted' } },
    });
    const stoppedTool = phasedNode('stopped-tool', {
      status: MessageStatus.STOPPED,
      message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'call' },
      attrs: { turn_status: 'stopped' },
    });
    const messages = [phasedQuery(), compactAssistant, stoppedTool].map(
      (message, index) => ({ ...message, clientKey: index + 1 })
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <Messages
          isGenerating={false}
          conversation={{
            id: 'c',
            mapping: Object.fromEntries(
              messages.map(message => [message.id, message])
            ),
          }}
          messages={messages}
          messageOperator={
            { getParent: () => undefined } as unknown as MessageOperator
          }
          onEdit={() => {}}
          onRegenerate={() => {}}
        />
      );
    });
    const details = Array.from(container.querySelectorAll('details'));
    await act(async () => {
      for (const detail of details) {
        detail.open = true;
        detail.dispatchEvent(new Event('toggle'));
      }
    });

    expect(
      container.querySelectorAll('#message-compact-assistant')
    ).toHaveLength(1);
    expect(
      container.querySelectorAll('#process-message-compact-assistant')
    ).toHaveLength(1);
    const outside = container.querySelector('#message-compact-assistant');
    expect(
      outside?.querySelectorAll('[data-stopped-answer="true"]')
    ).toHaveLength(1);
    expect(
      outside?.querySelector('[data-body]')?.getAttribute('data-body')
    ).toBe('');
    expect(
      container
        .querySelector('#process-message-compact-assistant [data-body]')
        ?.getAttribute('data-body')
    ).toBe('streaming tools');
    await act(async () => root.unmount());
    container.remove();
  });
});
