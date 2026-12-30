import { MessageStatus, OpenAIMessageRole } from '../core/types/chatResponse';
import type { MessageDetail } from '../core/types/conversation';
import {
  buildMessageDisplayItems,
  buildMessageIndexItems,
  completedFeedbackAnswers,
  getLegacyProcessDurationMs,
  isConversationGenerating,
  isLatestTurnGenerating,
} from './messageGroups';

function buildMessage(
  overrides: Partial<MessageDetail> & Pick<MessageDetail, 'id'>
): MessageDetail {
  return {
    message: {
      role: OpenAIMessageRole.ASSISTANT,
    },
    status: MessageStatus.SUCCESS,
    parent_id: 'parent',
    children: [],
    clientKey: 1,
    ...overrides,
  };
}

function displayIds(messages: MessageDetail[]) {
  return buildMessageDisplayItems(messages).map(item =>
    item.type === 'message'
      ? `message:${item.message.id}`
      : `process:${item.messages.map(message => message.id).join(',')}`
  );
}

describe('buildMessageDisplayItems', () => {
  it('hides only an empty stop anchor without removing its continuation', () => {
    const first = buildMessage({
      id: 'first',
      message: { role: OpenAIMessageRole.USER, content: '1 + 1?' },
    });
    const anchor = buildMessage({
      id: 'anchor',
      parent_id: 'first',
      status: MessageStatus.STOPPED,
      attrs: { stopped_before_output: true },
    });
    const next = buildMessage({
      id: 'next',
      parent_id: 'anchor',
      message: { role: OpenAIMessageRole.USER, content: '2 + 2?' },
    });
    const chain = [first, anchor, next];
    expect(displayIds(chain)).toEqual(['message:first', 'message:next']);
    expect(chain[1].id).toBe('anchor');
    expect(isLatestTurnGenerating([first, anchor])).toBe(false);
    expect(
      displayIds([
        first,
        { ...anchor, message: { ...anchor.message, content: 'partial' } },
      ]).at(-1)
    ).toBe('message:anchor');
  });

  it('collapses assistant/tool process messages after the final answer succeeds', () => {
    expect(
      displayIds([
        buildMessage({ id: 'user', message: { role: OpenAIMessageRole.USER } }),
        buildMessage({
          id: 'assistant-tool-call',
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            tool_calls: [
              {
                id: 'tool-call',
                type: 'function',
                function: { name: 'web_search', arguments: '{}' },
              },
            ],
          },
        }),
        buildMessage({
          id: 'tool-message',
          message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'tool-call' },
        }),
        buildMessage({
          id: 'final-answer',
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
        }),
      ])
    ).toEqual([
      'message:user',
      'process:assistant-tool-call,tool-message',
      'message:final-answer',
    ]);
  });

  it('keeps process messages visible while the final answer is streaming', () => {
    expect(
      displayIds([
        buildMessage({
          id: 'tool-message',
          message: { role: OpenAIMessageRole.TOOL },
        }),
        buildMessage({
          id: 'final-answer',
          status: MessageStatus.STREAMING,
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            content: 'In progress',
          },
        }),
      ])
    ).toEqual(['message:tool-message', 'message:final-answer']);
  });

  it('keeps only the latest response visible while streaming', () => {
    expect(
      displayIds([
        buildMessage({
          id: 'previous-tool-message',
          message: { role: OpenAIMessageRole.TOOL },
        }),
        buildMessage({
          id: 'previous-final-answer',
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
        }),
        buildMessage({
          id: 'next-user',
          message: { role: OpenAIMessageRole.USER, content: 'Next' },
        }),
        buildMessage({
          id: 'tool-message',
          message: { role: OpenAIMessageRole.TOOL },
        }),
        buildMessage({
          id: 'intermediate-answer',
          status: MessageStatus.STREAMING,
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            content: 'I found one result. I will keep checking.',
          },
        }),
      ])
    ).toEqual([
      'process:previous-tool-message',
      'message:previous-final-answer',
      'message:next-user',
      'message:tool-message',
      'message:intermediate-answer',
    ]);
  });

  it('collapses persisted history without frontend stream state', () => {
    expect(
      displayIds([
        buildMessage({
          id: 'tool-message',
          created_at: '2026-07-04T10:00:00.000Z',
          message: { role: OpenAIMessageRole.TOOL },
        }),
        buildMessage({
          id: 'final-answer',
          created_at: '2026-07-04T10:01:00.000Z',
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
        }),
      ])
    ).toEqual(['process:tool-message', 'message:final-answer']);
  });

  it('keeps tool decision messages inside the collapsed process', () => {
    expect(
      displayIds([
        buildMessage({
          id: 'assistant-tool-call',
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            content: 'I will run a tool.',
            tool_calls: [
              {
                id: 'tool-call',
                type: 'function',
                function: { name: 'create_resource', arguments: '{}' },
              },
            ],
          },
        }),
        buildMessage({
          id: 'tool-decision',
          message: { role: OpenAIMessageRole.USER },
          attrs: {
            tool_call: { status: 'success', decisions: [{ type: 'approve' }] },
          },
        }),
        buildMessage({
          id: 'tool-message',
          message: { role: OpenAIMessageRole.TOOL },
        }),
        buildMessage({
          id: 'final-answer',
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
        }),
      ])
    ).toEqual([
      'process:assistant-tool-call,tool-decision,tool-message',
      'message:final-answer',
    ]);
  });
});

describe('buildMessageIndexItems', () => {
  it('pairs user queries with the final assistant answer', () => {
    expect(
      buildMessageIndexItems([
        buildMessage({
          id: 'user',
          message: { role: OpenAIMessageRole.USER, content: 'Question?' },
        }),
        buildMessage({
          id: 'assistant-tool-call',
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            tool_calls: [
              {
                id: 'tool-call',
                type: 'function',
                function: { name: 'web_search', arguments: '{}' },
              },
            ],
          },
        }),
        buildMessage({
          id: 'tool-message',
          message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'tool-call' },
        }),
        buildMessage({
          id: 'final-answer',
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Answer.' },
        }),
      ])
    ).toEqual([
      {
        answerMessageId: 'final-answer',
        id: 'user',
        targetMessageId: 'user',
        query: 'Question?',
        answer: 'Answer.',
      },
    ]);
  });
});

