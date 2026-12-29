/** @jest-environment-options {"customExportConditions": ["browser"]} */

jest.mock('@/const', () => ({
  FORCE_PRIVATE_SEARCH: false,
}));

jest.mock('@/lib/streamTransport', () => ({
  createStreamTransport: jest.fn(),
}));

jest.mock('@/lib/request', () => ({
  http: {},
}));

import { webcrypto } from 'node:crypto';

import posthog from 'posthog-js';

import * as atomicEvents from '@/lib/atomicEvents';
import { beginChat, bindChatMessage } from '@/lib/chatBusinessEvents';
import {
  linkChatTurn,
  observeChatStream,
  recordChatStep,
  resetChatSteps,
} from '@/lib/chatSteps';
import { createStreamTransport } from '@/lib/streamTransport';
import {
  AgentRequestChannel,
  type ChatMessageDisplayPart,
  type IResTypeContext,
  ToolType,
} from '@/page/chat/chat-input/types';
import type { MessageOperator } from '@/page/chat/core/messageOperator';
import { OpenAIMessageRole } from '@/page/chat/core/types/chatResponse';
import type { MessageDetail } from '@/page/chat/core/types/conversation';
import { getCachedMessageDisplayParts } from '@/page/chat/messages/messageDisplayPartsCache';

import { ask, prepareBody, resumeStream } from './utils';

const sessionValues = new Map<string, string>();
const sessionStorageMock: Storage = {
  get length() {
    return sessionValues.size;
  },
  clear: () => sessionValues.clear(),
  getItem: key => sessionValues.get(key) ?? null,
  key: index => Array.from(sessionValues.keys())[index] ?? null,
  removeItem: key => sessionValues.delete(key),
  setItem: (key, value) => sessionValues.set(key, value),
};
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: sessionStorageMock,
});

function selectedResource(): IResTypeContext {
  return {
    type: 'resource',
    resource: {
      id: 'r1',
      name: 'plan.md',
      parent_id: null,
      resource_type: 'file',
      attrs: { original_name: 'plan.md' },
    },
  };
}