describe('single-node reasoning process projection', () => {
  it.each([false, true])(
    'splits live and lazy reasoning without changing stored messages (lazy=%s)',
    lazy => {
      const source = buildMessage({
        id: 'single',
        has_reasoning: lazy,
        details_loaded: lazy ? false : undefined,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'final body',
          ...(lazy ? {} : { reasoning_content: 'thinking' }),
        },
      });
      const before = JSON.stringify(source);
      const items = buildMessageDisplayItems([source]);
      expect(items).toHaveLength(2);
      expect(items[0].type).toBe('collapsed_process');
      if (items[0].type !== 'collapsed_process' || items[1].type !== 'message')
        throw new Error('wrong projection');
      expect(items[0].finalMessage).toBe(source);
      expect(items[0].messages[0].id).toBe(source.id);
      expect(items[0].messages[0].message.content).toBeUndefined();
      expect(items[1].message.message.content).toBe('final body');
      expect(items[1].message.message.reasoning_content).toBeUndefined();
      expect(items[1].message.has_reasoning).toBe(false);
      expect(JSON.stringify(source)).toBe(before);
    }
  );
});

describe('legacy process duration compatibility', () => {
  it('preserves existing multi-step timing but never invents single-node or invalid timing', () => {
    const first = buildMessage({
      id: 'first',
      created_at: '2026-11-09T00:00:00Z',
    });
    const final = buildMessage({
      id: 'final',
      created_at: '2026-11-09T00:00:19Z',
      updated_at: '2026-11-10T00:00:00Z',
    });
    expect(getLegacyProcessDurationMs([first], final)).toBe(19000);
    expect(getLegacyProcessDurationMs([final], final)).toBeUndefined();
    expect(
      getLegacyProcessDurationMs([first], {
        ...final,
        attrs: { answer_timing: {} } as MessageDetail['attrs'],
      })
    ).toBeUndefined();
    expect(
      getLegacyProcessDurationMs([first], {
        ...final,
        status: MessageStatus.STOPPED,
      })
    ).toBeUndefined();
    expect(
      getLegacyProcessDurationMs([first], { ...final, created_at: 'invalid' })
    ).toBeUndefined();
    expect(
      getLegacyProcessDurationMs([first], {
        ...final,
        created_at: first.created_at,
      })
    ).toBeUndefined();
    expect(getLegacyProcessDurationMs([final], first)).toBeUndefined();
  });
});

describe('stopped message projections', () => {
  it.each([
    ['', 'thought'],
    ['partial body', 'thought'],
    ['', ''],
    ['partial body', ''],
  ])(
    'keeps stopped process with body=%s and reasoning=%s',
    (content, reasoning) => {
      const source = buildMessage({
        id: 'stopped',
        status: MessageStatus.STOPPED,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content,
          reasoning_content: reasoning,
        },
      });
      const before = JSON.stringify(source);
      const items = buildMessageDisplayItems([source]);
      expect(items[0].type).toBe('collapsed_process');
      if (items[0].type !== 'collapsed_process')
        throw new Error('missing stopped disclosure');
      expect(items[0].messages).toHaveLength(1);
      expect(items[0].messages[0].message.content).toBeUndefined();
      expect(items[0].messages[0].message.reasoning_content).toBe(reasoning);
      expect(items[1]).toMatchObject({
        type: 'message',
        stoppedAnswer: true,
        message: { id: source.id, message: { content } },
      });
      expect(JSON.stringify(source)).toBe(before);
    }
  );
  test.each(['', 'partial answer'])(
    'keeps the stopped answer row for body %j',
    content => {
      const assistant = buildMessage({
        id: 'tool-caller',
        status: MessageStatus.SUCCESS,
        tool_call_summaries: [{ id: 'tool-call', name: 'search' }],
        message: { role: OpenAIMessageRole.ASSISTANT, content },
      });
      const tool = buildMessage({
        id: 'tool-result',
        status: MessageStatus.STOPPED,
        message: { role: OpenAIMessageRole.TOOL },
      });
      expect(buildMessageDisplayItems([assistant, tool])).toEqual([
        {
          type: 'collapsed_process',
          messages: [
            {
              ...assistant,
              message: { ...assistant.message, content: undefined },
            },
            tool,
          ],
          finalMessage: assistant,
          latestTurn: true,
          stopped: true,
        },
        {
          type: 'message',
          stoppedAnswer: true,
          message: {
            ...assistant,
            has_reasoning: false,
            tool_call_summaries: undefined,
            message: { role: OpenAIMessageRole.ASSISTANT, content },
          },
        },
      ]);
    }
  );
});

function proUser(id = 'user') {
  return buildMessage({
    id,
    message: { role: OpenAIMessageRole.USER, content: 'Question?' },
    attrs: { edition: 'pro' },
  });
}

function basicUser(id = 'user') {
  return buildMessage({
    id,
    message: { role: OpenAIMessageRole.USER, content: 'Question?' },
    attrs: { edition: 'basic' },
  });
}

function toolCallAssistant(id: string, overrides: Partial<MessageDetail> = {}) {
  return buildMessage({
    id,
    ...overrides,
    message: {
      role: OpenAIMessageRole.ASSISTANT,
      reasoning_content: 'thinking',
      tool_calls: [
        {
          id: 'tool-call',
          type: 'function',
          function: { name: 'web_search', arguments: '{}' },
        },
      ],
    },
  });
}

function toolResult(id: string, overrides: Partial<MessageDetail> = {}) {
  return buildMessage({
    id,
    ...overrides,
    message: { role: OpenAIMessageRole.TOOL, tool_call_id: 'tool-call' },
  });
}

function answer(
  id: string,
  content: string,
  overrides: Partial<MessageDetail> = {}
) {
  return buildMessage({
    id,
    ...overrides,
    message: { role: OpenAIMessageRole.ASSISTANT, content },
  });
}

function describeItems(messages: MessageDetail[]) {
  return buildMessageDisplayItems(messages).map(item =>
    item.type === 'message'
      ? {
          type: 'message' as const,
          id: item.message.id,
          suppressProcessUi: Boolean(item.suppressProcessUi),
        }
      : {
          type: 'process' as const,
          ids: item.messages.map(message => message.id),
          finalMessageId: item.finalMessage.id,
          latestTurn: item.latestTurn,
        }
  );
}

describe('agent 2.1 turns hide the process while streaming', () => {
  it('collapses a running tool round before any answer arrives', () => {
    expect(
      describeItems([
        proUser(),
        toolCallAssistant('assistant-tool-call', {
          status: MessageStatus.STREAMING,
        }),
        toolResult('tool-message'),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['assistant-tool-call', 'tool-message'],
        finalMessageId: 'tool-message',
        latestTurn: true,
      },
    ]);
  });

  it('shows the answer growing while the finished process stays collapsed', () => {
    expect(
      describeItems([
        proUser(),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        answer('final-answer', 'Partial', { status: MessageStatus.STREAMING }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['assistant-tool-call', 'tool-message'],
        finalMessageId: 'final-answer',
        latestTurn: true,
      },
      { type: 'message', id: 'final-answer', suppressProcessUi: true },
    ]);
  });

  it('collapses a single process message', () => {
    expect(describeItems([proUser(), toolResult('tool-message')])).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['tool-message'],
        finalMessageId: 'tool-message',
        latestTurn: true,
      },
    ]);
  });

  it('moves superseded answer text into the process', () => {
    expect(
      describeItems([
        proUser(),
        answer('draft-answer', 'Let me check that.'),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        answer('final-answer', 'Done'),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['draft-answer', 'assistant-tool-call', 'tool-message'],
        finalMessageId: 'final-answer',
        latestTurn: true,
      },
      { type: 'message', id: 'final-answer', suppressProcessUi: true },
    ]);
  });

  it('keeps the stopped partial answer visible', () => {
    expect(
      describeItems([
        proUser(),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        answer('final-answer', 'Partial', { status: MessageStatus.STOPPED }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['assistant-tool-call', 'tool-message'],
        finalMessageId: 'final-answer',
        latestTurn: true,
      },
      { type: 'message', id: 'final-answer', suppressProcessUi: true },
    ]);
  });

  it('keeps failures and compaction dividers outside the collapsed process', () => {
    expect(
      describeItems([
        proUser(),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        buildMessage({
          id: 'compacted',
          message: { role: OpenAIMessageRole.ASSISTANT },
          attrs: { compact: { status: 'compacted' } },
        }),
        answer('failed-answer', 'Half', {
          status: MessageStatus.FAILED,
          attrs: { error_message: 'boom' },
        }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['assistant-tool-call', 'tool-message'],
        finalMessageId: 'failed-answer',
        latestTurn: true,
      },
      { type: 'message', id: 'compacted', suppressProcessUi: false },
      { type: 'message', id: 'failed-answer', suppressProcessUi: true },
    ]);
  });

  it('keeps a failed process message visible when it holds no answer text', () => {
    expect(
      describeItems([
        proUser(),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message', {
          status: MessageStatus.FAILED,
          attrs: { error_message: 'tool failed' },
        }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['assistant-tool-call'],
        finalMessageId: 'assistant-tool-call',
        latestTurn: true,
      },
      { type: 'message', id: 'tool-message', suppressProcessUi: false },
    ]);
  });

  it('keeps agent 1.1 and edition-less history on the legacy layout', () => {
    const legacyTurn = (user: MessageDetail) => [
      user,
      toolResult('tool-message'),
      answer('final-answer', 'In progress', {
        status: MessageStatus.STREAMING,
      }),
    ];
    expect(describeItems(legacyTurn(basicUser()))).toEqual(
      describeItems(
        legacyTurn(
          buildMessage({
            id: 'user',
            message: { role: OpenAIMessageRole.USER, content: 'Question?' },
          })
        )
      )
    );
    expect(describeItems(legacyTurn(basicUser()))).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      { type: 'message', id: 'tool-message', suppressProcessUi: false },
      { type: 'message', id: 'final-answer', suppressProcessUi: false },
    ]);
  });

  it('keeps the answer reasoning inside the collapsed process', () => {
    const source = buildMessage({
      id: 'final-answer',
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'Done',
        reasoning_content: 'thinking',
      },
    });
    const before = JSON.stringify(source);
    const items = buildMessageDisplayItems([proUser(), source]);
    expect(items).toHaveLength(3);
    const process = items[1];
    if (process.type !== 'collapsed_process') throw new Error('no process');
    expect(process.messages).toHaveLength(1);
    expect(process.messages[0].message.content).toBeUndefined();
    expect(process.messages[0].message.reasoning_content).toBe('thinking');
    expect(items[2]).toMatchObject({
      type: 'message',
      suppressProcessUi: true,
      message: { message: { content: 'Done' } },
    });
    expect(JSON.stringify(source)).toBe(before);
  });

  it('keeps a later tool round reporting progress after an answer exists', () => {
    expect(
      describeItems([
        proUser(),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        answer('draft-answer', 'Let me check that.'),
        toolCallAssistant('next-tool-call', {
          status: MessageStatus.STREAMING,
        }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['assistant-tool-call', 'tool-message'],
        finalMessageId: 'draft-answer',
        latestTurn: true,
      },
      { type: 'message', id: 'draft-answer', suppressProcessUi: true },
      {
        type: 'process',
        ids: ['next-tool-call'],
        finalMessageId: 'draft-answer',
        latestTurn: true,
      },
    ]);
  });

  it('uses the marked answer phase before any answer text arrives', () => {
    expect(
      describeItems([
        proUser(),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        buildMessage({
          id: 'answer',
          status: MessageStatus.STREAMING,
          message: { role: OpenAIMessageRole.ASSISTANT },
          attrs: { answer_phase: 'answer' },
        }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['assistant-tool-call', 'tool-message'],
        finalMessageId: 'answer',
        latestTurn: true,
      },
      { type: 'message', id: 'answer', suppressProcessUi: true },
    ]);
  });

  it('keeps unmarked interim text in the process when an answer is marked', () => {
    expect(
      describeItems([
        proUser(),
        answer('interim', 'Let me check that.'),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        buildMessage({
          id: 'answer',
          status: MessageStatus.STREAMING,
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
          attrs: { answer_phase: 'answer' },
        }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['interim', 'assistant-tool-call', 'tool-message'],
        finalMessageId: 'answer',
        latestTurn: true,
      },
      { type: 'message', id: 'answer', suppressProcessUi: true },
    ]);
  });

  it('keeps unmarked interim text out of the reply area while a phased turn runs', () => {
    expect(
      describeItems([
        proUser(),
        buildMessage({
          id: 'interim',
          status: MessageStatus.STREAMING,
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            content: 'Let me check that.',
          },
          attrs: { answer_phase: 'process' },
        }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['interim'],
        finalMessageId: 'interim',
        latestTurn: true,
      },
    ]);
  });

  it('keeps process text hidden across EOS and streams only the marked answer', () => {
    const query = proUser();
    const interim = answer('interim', 'Let me check that.', {
      status: MessageStatus.STREAMING,
      attrs: { answer_phase: 'process' },
    });
    const ended = { ...interim, status: MessageStatus.SUCCESS };
    const starting = answer('final', '', {
      status: MessageStatus.PENDING,
      attrs: { answer_phase: 'answer' },
    });
    const streaming = answer('final', 'Done', {
      status: MessageStatus.STREAMING,
      attrs: { answer_phase: 'answer' },
    });

    for (const [messages, visibleIds] of [
      [[query, interim], ['user']],
      [[query, ended], ['user']],
      [
        [query, ended, starting],
        ['user', 'final'],
      ],
      [
        [query, ended, streaming],
        ['user', 'final'],
      ],
    ] as const) {
      expect(
        describeItems([...messages])
          .filter(item => item.type === 'message')
          .map(item => item.id)
      ).toEqual(visibleIds);
    }
  });

  it('shows a message promoted from process to answer only as the answer', () => {
    expect(
      describeItems([
        proUser(),
        buildMessage({
          id: 'interim',
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            content: 'Let me check that.',
          },
          attrs: { answer_phase: 'process' },
        }),
        buildMessage({
          id: 'promoted',
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
          attrs: { answer_phase: 'answer' },
        }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['interim'],
        finalMessageId: 'promoted',
        latestTurn: true,
      },
      { type: 'message', id: 'promoted', suppressProcessUi: true },
    ]);
  });

  it('hides the process when phase markers arrive without edition', () => {
    expect(
      describeItems([
        buildMessage({
          id: 'user',
          message: { role: OpenAIMessageRole.USER, content: 'Question?' },
        }),
        buildMessage({
          id: 'interim',
          message: {
            role: OpenAIMessageRole.ASSISTANT,
            content: 'Let me check that.',
          },
          attrs: { answer_phase: 'process' },
        }),
        buildMessage({
          id: 'tool',
          message: { role: OpenAIMessageRole.TOOL },
          attrs: { answer_phase: 'process' },
        }),
        buildMessage({
          id: 'answer',
          status: MessageStatus.STREAMING,
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
          attrs: { answer_phase: 'answer' },
        }),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['interim', 'tool'],
        finalMessageId: 'answer',
        latestTurn: true,
      },
      { type: 'message', id: 'answer', suppressProcessUi: true },
    ]);
  });

  it('treats an image-only prompt as a pro turn', () => {
    expect(
      describeItems([
        buildMessage({
          id: 'user',
          message: { role: OpenAIMessageRole.USER },
          attrs: { edition: 'pro' },
        }),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        answer('final-answer', 'Done'),
      ])
    ).toEqual([
      { type: 'message', id: 'user', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['assistant-tool-call', 'tool-message'],
        finalMessageId: 'final-answer',
        latestTurn: true,
      },
      { type: 'message', id: 'final-answer', suppressProcessUi: true },
    ]);
  });

  it('keeps the previous turn intact when an image-only prompt follows', () => {
    expect(
      describeItems([
        proUser('user-1'),
        answer('answer-1', 'First'),
        buildMessage({
          id: 'user-2',
          message: { role: OpenAIMessageRole.USER },
          attrs: { edition: 'pro' },
        }),
        toolResult('tool-2'),
        answer('answer-2', 'Second'),
      ])
    ).toEqual([
      { type: 'message', id: 'user-1', suppressProcessUi: false },
      { type: 'message', id: 'answer-1', suppressProcessUi: true },
      { type: 'message', id: 'user-2', suppressProcessUi: false },
      {
        type: 'process',
        ids: ['tool-2'],
        finalMessageId: 'answer-2',
        latestTurn: true,
      },
      { type: 'message', id: 'answer-2', suppressProcessUi: true },
    ]);
  });

  it('pairs the index with the answer of a pro turn', () => {
    expect(
      buildMessageIndexItems([
        proUser(),
        toolCallAssistant('assistant-tool-call'),
        toolResult('tool-message'),
        answer('final-answer', 'Answer.'),
      ])
    ).toEqual([
      {
        answerMessageId: 'final-answer',
        id: 'user',
        targetMessageId: 'user',
        query: 'Question?',
        answer: 'Answer.',
      },
    ]);
  });
});

function phasedUser(id = 'user') {
  return buildMessage({
    id,
    message: { role: OpenAIMessageRole.USER, content: 'Question?' },
    attrs: { edition: 'pro' },
  });
}

function phased(
  message: MessageDetail,
  phase: 'process' | 'answer' = 'process'
) {
  return {
    ...message,
    attrs: { ...message.attrs, answer_phase: phase },
  };
}

function collapsed(
  items: ReturnType<typeof buildMessageDisplayItems>,
  index: number
) {
  const item = items[index];
  if (item.type !== 'collapsed_process')
    throw new Error('missing process group');
  return item;
}

function visible(
  items: ReturnType<typeof buildMessageDisplayItems>,
  index: number
) {
  const item = items[index];
  if (item.type !== 'message') throw new Error('missing message row');
  return item;
}

describe('phased terminal status rows', () => {
  it('projects a terminal failed process message to an alert-only row', () => {
    const failed = phased(
      buildMessage({
        id: 'failed-assistant',
        status: MessageStatus.FAILED,
        has_reasoning: true,
        tool_call_summaries: [{ id: 'call', name: 'web_search' }],
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'half output',
          reasoning_content: 'secret thought',
        },
        attrs: {
          error_message: 'provider exploded',
          error_code: 'E_PROVIDER',
        },
      })
    );
    const source = [
      phasedUser(),
      phased(toolCallAssistant('tool-call')),
      failed,
    ];
    const before = JSON.stringify(source);
    const items = buildMessageDisplayItems(source);

    expect(items).toHaveLength(3);
    const process = collapsed(items, 1);
    expect(process.messages.map(message => message.id)).toEqual([
      'tool-call',
      'failed-assistant',
    ]);
    expect(process.finalMessage).toBe(failed);
    expect(process.messages[1].message.content).toBe('half output');
    expect(process.messages[1].message.reasoning_content).toBe(
      'secret thought'
    );

    const row = visible(items, 2);
    expect(row.suppressProcessUi).toBeUndefined();
    expect(row.stoppedAnswer).toBeUndefined();
    expect(row.message.id).toBe('failed-assistant');
    expect(row.message.status).toBe(MessageStatus.FAILED);
    expect(row.message.attrs?.error_message).toBe('provider exploded');
    expect(row.message.attrs?.error_code).toBe('E_PROVIDER');
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.ASSISTANT });
    expect(row.message.has_reasoning).toBe(false);
    expect(row.message.tool_call_summaries).toBeUndefined();
    expect(JSON.stringify(source)).toBe(before);
  });

  it('anchors the failed row at the real error source over synthetic tool rows', () => {
    const realError = phased(
      toolResult('real-error', {
        status: MessageStatus.FAILED,
      })
    );
    realError.attrs = {
      ...realError.attrs,
      error_message: 'real boom',
      error_code: 'E_REAL',
    };
    const synthetic = phased(
      toolResult('synthetic-row', { status: MessageStatus.FAILED })
    );
    const items = buildMessageDisplayItems([
      phasedUser(),
      phased(toolCallAssistant('tool-call')),
      realError,
      synthetic,
    ]);

    expect(items).toHaveLength(3);
    const process = collapsed(items, 1);
    expect(process.messages.map(message => message.id)).toEqual([
      'tool-call',
      'real-error',
      'synthetic-row',
    ]);
    expect(process.finalMessage).toBe(realError);

    const row = visible(items, 2);
    expect(row.message.id).toBe('real-error');
    expect(row.message.attrs?.error_message).toBe('real boom');
    expect(row.message.attrs?.error_code).toBe('E_REAL');
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.TOOL });
  });

  it('keeps a failed process row after a marked answer and its body in the process', () => {
    const failed = phased(
      buildMessage({
        id: 'failed-continuation',
        status: MessageStatus.FAILED,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'continuation body',
        },
        attrs: { error_message: 'steer failed' },
      })
    );
    const marked = buildMessage({
      id: 'answer',
      message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
      attrs: { answer_phase: 'answer' },
    });
    const items = buildMessageDisplayItems([
      phasedUser(),
      marked,
      phased(toolCallAssistant('continuation-call')),
      failed,
    ]);

    expect(items).toHaveLength(4);
    expect(visible(items, 1).message.id).toBe('answer');
    expect(visible(items, 1).suppressProcessUi).toBe(true);
    const process = collapsed(items, 2);
    expect(process.messages.map(message => message.id)).toEqual([
      'continuation-call',
      'failed-continuation',
    ]);
    expect(process.finalMessage).toBe(failed);
    const row = visible(items, 3);
    expect(row.message.id).toBe('failed-continuation');
    expect(row.message.attrs?.error_message).toBe('steer failed');
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.ASSISTANT });
  });

  it('keeps a non-terminal failed process row inside the disclosure', () => {
    const transient = phased(
      toolResult('transient-error', { status: MessageStatus.FAILED })
    );
    transient.attrs = { ...transient.attrs, error_message: 'transient' };
    const items = buildMessageDisplayItems([
      phasedUser(),
      transient,
      phased(toolCallAssistant('recovered')),
      buildMessage({
        id: 'answer',
        message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
        attrs: { answer_phase: 'answer' },
      }),
    ]);

    expect(
      items.map(item =>
        item.type === 'message' ? item.message.id : item.messages.map(m => m.id)
      )
    ).toEqual(['user', ['transient-error', 'recovered'], 'answer']);
    expect(collapsed(items, 1).finalMessage.id).toBe('answer');
  });

  it('keeps a failed marked answer on its answer row without a status row', () => {
    const failedAnswer = buildMessage({
      id: 'answer',
      status: MessageStatus.FAILED,
      message: { role: OpenAIMessageRole.ASSISTANT, content: 'Half' },
      attrs: { answer_phase: 'answer', error_message: 'boom' },
    });
    const items = buildMessageDisplayItems([
      phasedUser(),
      phased(toolCallAssistant('tool-call')),
      failedAnswer,
    ]);

    expect(items).toHaveLength(3);
    expect(collapsed(items, 1).finalMessage).toBe(failedAnswer);
    const row = visible(items, 2);
    expect(row.message).toBe(failedAnswer);
    expect(row.suppressProcessUi).toBe(true);
    expect(row.stoppedAnswer).toBeUndefined();
  });
});