describe('chat request body tools', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sessionStorage.clear();
  });

  it('creates pending and error message UUIDs without crypto.randomUUID', async () => {
    const originalCrypto = Object.getOwnPropertyDescriptor(
      globalThis,
      'crypto'
    );
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) },
    });
    try {
      const operator = {
        add: jest.fn(),
        update: jest.fn(),
        error: jest.fn(),
      } as unknown as MessageOperator;
      (createStreamTransport as jest.Mock).mockImplementation(
        (_url, _body, onData) => ({
          start: async () => {
            await onData(
              JSON.stringify({
                response_type: 'bos',
                role: OpenAIMessageRole.USER,
                id: 'accepted-user',
                parentId: '',
              })
            );
            throw new Error('Connection lost');
          },
        })
      );
      await ask(
        'c1',
        'Hi',
        [],
        [],
        AgentRequestChannel.WEB,
        undefined,
        operator,
        '/ask',
        undefined,
        'n1',
        undefined,
        undefined
      ).start();

      const messages = (operator.add as jest.Mock).mock.calls.map(
        ([message]) => message
      );
      const pending = messages.find(message => message.attrs?.pending_query);
      const assistant = messages.find(
        message => message.role === OpenAIMessageRole.ASSISTANT
      );
      const uuidV4 =
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
      expect(pending.id).toMatch(uuidV4);
      expect(pending.attrs.client_request_id).toBe(pending.id);
      expect(assistant.id).toMatch(uuidV4);
      expect(assistant.id).not.toBe(pending.id);
      // Client-only: the local reply must never be used as a server branch.
      expect(assistant.attrs?.client_request_id).toBe(assistant.id);
      expect(operator.error).toHaveBeenCalledWith(
        { response_type: 'error', message: 'Connection lost' },
        assistant.id
      );
    } finally {
      if (originalCrypto)
        Object.defineProperty(globalThis, 'crypto', originalCrypto);
      else Reflect.deleteProperty(globalThis, 'crypto');
      (createStreamTransport as jest.Mock).mockReset();
    }
  });

  it('includes web search when the web search token is selected', () => {
    expect(
      prepareBody(
        'c1',
        '你好你是谁',
        [ToolType.WEB_SEARCH],
        [],
        AgentRequestChannel.WEB,
        undefined,
        '简体中文'
      )
    ).toMatchObject({
      query: '你好你是谁',
      tools: [{ name: ToolType.WEB_SEARCH }],
      enable_thinking: false,
    });
  });

  it('enables thinking when the reasoning token is selected', () => {
    expect(
      prepareBody(
        'c1',
        '分析一下',
        [ToolType.REASONING],
        [],
        AgentRequestChannel.WEB,
        undefined,
        '简体中文'
      )
    ).toMatchObject({
      query: '分析一下',
      enable_thinking: true,
    });
  });

  it('adds private search when resources are selected', () => {
    expect(
      prepareBody(
        'c1',
        '总结 plan.md',
        [],
        [selectedResource()],
        AgentRequestChannel.WEB,
        undefined,
        '简体中文'
      ).tools
    ).toEqual([
      {
        name: ToolType.PRIVATE_SEARCH,
        resources: [
          {
            id: 'r1',
            name: 'plan.md',
            type: 'resource',
            resource_type: 'file',
            attrs: { original_name: 'plan.md' },
          },
        ],
      },
    ]);
  });

  it('includes the current resource without changing selected resources', () => {
    expect(
      prepareBody(
        'c1',
        '总结当前资源',
        [],
        [selectedResource()],
        AgentRequestChannel.WEB,
        undefined,
        '简体中文',
        false,
        'current-resource'
      )
    ).toMatchObject({
      current_resource_id: 'current-resource',
      tools: [{ name: ToolType.PRIVATE_SEARCH }],
    });
  });

  it('keeps composer display parts in frontend attrs and the refresh cache', async () => {
    const displayParts: ChatMessageDisplayPart[] = [
      { type: 'tool', tool: ToolType.WEB_SEARCH },
      { type: 'text', text: '你好' },
    ];
    const messageOperator: MessageOperator = {
      update: jest.fn(),
      add: jest.fn(),
      done: jest.fn(),
      stop: jest.fn(),
      error: jest.fn(),
      activate: jest.fn(),
      getSiblings: jest.fn(() => []),
      getParent: jest.fn(() => ''),
    };

    ask(
      'c1',
      '你好',
      [ToolType.WEB_SEARCH],
      [],
      AgentRequestChannel.WEB,
      undefined,
      messageOperator,
      '/ask',
      '简体中文',
      'n1',
      undefined,
      undefined,
      undefined,
      undefined,
      displayParts
    );

    const [, requestBody, onData] = (createStreamTransport as jest.Mock).mock
      .calls[0];
    await onData(
      JSON.stringify({
        response_type: 'bos',
        role: OpenAIMessageRole.USER,
        id: 'u1',
        parentId: '',
      })
    );

    expect(requestBody).not.toHaveProperty('displayParts');
    expect(messageOperator.update).toHaveBeenCalledWith(
      expect.objectContaining({
        attrs: {
          composer: {
            display_parts: displayParts,
          },
        },
      }),
      'u1'
    );
    expect(getCachedMessageDisplayParts('u1')).toEqual(displayParts);
  });

  it('forwards conversation images on the wizard request body', () => {
    const images = [
      {
        attachment_id: 'att-1',
        url: '/api/v1/namespaces/n1/conversations/c1/attachments/att-1',
        name: 'IMG_8769.PNG',
      },
    ];
    const messageOperator: MessageOperator = {
      update: jest.fn(),
      add: jest.fn(),
      done: jest.fn(),
      stop: jest.fn(),
      error: jest.fn(),
      activate: jest.fn(),
      getSiblings: jest.fn(() => []),
      getParent: jest.fn(() => ''),
    };

    ask(
      'c1',
      '这个图片里有什么？',
      [],
      [],
      AgentRequestChannel.WEB,
      undefined,
      messageOperator,
      '/ask',
      '简体中文',
      'n1',
      undefined,
      undefined,
      undefined,
      undefined,
      [
        { type: 'text', text: '这个图片里有什么？' },
        {
          type: 'image',
          attachment_id: 'att-1',
          name: 'IMG_8769.PNG',
          preview_url: images[0].url,
        },
      ],
      undefined,
      undefined,
      images
    );

    const [, requestBody] = (createStreamTransport as jest.Mock).mock.calls[0];
    expect(requestBody.images).toEqual(images);
    expect(requestBody.query).toBe('这个图片里有什么？');
  });
});