describe('phased stopped outcome rows', () => {
  it('keeps a stopped process in the disclosure and anchors the outcome at the newest assistant', () => {
    const assistant = phased(toolCallAssistant('tool-call'));
    const stoppedTool = phased(
      toolResult('stopped-tool', {
        status: MessageStatus.STOPPED,
        attrs: { turn_status: 'stopped' },
      })
    );
    const items = buildMessageDisplayItems([
      phasedUser(),
      assistant,
      stoppedTool,
    ]);

    expect(items).toHaveLength(3);
    const process = collapsed(items, 1);
    expect(process.stopped).toBe(true);
    expect(process.finalMessage).toBe(assistant);
    expect(process.messages.map(message => message.id)).toEqual([
      'tool-call',
      'stopped-tool',
    ]);
    expect(process.messages[0].message.reasoning_content).toBe('thinking');

    const row = visible(items, 2);
    expect(row.stoppedAnswer).toBe(true);
    expect(row.message.id).toBe('tool-call');
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.ASSISTANT });
    expect(row.message.attrs?.answer_phase).toBe('process');
  });

  it('anchors a stopped assistant with its body kept in the disclosure', () => {
    const stopped = phased(
      buildMessage({
        id: 'stopped-assistant',
        status: MessageStatus.STOPPED,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'partial process body',
        },
      })
    );
    const items = buildMessageDisplayItems([phasedUser(), stopped]);

    expect(items).toHaveLength(3);
    const process = collapsed(items, 1);
    expect(process.stopped).toBe(true);
    expect(process.finalMessage).toBe(stopped);
    expect(process.messages[0].message.content).toBe('partial process body');
    const row = visible(items, 2);
    expect(row.stoppedAnswer).toBe(true);
    expect(row.message.id).toBe('stopped-assistant');
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.ASSISTANT });
  });

  it('keeps a non-terminal stopped process row inside the disclosure', () => {
    const stopped = phased(
      buildMessage({
        id: 'mid-stop',
        status: MessageStatus.STOPPED,
        message: { role: OpenAIMessageRole.ASSISTANT, content: 'Half' },
      })
    );
    const items = buildMessageDisplayItems([
      phasedUser(),
      stopped,
      phased(toolCallAssistant('next-call')),
      buildMessage({
        id: 'answer',
        status: MessageStatus.SUCCESS,
        message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
        attrs: { answer_phase: 'answer' },
      }),
    ]);

    expect(
      items.map(item =>
        item.type === 'message' ? item.message.id : item.messages.map(m => m.id)
      )
    ).toEqual(['user', ['mid-stop', 'next-call'], 'answer']);
    expect(collapsed(items, 1).stopped).toBeUndefined();
  });

  it('marks an empty stopped marked answer with the stopped action block', () => {
    const empty = buildMessage({
      id: 'answer',
      status: MessageStatus.STOPPED,
      message: { role: OpenAIMessageRole.ASSISTANT },
      attrs: { answer_phase: 'answer' },
    });
    const withContent = buildMessage({
      id: 'answer',
      status: MessageStatus.STOPPED,
      message: { role: OpenAIMessageRole.ASSISTANT, content: 'Partial' },
      attrs: { answer_phase: 'answer' },
    });
    const emptyRow = visible(
      buildMessageDisplayItems([
        phasedUser(),
        phased(toolCallAssistant('tool-call')),
        empty,
      ]),
      2
    );
    expect(emptyRow.stoppedAnswer).toBe(true);
    expect(emptyRow.suppressProcessUi).toBe(true);

    const contentRow = visible(
      buildMessageDisplayItems([phasedUser(), withContent]),
      1
    );
    expect(contentRow.stoppedAnswer).toBeUndefined();
    expect(contentRow.suppressProcessUi).toBe(true);
  });
});

describe('compaction projections in phased turns', () => {
  it('merges a compact marker and a stopped terminal into one outcome row', () => {
    const stopped = phased(
      buildMessage({
        id: 'compact-stopped',
        status: MessageStatus.STOPPED,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'compacting body',
        },
        attrs: { compact: { status: 'compacted' } },
      })
    );
    const items = buildMessageDisplayItems([phasedUser(), stopped]);

    expect(items).toHaveLength(3);
    const process = collapsed(items, 1);
    expect(process.stopped).toBe(true);
    expect(process.messages).toHaveLength(1);
    expect(process.messages[0].id).toBe('compact-stopped');
    expect(process.messages[0].attrs?.compact).toBeUndefined();
    expect(process.messages[0].message.content).toBe('compacting body');

    const row = visible(items, 2);
    expect(row.stoppedAnswer).toBe(true);
    expect(row.message.id).toBe('compact-stopped');
    expect(row.message.attrs?.compact).toEqual({ status: 'compacted' });
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.ASSISTANT });
  });

  it('merges a compact marker and a failed terminal into one alert row', () => {
    const failed = phased(
      buildMessage({
        id: 'compact-failed',
        status: MessageStatus.FAILED,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'compacting body',
        },
        attrs: {
          compact: { status: 'compacting' },
          error_message: 'boom',
          error_code: 'E_BOOM',
        },
      })
    );
    const items = buildMessageDisplayItems([phasedUser(), failed]);

    expect(items).toHaveLength(3);
    const process = collapsed(items, 1);
    expect(process.stopped).toBeUndefined();
    expect(process.messages[0].attrs?.compact).toBeUndefined();
    expect(process.messages[0].message.content).toBe('compacting body');

    const row = visible(items, 2);
    expect(row.message.attrs?.compact).toEqual({ status: 'compacted' });
    expect(row.message.attrs?.error_message).toBe('boom');
    expect(row.message.attrs?.error_code).toBe('E_BOOM');
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.ASSISTANT });
  });

  it('projects a non-anchor compact message into a divider row and a body copy', () => {
    const compact = phased(
      buildMessage({
        id: 'compact',
        status: MessageStatus.SUCCESS,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'middle body',
        },
        attrs: { compact: { status: 'compacted' } },
      })
    );
    const marked = buildMessage({
      id: 'answer',
      message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
      attrs: { answer_phase: 'answer' },
    });
    const items = buildMessageDisplayItems([
      phasedUser(),
      phased(toolCallAssistant('tool-call')),
      compact,
      marked,
    ]);

    expect(items).toHaveLength(5);
    const divider = visible(items, 2);
    expect(divider.message.id).toBe('compact');
    expect(divider.message.attrs?.compact).toEqual({ status: 'compacted' });
    expect(divider.message.message).toEqual({
      role: OpenAIMessageRole.ASSISTANT,
    });

    const copyGroup = collapsed(items, 3);
    expect(copyGroup.processCopyIds).toEqual(['compact']);
    expect(copyGroup.messages[0].id).toBe('compact');
    expect(copyGroup.messages[0].attrs?.compact).toBeUndefined();
    expect(copyGroup.messages[0].message.content).toBe('middle body');
    expect(visible(items, 4).message.id).toBe('answer');
  });

  it('clears a non-terminal compact error from the outside divider row', () => {
    const compactError = phased(
      buildMessage({
        id: 'compact-error',
        status: MessageStatus.FAILED,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'oops',
        },
        attrs: {
          compact: { status: 'compacted' },
          error_message: 'mid-turn',
          error_code: 'E_MID',
          error_status: 500,
        },
      })
    );
    const items = buildMessageDisplayItems([
      phasedUser(),
      compactError,
      phased(toolCallAssistant('recovered')),
      buildMessage({
        id: 'answer',
        message: { role: OpenAIMessageRole.ASSISTANT, content: 'Done' },
        attrs: { answer_phase: 'answer' },
      }),
    ]);

    const divider = visible(items, 1);
    expect(divider.message.id).toBe('compact-error');
    expect(divider.message.attrs?.compact).toEqual({ status: 'compacted' });
    expect(divider.message.attrs?.error_message).toBeUndefined();
    expect(divider.message.attrs?.error_code).toBeUndefined();
    expect(divider.message.attrs?.error_status).toBeUndefined();
    expect(divider.message.status).not.toBe(MessageStatus.FAILED);
    expect(divider.message.message).toEqual({
      role: OpenAIMessageRole.ASSISTANT,
    });

    const copyGroup = collapsed(items, 2);
    expect(copyGroup.processCopyIds).toEqual(['compact-error']);
    expect(copyGroup.messages[0].attrs?.error_message).toBe('mid-turn');
    expect(copyGroup.messages[0].message.content).toBe('oops');
  });

  it('renders the answer divider only on the answer row', () => {
    const marked = buildMessage({
      id: 'answer',
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'Done',
        reasoning_content: 'thinking',
      },
      attrs: {
        answer_phase: 'answer',
        compact: { status: 'compacted' },
      },
    });
    const items = buildMessageDisplayItems([phasedUser(), marked]);

    expect(items).toHaveLength(3);
    const process = collapsed(items, 1);
    expect(process.messages[0].message.reasoning_content).toBe('thinking');
    expect(process.messages[0].message.content).toBeUndefined();
    expect(process.messages[0].attrs?.compact).toBeUndefined();
    expect(visible(items, 2).message.attrs?.compact).toEqual({
      status: 'compacted',
    });
  });

  it('keeps a compact stopped anchor as the group final message and process copy', () => {
    const compactAssistant = phased(
      buildMessage({
        id: 'compact-assistant',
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
      })
    );
    const stoppedTool = phased(
      toolResult('stopped-tool', {
        status: MessageStatus.STOPPED,
        attrs: { turn_status: 'stopped' },
      })
    );
    const items = buildMessageDisplayItems([
      phasedUser(),
      compactAssistant,
      stoppedTool,
    ]);

    expect(items).toHaveLength(3);
    const process = collapsed(items, 1);
    expect(process.stopped).toBe(true);
    expect(process.messages.map(message => message.id)).toEqual([
      'compact-assistant',
      'stopped-tool',
    ]);
    expect(process.finalMessage).toBe(process.messages[0]);
    expect(process.finalMessage.id).toBe('compact-assistant');
    expect(process.processCopyIds).toEqual(['compact-assistant']);
    expect(process.messages[0].attrs?.compact).toBeUndefined();
    expect(process.messages[0].message.content).toBe('streaming tools');
    expect(process.messages[0].message.tool_calls).toHaveLength(1);

    const row = visible(items, 2);
    expect(row.stoppedAnswer).toBe(true);
    expect(row.message.id).toBe('compact-assistant');
    expect(row.message.attrs?.compact).toEqual({ status: 'compacted' });
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.ASSISTANT });
  });

  it('anchors a compact failed continuation after a promoted answer', () => {
    const promoted = buildMessage({
      id: 'answer',
      message: { role: OpenAIMessageRole.ASSISTANT, content: 'Promoted' },
      attrs: { answer_phase: 'answer' },
    });
    const failed = phased(
      buildMessage({
        id: 'compact-failed-continuation',
        status: MessageStatus.FAILED,
        message: {
          role: OpenAIMessageRole.ASSISTANT,
          content: 'continuation body',
        },
        attrs: {
          compact: { status: 'compacting' },
          error_message: 'boom',
        },
      })
    );
    const items = buildMessageDisplayItems([phasedUser(), promoted, failed]);

    expect(items).toHaveLength(4);
    expect(visible(items, 1).message).toBe(promoted);
    const process = collapsed(items, 2);
    expect(process.finalMessage).toBe(process.messages[0]);
    expect(process.finalMessage.id).toBe('compact-failed-continuation');
    expect(process.processCopyIds).toEqual(['compact-failed-continuation']);
    expect(process.messages[0].attrs?.compact).toBeUndefined();
    expect(process.messages[0].message.content).toBe('continuation body');

    const row = visible(items, 3);
    expect(row.message.id).toBe('compact-failed-continuation');
    expect(row.message.attrs?.compact).toEqual({ status: 'compacted' });
    expect(row.message.attrs?.error_message).toBe('boom');
    expect(row.message.message).toEqual({ role: OpenAIMessageRole.ASSISTANT });
  });
});