describe('thinking selection request', () => {
  it('forwards opaque selection without legacy or model parameters', () => {
    for (const level of ['low', 'high', 'ultra']) {
      const body = prepareBody(
        'c1',
        'Hi',
        [ToolType.REASONING],
        [],
        AgentRequestChannel.WEB,
        undefined,
        'English',
        true,
        undefined,
        'basic',
        level
      );
      expect(body).toMatchObject({ edition: 'basic', level });
      expect(body).not.toHaveProperty('enable_thinking');
      expect(body).not.toHaveProperty('model');
      expect(body).not.toHaveProperty('parameters');
      expect(body).not.toHaveProperty('reasoning_effort');
    }
  });
});

describe('ask follow-latest and refusals', () => {
  function operator(): MessageOperator {
    return {
      update: jest.fn(),
      add: jest.fn(),
      done: jest.fn(),
      stop: jest.fn(),
      error: jest.fn(),
      activate: jest.fn(),
      getSiblings: jest.fn(() => []),
      getParent: jest.fn(() => ''),
    };
  }

  function start(options: Parameters<typeof ask>[21]) {
    (createStreamTransport as jest.Mock).mockReset();
    (createStreamTransport as jest.Mock).mockReturnValue({
      start: jest.fn(),
      cancel: jest.fn(),
      destroy: jest.fn(),
    });
    const messageOperator = operator();
    const run = ask(
      'c1',
      'hello',
      [],
      [],
      AgentRequestChannel.WEB,
      'answer-1',
      messageOperator,
      '/ask',
      '简体中文',
      'n1',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      options
    );
    const [, requestBody, onData] = (createStreamTransport as jest.Mock).mock
      .calls[0];
    return { run, requestBody, onData, messageOperator };
  }

  it('asks the server to follow the newest message and reports where it landed', async () => {
    const onReparented = jest.fn();
    const { run, requestBody, onData } = start({
      followLatest: true,
      onReparented,
    });

    await onData(
      JSON.stringify({
        response_type: 'bos',
        role: OpenAIMessageRole.USER,
        id: 'q2',
        parentId: 'answer-2',
      })
    );

    expect(requestBody.follow_latest).toBe(true);
    expect(onReparented).toHaveBeenCalledWith('answer-2');
    expect(run.outcome.acceptedMessageId).toBe('q2');
  });

  it('does not report a question that landed where it was asked', async () => {
    const onReparented = jest.fn();
    const { requestBody, onData } = start({ onReparented });

    await onData(
      JSON.stringify({
        response_type: 'bos',
        role: OpenAIMessageRole.USER,
        id: 'q2',
        parentId: 'answer-1',
      })
    );

    expect(requestBody).not.toHaveProperty('follow_latest');
    expect(onReparented).not.toHaveBeenCalled();
  });

  it('reports an interrupt decided elsewhere instead of showing the refusal', async () => {
    const { run, onData, messageOperator } = start({
      reportAlreadyDecided: true,
    });

    await onData(
      JSON.stringify({
        response_type: 'error',
        code: 'interrupt_already_decided',
        message: 'already decided',
      })
    );

    expect(run.outcome).toEqual(
      expect.objectContaining({ failed: true, alreadyDecided: true })
    );
    expect(messageOperator.error).not.toHaveBeenCalled();
  });

  it('defers a decision that was not applied like a pending one', async () => {
    const { run, onData, messageOperator } = start({
      deferPendingInterrupt: true,
    });

    await onData(
      JSON.stringify({
        response_type: 'error',
        code: 'decision_not_applied',
        message: 'not applied',
        message_id: 'decision-d',
        interrupt_count: 2,
      })
    );

    expect(run.outcome.pendingInterrupt).toEqual({
      messageId: 'decision-d',
      count: 2,
    });
    expect(messageOperator.error).not.toHaveBeenCalled();
  });
});

describe('ask preflight refusals for a direct decision send', () => {
  function operator(): MessageOperator {
    return {
      update: jest.fn(),
      add: jest.fn(),
      done: jest.fn(),
      stop: jest.fn(),
      error: jest.fn(),
      activate: jest.fn(),
      getSiblings: jest.fn(() => []),
      getParent: jest.fn(() => ''),
      isUserMessage: () => true,
    };
  }

  function start(options: Parameters<typeof ask>[21]) {
    (createStreamTransport as jest.Mock).mockReset();
    (createStreamTransport as jest.Mock).mockReturnValue({
      start: jest.fn(),
      cancel: jest.fn(),
      destroy: jest.fn(),
    });
    const messageOperator = operator();
    const run = ask(
      'c1',
      '',
      [],
      [],
      AgentRequestChannel.WEB,
      'decision-d',
      messageOperator,
      '/ask',
      '简体中文',
      'n1',
      undefined,
      undefined,
      undefined,
      { decisions: [{ type: 'approve' }] },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      options
    );
    const [, requestBody, onData] = (createStreamTransport as jest.Mock).mock
      .calls[0];
    return { run, requestBody, onData, messageOperator };
  }

  it.each([
    [{ status: 400, code: 'QA_INVALID' }, 'turn_ended', 'failed'],
    [{ code: 'ERR_NETWORK' }, 'stream_interrupted', undefined],
  ])(
    'records how a request under an answered question ends (%j)',
    async (failure, step, outcome) => {
      resetChatSteps();
      linkChatTurn('decision-d', 'first-request');
      const capture = jest.spyOn(atomicEvents, 'captureAtomic');
      const { run, onData } = start({ trigger: 'regenerate' });
      const transport = (createStreamTransport as jest.Mock).mock.results.at(
        -1
      )?.value;
      transport.start = async () => {
        await onData(
          JSON.stringify({
            response_type: 'bos',
            role: OpenAIMessageRole.ASSISTANT,
            id: 'answer-2',
            // Sent without a request ID, so the server names the run.
            attrs: { turn_id: 'decision-d', turn_run_id: 'server-run' },
          })
        );
        throw Object.assign(new Error('Refused'), failure);
      };
      await run.start();
      const steps = capture.mock.calls.map(
        ([, props]) => props as Record<string, unknown>
      );
      expect(steps.at(-1)).toMatchObject({ step, turn_id: 'decision-d' });
      expect(steps.at(-1)?.outcome).toBe(outcome);
      expect(steps.filter(item => item.step === step)).toHaveLength(1);
      expect(new Set(steps.map(item => item.request_id)).size).toBe(1);
      expect(steps[0].request_id).not.toBe('first-request');
      capture.mockRestore();
    }
  );

  it.each([
    ['retry', 'retry', false],
    [undefined, 'approval', undefined],
  ] as const)(
    'tells a decision sent again (%s) from the first one',
    async (trigger, expected, isAuto) => {
      resetChatSteps();
      const capture = jest.spyOn(atomicEvents, 'captureAtomic');
      // The first attempt already ended under the same decision message.
      const first = start({});
      await first.run.start();
      await first.onData(JSON.stringify({ response_type: 'done' }));
      capture.mockClear();

      const { run, onData } = start({ trigger });
      await run.start();
      await onData(
        JSON.stringify({
          response_type: 'bos',
          role: OpenAIMessageRole.ASSISTANT,
          id: `answer-${expected}`,
          attrs: { turn_id: 'decision-d' },
        })
      );
      await onData(JSON.stringify({ response_type: 'done' }));
      const steps = capture.mock.calls.map(
        ([, props]) => props as Record<string, unknown>
      );
      expect(steps[0].step).toBe('approval_submitted');
      expect(steps.at(-1)).toMatchObject({
        step: 'turn_ended',
        outcome: 'success',
      });
      for (const step of steps) {
        expect(step.trigger).toBe(expected);
        expect(step.is_auto).toBe(isAuto);
      }
      capture.mockRestore();
    }
  );

  it('reports an interrupt decided elsewhere despite the seeded parent', async () => {
    const { run, onData, messageOperator } = start({
      reportAlreadyDecided: true,
    });

    await onData(
      JSON.stringify({
        response_type: 'error',
        code: 'interrupt_already_decided',
        message: 'already decided',
      })
    );

    expect(run.outcome).toEqual(
      expect.objectContaining({ failed: true, alreadyDecided: true })
    );
    expect(messageOperator.error).not.toHaveBeenCalled();
  });

  it('reports a pending or unapplied decision despite the seeded parent', async () => {
    const { run, onData, messageOperator } = start({
      deferPendingInterrupt: true,
    });

    await onData(
      JSON.stringify({
        response_type: 'error',
        code: 'decision_not_applied',
        message: 'not applied',
        message_id: 'decision-d',
        interrupt_count: 1,
      })
    );

    expect(run.outcome.pendingInterrupt).toEqual({
      messageId: 'decision-d',
      count: 1,
    });
    expect(messageOperator.error).not.toHaveBeenCalled();
  });

  it('does not intercept refusals after the server accepted the request', async () => {
    const { run, onData, messageOperator } = start({
      reportAlreadyDecided: true,
    });

    await onData(
      JSON.stringify({
        response_type: 'bos',
        role: OpenAIMessageRole.USER,
        id: 'question-2',
        parentId: 'decision-d',
      })
    );
    await onData(
      JSON.stringify({
        response_type: 'error',
        code: 'interrupt_already_decided',
        message: 'already decided',
        id: 'question-2',
      })
    );

    expect(run.outcome.alreadyDecided).toBeUndefined();
    expect(messageOperator.error).toHaveBeenCalled();
  });
});