describe('marker-less pro turns keep the pinned layout', () => {
  it('keeps stopped process bodies visible without a stopped outcome row', () => {
    const items = buildMessageDisplayItems([
      proUser(),
      toolCallAssistant('tool-call'),
      buildMessage({
        id: 'stopped',
        status: MessageStatus.STOPPED,
        message: { role: OpenAIMessageRole.ASSISTANT },
      }),
    ]);
    expect(
      items.map(item =>
        item.type === 'message' ? item.message.id : item.messages.map(m => m.id)
      )
    ).toEqual(['user', ['tool-call', 'stopped']]);
    expect(collapsed(items, 1).stopped).toBeUndefined();
  });

  it('keeps compact messages pinned with their body outside the disclosure', () => {
    const compact = buildMessage({
      id: 'compact',
      message: {
        role: OpenAIMessageRole.ASSISTANT,
        content: 'middle body',
      },
      attrs: { compact: { status: 'compacted' } },
    });
    const items = buildMessageDisplayItems([
      proUser(),
      toolCallAssistant('tool-call'),
      compact,
      answer('final-answer', 'Done'),
    ]);
    expect(visible(items, 2).message).toBe(compact);
    expect(visible(items, 2).message.message.content).toBe('middle body');
  });
});

describe('phase-aware message index', () => {
  function userWithContent(id = 'user', content = 'Question?') {
    return buildMessage({
      id,
      message: { role: OpenAIMessageRole.USER, content },
    });
  }

  it('indexes the newest marked answer of a phased turn', () => {
    expect(
      buildMessageIndexItems([
        userWithContent(),
        phased(answer('interim', 'Let me check that.')),
        buildMessage({
          id: 'answer',
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Answer.' },
          attrs: { answer_phase: 'answer' },
        }),
      ])
    ).toEqual([
      {
        answerMessageId: 'answer',
        id: 'user',
        targetMessageId: 'user',
        query: 'Question?',
        answer: 'Answer.',
      },
    ]);
  });

  it('does not index interim process text while the answer is missing or streaming', () => {
    expect(
      buildMessageIndexItems([
        userWithContent(),
        phased(answer('interim', 'Let me check that.')),
      ])
    ).toEqual([]);
    expect(
      buildMessageIndexItems([
        userWithContent(),
        phased(answer('interim', 'Let me check that.')),
        buildMessage({
          id: 'answer',
          status: MessageStatus.STREAMING,
          message: { role: OpenAIMessageRole.ASSISTANT },
          attrs: { answer_phase: 'answer' },
        }),
      ])
    ).toEqual([]);
  });

  it('never falls back to an older marked answer', () => {
    expect(
      buildMessageIndexItems([
        userWithContent(),
        buildMessage({
          id: 'older-answer',
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Older' },
          attrs: { answer_phase: 'answer' },
        }),
        buildMessage({
          id: 'newest-answer',
          status: MessageStatus.STREAMING,
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Partial' },
          attrs: { answer_phase: 'answer' },
        }),
      ])
    ).toEqual([]);
  });

  it('excludes a FAILED newest answer stamped as stopped', () => {
    expect(
      buildMessageIndexItems([
        userWithContent(),
        buildMessage({
          id: 'answer',
          status: MessageStatus.FAILED,
          message: { role: OpenAIMessageRole.ASSISTANT, content: 'Half' },
          attrs: {
            answer_phase: 'answer',
            turn_status: 'stopped',
            error_message: 'boom',
          },
        }),
      ])
    ).toEqual([]);
  });

  it('does not index stopped process assistants', () => {
    expect(
      buildMessageIndexItems([
        userWithContent(),
        phased(
          buildMessage({
            id: 'stopped-process',
            status: MessageStatus.STOPPED,
            message: { role: OpenAIMessageRole.ASSISTANT, content: 'Half' },
          })
        ),
      ])
    ).toEqual([]);
  });

  it('keeps legacy turns on the last final answer', () => {
    expect(
      buildMessageIndexItems([
        userWithContent(),
        answer('interim', 'Legacy interim'),
        answer('final', 'Legacy answer'),
      ])
    ).toEqual([
      {
        answerMessageId: 'final',
        id: 'user',
        targetMessageId: 'user',
        query: 'Question?',
        answer: 'Legacy answer',
      },
    ]);
  });

  it('does not pair answers across an image-only prompt', () => {
    expect(
      buildMessageIndexItems([
        userWithContent('user-1', 'First?'),
        answer('answer-1', 'First answer.'),
        buildMessage({
          id: 'user-2',
          message: { role: OpenAIMessageRole.USER },
        }),
        answer('answer-2', 'Second answer.'),
      ])
    ).toEqual([
      {
        answerMessageId: 'answer-1',
        id: 'user-1',
        targetMessageId: 'user-1',
        query: 'First?',
        answer: 'First answer.',
      },
    ]);
  });
});

describe('isLatestTurnGenerating', () => {
  it('stays live across a model-call boundary in a phased turn', () => {
    expect(
      isLatestTurnGenerating([
        phasedUser(),
        phased(toolCallAssistant('tool-call')),
        phased(toolResult('tool-result')),
      ])
    ).toBe(true);
  });

  it('stays live while the phased answer streams', () => {
    expect(
      isLatestTurnGenerating([
        phasedUser(),
        phased(toolCallAssistant('tool-call')),
        phased(toolResult('tool-result')),
        phased(
          answer('streaming', 'Writing', { status: MessageStatus.STREAMING }),
          'answer'
        ),
      ])
    ).toBe(true);
  });

  it('ends when the phased answer succeeds', () => {
    expect(
      isLatestTurnGenerating([
        phasedUser(),
        phased(toolCallAssistant('tool-call')),
        phased(toolResult('tool-result')),
        phased(answer('final', 'Done'), 'answer'),
      ])
    ).toBe(false);
  });

  it('stays live across a model-call boundary in a legacy turn', () => {
    expect(
      isLatestTurnGenerating([
        basicUser(),
        toolCallAssistant('tool-call'),
        toolResult('tool-result'),
      ])
    ).toBe(true);
  });

  it('ends when the legacy final answer succeeds', () => {
    expect(
      isLatestTurnGenerating([
        basicUser(),
        toolCallAssistant('tool-call'),
        toolResult('tool-result'),
        answer('final', 'Done'),
      ])
    ).toBe(false);
  });

  it('ends at a pending approval instead of covering the decision UI', () => {
    const pending = toolCallAssistant('tool-call', {
      attrs: {
        tool_call: {
          status: 'success',
          interrupts: [{ args: {}, name: 'web_search', decisions: [] }],
        },
      },
    });
    expect(isLatestTurnGenerating([phasedUser(), phased(pending)])).toBe(false);
  });

  it('ends when the turn failed before an answer', () => {
    expect(
      isLatestTurnGenerating([
        phasedUser(),
        phased(
          toolCallAssistant('tool-call', {
            status: MessageStatus.FAILED,
            attrs: { error_message: 'Agent failed' },
          })
        ),
      ])
    ).toBe(false);
  });

  it('ends when the last response stopped', () => {
    expect(
      isLatestTurnGenerating([
        phasedUser(),
        phased(answer('stopped', '', { status: MessageStatus.STOPPED })),
      ])
    ).toBe(false);
  });

  it('treats a request without a reply as live until the caller excludes it', () => {
    expect(isLatestTurnGenerating([proUser()])).toBe(true);
  });

  it('ignores an older completed turn under a new question', () => {
    expect(
      isLatestTurnGenerating([
        phasedUser('user-1'),
        phased(answer('answer-1', 'Done'), 'answer'),
        phasedUser('user-2'),
      ])
    ).toBe(true);
  });
});