describe('stopStream acknowledgement', () => {
  it('does not mark local messages stopped before the server accepts cancellation', async () => {
    const { stopStream } = await import('./utils');
    let accept!: () => void;
    const cancel = jest.fn(
      () =>
        new Promise<void>(resolve => {
          accept = resolve;
        })
    );
    const operator = { stop: jest.fn() } as unknown as MessageOperator;
    const setLoading = jest.fn();
    const pending = stopStream({
      cancel,
      cancelUrl: '/cancel',
      conversationId: 'c',
      messageId: 'tool',
      messageOperator: operator,
      setLoading,
    });
    expect(operator.stop).not.toHaveBeenCalled();
    accept();
    await pending;
    expect(operator.stop).toHaveBeenCalledWith('tool');
    expect(setLoading).toHaveBeenCalledWith(false);
  });
  it('keeps local status unchanged when cancellation fails', async () => {
    const { stopStream } = await import('./utils');
    const operator = { stop: jest.fn() } as unknown as MessageOperator;
    await expect(
      stopStream({
        cancel: async () => {
          throw new Error('offline');
        },
        cancelUrl: '/cancel',
        conversationId: 'c',
        messageOperator: operator,
        setLoading: jest.fn(),
      })
    ).rejects.toThrow('offline');
    expect(operator.stop).not.toHaveBeenCalled();
  });
});

describe('ask transport completion', () => {
  it.each([
    ['done', false],
    [undefined, true],
  ])(
    'distinguishes terminal %s from a clean truncated response',
    async (terminal, interrupted) => {
      (createStreamTransport as jest.Mock).mockReturnValue({
        start: async () => undefined,
        getLastResponseType: () => terminal,
        isDetached: () => false,
      });
      const operator = {
        add: jest.fn(),
        update: jest.fn(),
        error: jest.fn(),
      } as unknown as MessageOperator;
      const stream = ask(
        'c1',
        'hello',
        [],
        [],
        AgentRequestChannel.WEB,
        undefined,
        operator,
        '/ask',
        undefined,
        'n1',
        undefined,
        undefined
      );
      await stream.start();
      expect(Boolean(stream.outcome.transientError)).toBe(interrupted);
      expect(operator.error).not.toHaveBeenCalled();
    }
  );

  it('does not restart an intentionally detached reader after a page takes ownership', async () => {
    (createStreamTransport as jest.Mock).mockReturnValue({
      start: async () => undefined,
      getLastResponseType: () => undefined,
      isDetached: () => true,
    });
    const operator = {
      add: jest.fn(),
      update: jest.fn(),
      error: jest.fn(),
    } as unknown as MessageOperator;
    const stream = ask(
      'c1',
      'hello',
      [],
      [],
      AgentRequestChannel.WEB,
      undefined,
      operator,
      '/ask',
      undefined,
      'n1',
      undefined,
      undefined
    );
    await stream.start();
    expect(stream.outcome.transientError).toBeUndefined();
  });
});

test('forwards the recovery onOpen callback after telemetry context', () => {
  const onOpen = jest.fn();
  (createStreamTransport as jest.Mock).mockReturnValue({
    start: async () => {},
  });
  resumeStream(
    'c',
    {} as MessageOperator,
    '/resume',
    'cursor',
    { channel: 'web' },
    onOpen
  );
  (createStreamTransport as jest.Mock).mock.calls.at(-1)?.[4]();
  expect(onOpen).toHaveBeenCalledTimes(1);
});