describe('isLatestTurnGenerating around answer rows', () => {
  it('stays live when the answer call emitted another tool round', () => {
    expect(
      isLatestTurnGenerating([
        phasedUser(),
        phased(toolCallAssistant('call-1')),
        phased(toolResult('tool-1')),
        phased(answer('first-answer', 'Let me check.'), 'answer'),
        phased(toolCallAssistant('call-2')),
        phased(toolResult('tool-2')),
      ])
    ).toBe(true);
  });

  it('stays live in a legacy turn whose draft answer precedes a tool round', () => {
    expect(
      isLatestTurnGenerating([
        basicUser(),
        toolCallAssistant('call-1'),
        toolResult('tool-1'),
        answer('draft', 'Let me check.'),
        toolCallAssistant('call-2'),
        toolResult('tool-2'),
      ])
    ).toBe(true);
  });

  it('ignores a compact divider after the terminal answer', () => {
    expect(
      isLatestTurnGenerating([
        phasedUser(),
        phased(answer('final', 'Done'), 'answer'),
        buildMessage({
          id: 'compact',
          message: { role: OpenAIMessageRole.ASSISTANT },
          attrs: { compact: { status: 'compacted' } },
        }),
      ])
    ).toBe(false);
  });
});

describe('isConversationGenerating', () => {
  const boundary = [
    phasedUser(),
    phased(toolCallAssistant('tool-call')),
    phased(toolResult('tool-result')),
  ];

  it('stays generating across a boundary while the stream is active', () => {
    expect(
      isConversationGenerating({ streamActive: true, messages: boundary })
    ).toBe(true);
  });

  it('does not infer generation from idle history alone', () => {
    expect(
      isConversationGenerating({ streamActive: false, messages: boundary })
    ).toBe(false);
  });

  it('ends when the terminal answer arrives, even with the stream attached', () => {
    expect(
      isConversationGenerating({
        streamActive: true,
        messages: [...boundary, phased(answer('final', 'Done'), 'answer')],
      })
    ).toBe(false);
  });

  it('keeps a streaming last message generating without an active stream', () => {
    expect(
      isConversationGenerating({
        streamActive: false,
        messages: [
          phasedUser(),
          phased(
            answer('streaming', 'Writing', { status: MessageStatus.STREAMING }),
            'answer'
          ),
        ],
      })
    ).toBe(true);
  });

  it('does not cover a pending approval', () => {
    const pending = phased(
      toolCallAssistant('tool-call', {
        attrs: {
          tool_call: {
            status: 'success',
            interrupts: [{ args: {}, name: 'web_search', decisions: [] }],
          },
        },
      })
    );
    expect(
      isConversationGenerating({
        streamActive: true,
        messages: [phasedUser(), pending],
      })
    ).toBe(false);
  });
});

describe('completedFeedbackAnswers', () => {
  const a = buildMessage({
    id: 'a',
    message: { role: OpenAIMessageRole.ASSISTANT, content: 'reply' },
    attrs: { answer_phase: 'answer' },
  });
  it('waits for the stream to settle and only enables the final answer', () => {
    const process = {
      ...a,
      id: 'process',
      attrs: { answer_phase: 'process' as const },
    };
    expect(completedFeedbackAnswers([process], false)).toEqual([]);
    expect(completedFeedbackAnswers([process, a], true)).toEqual([]);
    expect(completedFeedbackAnswers([process, a], false)).toEqual([a]);
    expect(
      completedFeedbackAnswers(
        [a, { ...process, status: MessageStatus.FAILED }],
        false
      )
    ).toEqual([]);
  });

  it.each([
    MessageStatus.FAILED,
    MessageStatus.STOPPED,
    MessageStatus.INTERRUPTED,
    MessageStatus.PENDING,
    MessageStatus.STREAMING,
  ])('excludes %s rows even with feedback', status => {
    expect(
      completedFeedbackAnswers(
        [{ ...a, status, feedback: { state: 'like', revision: 1 } }],
        false
      )
    ).toEqual([]);
  });
  it('excludes local drafts, stopped, empty and failed replies', () => {
    for (const attrs of [
      { client_request_id: 'a' },
      { turn_status: 'stopped' as const },
      { error_message: 'failed' },
      { stopped_before_output: true },
    ]) {
      expect(completedFeedbackAnswers([{ ...a, attrs }], false)).toEqual([]);
    }
    expect(
      completedFeedbackAnswers(
        [{ ...a, message: { ...a.message, content: ' ' } }],
        false
      )
    ).toEqual([]);
  });
});