it('resumes with the click of the turn on screen among several unfinished ones', () => {
  resetChatSteps();
  const capture = jest.spyOn(posthog, 'capture').mockReturnValue(undefined);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: sessionStorageMock,
  });
  posthog.__loaded = true;
  const message = (id: string, role: string, attrs = {}) =>
    ({ id, message: { role }, attrs }) as unknown as MessageDetail;
  const clickOf = (context: Parameters<typeof resumeStream>[4]) => {
    resumeStream('several', {} as MessageOperator, '/resume', '1', context);
    return (createStreamTransport as jest.Mock).mock.calls.at(-1)?.[5];
  };
  beginChat('r1', 'several', 'conversation', 'c1');
  beginChat('r2', 'several', 'conversation', 'c2');
  expect(clickOf({ requestId: 'r2' })).toBe('c2');
  expect(
    clickOf({ leaf: message('u1', 'user', { client_request_id: 'r1' }) })
  ).toBe('c1');
  linkChatTurn('u2', 'r2');
  expect(clickOf({})).toBeUndefined();
  // The run of the first message went on to answer the added one.
  linkChatTurn('u1', 'r1');
  const added = message('u2', 'user', { turn_id: 'u1' });
  expect(
    clickOf({
      requestId: 'r1',
      leaf: { ...added, parent_id: 'u1' },
      mapping: { u1: message('u1', 'user') },
    })
  ).toBe('c2');
  expect(clickOf({ leaf: message('a2', 'assistant', { turn_id: 'u2' }) })).toBe(
    'c2'
  );
  // Another run answers the first message.
  const foreign = { turn_id: 'u1', turn_run_id: 'elsewhere' };
  expect(
    clickOf({
      requestId: 'r1',
      leaf: { ...message('b1', 'assistant', foreign), parent_id: 'u1' },
      mapping: { u1: message('u1', 'user') },
    })
  ).toBeUndefined();

  // An answered approval has a click, but no conversation turn of its own.
  linkChatTurn('decision', 'approval');
  const approval = { requestId: 'approval', clickEventId: 'c3' };
  observeChatStream(approval).requested(true);
  expect(clickOf({ leaf: message('decision', 'user') })).toBe('c3');
  // Unreadable storage must not keep the stream from resuming.
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const read = jest.spyOn(sessionStorage, 'getItem').mockReturnValue('{');
  const { length } = (createStreamTransport as jest.Mock).mock.calls;
  expect(clickOf({})).toBeUndefined();
  expect(createStreamTransport).toHaveBeenCalledTimes(length + 1);
  read.mockRestore();
  log.mockRestore();
  posthog.__loaded = false;
  Reflect.deleteProperty(globalThis, 'localStorage');
  sessionStorage.clear();
  capture.mockRestore();
});

it('a resumed message added elsewhere does not take the click of the turn before it', async () => {
  resetChatSteps();
  const capture = jest.spyOn(atomicEvents, 'captureAtomic');
  const sent = jest.spyOn(posthog, 'capture').mockReturnValue(undefined);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: sessionStorageMock,
  });
  posthog.__loaded = true;
  beginChat('r1', 'c1', 'conversation', 'p1');
  linkChatTurn('u1', 'r1');
  const attrs = { turn_id: 'u1' };
  const u2 = {
    id: 'u2',
    parent_id: 'u1',
    message: { role: 'user' },
    attrs: { ...attrs, client_request_id: 'r2' },
  } as unknown as MessageDetail;
  const u1 = { id: 'u1', message: { role: 'user' } } as MessageDetail;
  const operator = {
    add: jest.fn(),
    update: jest.fn(),
    done: jest.fn(),
  } as unknown as MessageOperator;
  (createStreamTransport as jest.Mock).mockClear();
  capture.mockClear();
  resumeStream('c1', operator, '/resume', '1', {
    requestId: 'r1',
    leaf: u2,
    mapping: { u1, u2 },
  });
  const [, , onData, , , click] = (createStreamTransport as jest.Mock).mock
    .calls[0];
  expect(click).toBeUndefined();
  for (const frame of [
    {
      response_type: 'bos',
      role: 'assistant',
      id: 'a2',
      parentId: 'u2',
      attrs,
    },
    { response_type: 'delta', id: 'a2', message: { content: 'Hi' } },
    { response_type: 'eos', id: 'a2' },
    { response_type: 'done' },
  ])
    await onData(JSON.stringify(frame));
  expect(
    capture.mock.calls.map(([, props, options]) => [
      (props as { request_id?: string }).request_id,
      options?.parentEventId,
    ])
  ).toEqual(Array(3).fill(['r2', null]));
  posthog.__loaded = false;
  Reflect.deleteProperty(globalThis, 'localStorage');
  sessionStorage.clear();
  sent.mockRestore();
  capture.mockRestore();
});

it('leaves a message added to the run with its own request', async () => {
  resetChatSteps();
  const capture = jest.spyOn(atomicEvents, 'captureAtomic');
  (createStreamTransport as jest.Mock).mockReset();
  (createStreamTransport as jest.Mock).mockReturnValue({ start: jest.fn() });
  const run = ask(
    'c1',
    'First',
    [],
    [],
    AgentRequestChannel.WEB,
    undefined,
    {
      update: jest.fn(),
      add: jest.fn(),
      done: jest.fn(),
    } as unknown as MessageOperator,
    '/ask',
    '简体中文',
    'n1',
    undefined,
    undefined
  );
  const onData = (createStreamTransport as jest.Mock).mock.calls[0][2];
  linkChatTurn('u2', 'added');
  await run.start();
  const bos = (id: string, role: string, attrs: object) =>
    onData(JSON.stringify({ response_type: 'bos', id, role, attrs }));
  await bos('u1', 'user', { client_request_id: run.outcome.requestId });
  await bos('u2', 'user', { client_request_id: 'added', turn_id: 'u1' });
  await bos('a2', 'assistant', { turn_id: 'u1' });
  await onData(
    JSON.stringify({
      response_type: 'delta',
      id: 'a2',
      message: { content: 'Hi' },
      attrs: { answer_phase: 'answer' },
    })
  );
  const final = capture.mock.calls
    .map(([, props]) => props as Record<string, unknown>)
    .find(item => item.step === 'final_started');
  expect(final).toMatchObject({ request_id: 'added', turn_id: 'u2' });
  capture.mockRestore();
});

it.each(['kept', 'reloaded'])(
  'resumes a reply that only the snapshot opened (%s)',
  async memory => {
    resetChatSteps();
    const capture = jest.spyOn(atomicEvents, 'captureAtomic');
    const sent = jest.spyOn(posthog, 'capture').mockReturnValue(undefined);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: sessionStorageMock,
    });
    posthog.__loaded = true;
    try {
      for (const [request, user, click] of [
        ['r1', 'u1', 'c1'],
        ['r2', 'u2', 'c2'],
      ]) {
        beginChat(request, 'several', 'conversation', click);
        recordChatStep('loading', { requestId: request, clickEventId: click });
        bindChatMessage(request, user, 'user');
      }
      if (memory === 'reloaded') resetChatSteps();
      const row = (id: string, role: string, parent_id = '', attrs = {}) =>
        ({
          id,
          parent_id,
          message: { role, content: 'Hi' },
          attrs,
        }) as unknown as MessageDetail;
      const leaf = row('a2', 'assistant', 'u2', { turn_id: 'u2' });
      capture.mockClear();
      resumeStream('several', {} as MessageOperator, '/resume', '$', {
        leaf,
        mapping: { a2: leaf, u2: row('u2', 'user') },
      });
      const [, , onData, , , click] = jest
        .mocked(createStreamTransport)
        .mock.calls.at(-1)!;
      expect(click).toBe('c2');
      await onData(JSON.stringify({ response_type: 'done' }));
      expect(
        capture.mock.calls.map(([, props]) => props as Record<string, unknown>)
      ).toMatchObject([
        {
          step: 'turn_ended',
          request_id: 'r2',
          turn_id: 'u2',
          message_id: 'a2',
        },
      ]);
    } finally {
      posthog.__loaded = false;
      Reflect.deleteProperty(globalThis, 'localStorage');
      sessionStorage.clear();
      sent.mockRestore();
      capture.mockRestore();
    }
  }
);

it('keeps an answer started elsewhere apart when joining at its tool', async () => {
  resetChatSteps();
  const capture = jest.spyOn(atomicEvents, 'captureAtomic');
  recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
  linkChatTurn('u1', 'r1');
  const frame = (item: object) => item as Parameters<typeof first.frame>[0];
  const first = observeChatStream({ requestId: 'r1' });
  first.frame(
    frame({ response_type: 'bos', id: 'a1', role: 'assistant', parentId: 'u1' })
  );
  first.frame(frame({ response_type: 'done' }));
  capture.mockClear();
  const attrs = { turn_id: 'u1', turn_run_id: 'elsewhere' };
  const row = (id: string, role: string, parent_id = '', extra = {}) =>
    ({
      id,
      parent_id,
      message: { role, content: '' },
      attrs: extra,
    }) as unknown as MessageDetail;
  const leaf = row('t2', 'tool', 'p2', attrs);
  const operator = {
    add: jest.fn(),
    update: jest.fn(),
    done: jest.fn(),
  } as unknown as MessageOperator;
  resumeStream('conv', operator, '/resume', '123-4', {
    leaf,
    mapping: {
      u1: row('u1', 'user', '', { client_request_id: 'r1' }),
      p2: row('p2', 'assistant', 'u1', attrs),
      t2: leaf,
    },
  });
  const onData = jest.mocked(createStreamTransport).mock.calls.at(-1)![2];
  for (const item of [
    {
      response_type: 'bos',
      id: 'a2',
      role: 'assistant',
      parentId: 't2',
      attrs: { ...attrs, answer_phase: 'answer' },
    },
    { response_type: 'delta', id: 'a2', message: { content: 'Hi' } },
    { response_type: 'eos', id: 'a2' },
    { response_type: 'done' },
  ])
    await onData(JSON.stringify(item));
  expect(
    capture.mock.calls.map(([, props, options]) => [
      (props as Record<string, unknown>).step,
      (props as Record<string, unknown>).request_id,
      options?.parentEventId,
    ])
  ).toEqual([
    ['final_started', undefined, null],
    ['final_ended', undefined, null],
    ['turn_ended', undefined, null],
  ]);
  capture.mockRestore();
});

it.each(['t2', 'u2'] as const)(
  'stopping after a late tool result ends the message on screen too (%s)',
  async leaf => {
    resetChatSteps();
    const capture = jest.spyOn(atomicEvents, 'captureAtomic');
    for (const n of [1, 2]) {
      recordChatStep('loading', { requestId: `r${n}`, clickEventId: `c${n}` });
      linkChatTurn(`u${n}`, `r${n}`);
    }
    const attrs = { turn_id: 'u1' };
    const row = (id: string, role: string, parent_id = '') =>
      ({
        id,
        parent_id,
        message: { role, content: '' },
        attrs,
      }) as unknown as MessageDetail;
    const mapping = {
      u1: row('u1', 'user'),
      p1: row('p1', 'assistant', 'u1'),
      t1: row('t1', 'tool', 'p1'),
      u2: row('u2', 'user', 't1'),
      p2: row('p2', 'assistant', 'u2'),
      t2: row('t2', 'tool', 'p2'),
    };
    jest.mocked(createStreamTransport).mockReturnValue({
      start: jest.fn(),
      cancel: jest.fn(),
    } as unknown as ReturnType<typeof createStreamTransport>);
    const operator = { update: jest.fn() } as unknown as MessageOperator;
    const resumed = resumeStream('conv', operator, '/resume', '1-20', {
      requestId: 'r2',
      leaf: mapping[leaf],
      mapping,
    });
    // The first tool went on in the background.
    await jest
      .mocked(createStreamTransport)
      .mock.calls.at(-1)![2](
        JSON.stringify({
          response_type: 'delta',
          id: 't1',
          message: { tool_call_id: 'call' },
          attrs: { tool_call: { status: 'success' } },
        })
      );
    if (leaf === 't2')
      for (const status of ['running', 'success'])
        await jest
          .mocked(createStreamTransport)
          .mock.calls.at(-1)![2](
            JSON.stringify({
              response_type: 'delta',
              id: 't2',
              message: {},
              attrs: { tool_call: { status } },
            })
          );
    await resumed.cancel();
    expect(
      capture.mock.calls
        .map(([, props]) => props as Record<string, unknown>)
        .filter(item => item.step === 'turn_ended')
        .map(item => [
          item.request_id,
          item.turn_id,
          item.message_id,
          item.outcome,
        ])
    ).toEqual([
      ['r1', 'u1', 'p1', 'cancelled'],
      ['r2', 'u2', leaf, 'cancelled'],
    ]);
    expect(
      capture.mock.calls
        .map(([, props]) => props as Record<string, unknown>)
        .filter(item => String(item.step).startsWith('tool_'))
        .map(item => [item.step, item.request_id, item.message_id])
    ).toEqual(
      leaf === 't2'
        ? [
            ['tool_started', 'r2', 't2'],
            ['tool_ended', 'r2', 't2'],
          ]
        : []
    );
    capture.mockRestore();
  }
);
