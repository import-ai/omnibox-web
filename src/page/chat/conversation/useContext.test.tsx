/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { registerBehaviorRequestStarter } from '@/lib/behaviorRequest';
import * as buttons from '@/lib/buttonInteraction';
import { setPendingChatPayload } from '@/lib/chatBridge';
import * as chatEvents from '@/lib/chatBusinessEvents';
import * as chatSteps from '@/lib/chatSteps';
import { getChatInputDraft } from '@/page/chat/chat-input/chatInputDraft';
import {
  beginChatSubmissionPreparation,
  isChatSubmissionPreparing,
  useChatSubmissionStore,
} from '@/page/chat/chat-input/chatSubmissionStore';
import { WEB_SEARCH_QUERY_TOKEN } from '@/page/chat/chat-input/composerQuery';
import { createComposerState } from '@/page/chat/chat-input/composerState';
import { ChatMode, ToolType } from '@/page/chat/chat-input/types';
import {
  MessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse';
import type { ConversationDetail } from '@/page/chat/core/types/conversation';

import {
  clearConversationCache,
  getCachedConversation,
  setCachedConversation,
} from './conversationCache';
import { PendingDecisionNotRejected } from './pendingDecisionSend';
import * as imageUploads from './uploadConversationImages';
import useContext from './useContext';
import { resetConversationBootstrapState } from './useConversationBootstrap';
import {
  ask,
  beginPendingQuery,
  extractOriginalMessageSettings,
  findFirstMessageWithMissingParent,
  stopStream,
} from './utils';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockFire = jest.fn();
const mockResumeStart = jest.fn();
const mockResumeDestroy = jest.fn();

jest.mock('@/hooks/useApp', () => ({
  __esModule: true,
  default: () => ({ fire: mockFire }),
}));

jest.mock('react-router-dom', () => ({ useParams: () => ({}) }));

jest.mock('@/const', () => ({ FORCE_ASK: false }));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'zh', t: (key: string) => key },
  }),
}));

const mockToastError = jest.fn();
const mockToastInfo = jest.fn();
jest.mock('sonner', () => ({
  toast: {
    error: (...args: unknown[]) => mockToastError(...args),
    info: (...args: unknown[]) => mockToastInfo(...args),
  },
}));

jest.mock('@/lib/request', () => ({
  http: {
    post: (...args: unknown[]) => mockPost(...args),
    get: (url: string, ...args: unknown[]) =>
      url.endsWith('/submissions') && !(args[0] as { params?: object })?.params
        ? Promise.resolve([])
        : mockGet(url, ...args),
  },
}));

jest.mock('@/lib/wizardLang', () => ({ getWizardLang: () => 'zh' }));

jest.mock('@/page/chat/ChatRouteParamsContext', () => ({
  useChatRouteParams: () => ({
    conversationId: 'conversation-a',
    namespaceId: 'namespace-a',
  }),
}));

jest.mock('@/page/chat/useSelectedResources.ts', () => ({
  __esModule: true,
  default: () => ({
    selectedResources: [],
    setSelectedResources: jest.fn(),
  }),
}));

const mockOperatorAdd = jest.fn((message: { id: string }) => message.id);
const mockOperatorError = jest.fn();
jest.mock('@/page/chat/core/messageOperator.ts', () => ({
  createMessageOperator: () => ({
    add: (...args: Parameters<typeof mockOperatorAdd>) =>
      mockOperatorAdd(...args),
    error: (...args: Parameters<typeof mockOperatorError>) =>
      mockOperatorError(...args),
  }),
}));

jest.mock('@/page/chat/conversation/utils.ts', () => ({
  ask: jest.fn(),
  prepareBody: (
    conversation_id: string,
    query: string,
    _tools: unknown,
    _resources: unknown,
    _channel: unknown,
    parent_message_id?: string
  ) => ({
    parent_message_id,
    conversation_id,
    query,
  }),
  beginPendingQuery: jest.fn(() => 'pending-query'),
  extractOriginalMessageSettings: jest.fn(),
  findFirstMessageWithMissingParent: jest.fn(() => undefined),
  isTerminalMessageStatus: () => true,
  resumeStream: (
    _conversationId: string,
    _operator: unknown,
    _url: string,
    _cursor: string | undefined,
    context: { channel?: string },
    onOpen?: () => void
  ) => {
    if (typeof context === 'function')
      throw new Error('Recovery callback passed as telemetry context');
    return {
      cancel: jest.fn(),
      destroy: mockResumeDestroy,
      getLastEventId: () => undefined,
      getLastResponseType: () => 'done',
      isDetached: () => false,
      start: async () => {
        onOpen?.();
        return mockResumeStart();
      },
    };
  },
  stopStream: jest.fn(),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const cacheScope = { userId: 'user-a', namespaceId: 'namespace-a' };

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

function cachedConversation(): ConversationDetail {
  return {
    id: 'conversation-a',
    current_node: 'message-a',
    mapping: {
      'message-a': {
        id: 'message-a',
        parent_id: '',
        children: [],
        status: 'completed',
        message: { role: 'user', content: 'User A secret' },
      },
    },
  } as ConversationDetail;
}

function ConversationProbe({
  onContent,
}: {
  onContent: (text: string) => void;
}) {
  const context = useContext();
  onContent(
    context.messages
      .map(message => String(message.message.content || ''))
      .join('')
  );
  return null;
}

describe('useContext conversation cache failures', () => {
  let container: HTMLDivElement;
  let root: Root;
  let actionStarts = 0;

  beforeEach(() => {
    localStorage.setItem('uid', 'user-a');
    actionStarts = 0;
    registerBehaviorRequestStarter(
      type => {
        actionStarts += 1;
        return {
          'x-omnibox-action-id': `action-${actionStarts}`,
          'x-omnibox-action-type': type,
        };
      },
      () => 'scope'
    );
    useChatSubmissionStore.setState({ pending: {} });
    sessionStorage.clear();
    clearConversationCache();
    resetConversationBootstrapState();
    jest
      .mocked(findFirstMessageWithMissingParent)
      .mockImplementation(() => undefined);
    mockGet.mockReset();
    mockPost.mockReset();
    mockFire.mockReset();
    mockResumeDestroy.mockClear();
    mockResumeStart.mockReset();
    mockResumeStart.mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    clearConversationCache();
  });

  it('recovers a bootstrap transport failure without an unhandled rejection', async () => {
    const complete = cachedConversation();
    complete.mapping['message-a'].status =
      'success' as (typeof complete.mapping)['message-a']['status'];
    complete.mapping['message-a'].message.role =
      'assistant' as (typeof complete.mapping)['message-a']['message']['role'];
    mockGet
      .mockResolvedValueOnce(cachedConversation())
      .mockResolvedValue(complete);
    mockResumeStart.mockRejectedValueOnce({ code: 'STREAM_READ_FAILED' });
    await act(async () => {
      root.render(<ConversationProbe onContent={() => undefined} />);
    });
    expect(mockGet).toHaveBeenCalledWith(
      '/namespaces/namespace-a/conversations/conversation-a/messages',
      { params: { branch_node_id: 'message-a' }, mute: true }
    );
    expect(mockResumeStart).toHaveBeenCalledTimes(1);
  });

  it.each([
    { scenario: 'first success', failures: [], available: true },
    {
      scenario: 'timeout then success',
      failures: [{ code: 'ECONNABORTED' }],
      available: true,
    },
    {
      scenario: 'repeated failure',
      failures: [{ status: 503 }, { status: 503 }],
      available: false,
    },
    {
      scenario: 'cancelled request',
      failures: [{ name: 'AbortError' }],
      available: false,
    },
    {
      scenario: 'unmounted during retry delay',
      failures: [{ code: 'ERR_NETWORK' }],
      available: false,
      unmount: true,
    },
  ])(
    'recovers an offline edit with tool details: $scenario',
    async ({ failures, available, unmount }) => {
      const before = cachedConversation();
      const step = {
        id: 'step',
        parent_id: 'message-a',
        children: ['result'],
        status: 'success',
        details_loaded: false,
        message: { role: 'assistant' },
        tool_call_summaries: [{ id: 'edit', name: 'edit_resource' }],
      };
      const result = {
        id: 'result',
        parent_id: step.id,
        children: ['answer'],
        status: 'success',
        details_loaded: false,
        message: { role: 'tool', tool_call_id: 'edit' },
        attrs: { tool_call: { status: 'success' } },
      };
      const snapshot = {
        ...before,
        current_node: 'answer',
        mapping: {
          ...before.mapping,
          step,
          result,
          answer: {
            id: 'answer',
            parent_id: result.id,
            message: { role: 'assistant', content: 'done' },
            status: MessageStatus.SUCCESS,
            children: [],
          },
        },
      };
      mockResumeStart.mockRejectedValueOnce({ code: 'STREAM_READ_FAILED' });
      mockGet.mockResolvedValueOnce(before).mockResolvedValueOnce(snapshot);
      for (const error of failures) mockGet.mockRejectedValueOnce(error);
      if (available)
        mockGet.mockResolvedValueOnce({
          mapping: {
            result,
            step: {
              ...step,
              message: {
                ...step.message,
                tool_calls: [
                  {
                    id: 'edit',
                    type: 'function',
                    function: {
                      name: 'edit_resource',
                      arguments: '{"resource_id":"doc"}',
                    },
                  },
                ],
              },
            },
          },
        });
      jest.useFakeTimers();
      try {
        const context = await renderContext();
        if (unmount) await act(async () => root.render(null));
        await act(async () => {
          await jest.advanceTimersByTimeAsync(1000);
        });
        if (!unmount)
          expect(context().conversation.current_node).toBe('answer');
        expect(
          mockFire.mock.calls.filter(([name]) => name === 'update_resource')
        ).toEqual(available ? [['update_resource', 'doc']] : []);
        const requests = mockGet.mock.calls.filter(
          ([url]) =>
            url ===
            '/namespaces/namespace-a/conversations/conversation-a/messages/details'
        );
        expect(requests.map(([, options]) => options.params.ids)).toEqual(
          Array(failures.length + Number(available)).fill('result,step')
        );
      } finally {
        jest.useRealTimers();
      }
    }
  );

  it('keeps the reader attached until cancellation succeeds and recovers after cancellation fails', async () => {
    const resumed = deferred<void>();
    const cancellation = deferred<void>();
    const complete = cachedConversation();
    complete.mapping['message-a'].message.role =
      'assistant' as (typeof complete.mapping)['message-a']['message']['role'];
    complete.mapping['message-a'].status =
      'success' as (typeof complete.mapping)['message-a']['status'];
    mockGet
      .mockResolvedValueOnce(cachedConversation())
      .mockResolvedValue(complete);
    mockResumeStart.mockReturnValueOnce(resumed.promise);
    jest.mocked(stopStream).mockReturnValueOnce(cancellation.promise);
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    let stopping!: Promise<void>;
    await act(async () => {
      stopping = context.onStop();
    });
    expect(mockResumeDestroy).not.toHaveBeenCalled();
    await act(async () => {
      cancellation.reject(new Error('offline'));
      await stopping;
      resumed.resolve();
      await resumed.promise;
    });
    expect(mockResumeDestroy).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith(
      '/namespaces/namespace-a/conversations/conversation-a/messages',
      { params: { branch_node_id: 'message-a' }, mute: true }
    );
  });

  it('blocks composer while history is unresolved and enables a hydrated empty conversation', async () => {
    const load = deferred<ConversationDetail>();
    mockGet.mockReturnValue(load.promise);
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    expect(context.loading).toBe(true);
    await act(async () => {
      load.resolve({ id: 'conversation-a', mapping: {}, total: 0 });
      await load.promise;
    });
    expect(context.loading).toBe(false);
  });

  it('retains attached images and original strength when editing the user query', async () => {
    const conversation = cachedConversation();
    conversation.mapping['message-a'].attrs = {
      edition: 'pro',
      level: 'max',
      composer: {
        display_parts: [
          {
            type: 'image',
            attachment_id: 'att-1',
            name: 'image.png',
            preview_url: '/preview/att-1',
          },
        ],
      },
    };
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest.mocked(extractOriginalMessageSettings).mockReturnValue({
      originalTools: [],
      originalContext: [],
      originalLang: '简体中文',
      originalEnableThinking: false,
    });
    jest.mocked(ask).mockReturnValue({
      outcome: { failed: false },
      cancel: jest.fn().mockResolvedValue(undefined),
      destroy: jest.fn(),
      getLastEventId: () => undefined,
      getLastResponseType: () => undefined,
      isDetached: () => false,
      start: jest.fn().mockResolvedValue(undefined),
    });
    let context!: ReturnType<typeof useContext>;
    function EditProbe() {
      context = useContext();
      return null;
    }
    await act(async () => {
      root.render(<EditProbe />);
    });
    await act(async () => {
      context.setApprovalMode('auto_approve');
    });
    await act(async () => {
      await context.onEdit('message-a', 'Updated query');
    });
    expect(jest.mocked(ask).mock.calls.at(-1)?.[17]).toEqual([
      { attachment_id: 'att-1', name: 'image.png', url: '/preview/att-1' },
    ]);
    expect(jest.mocked(ask).mock.calls.at(-1)?.slice(-3)).toEqual([
      'pro',
      'max',
      expect.objectContaining({ approvalMode: 'auto_approve' }),
    ]);
  });

  it('rejects a pending decision before sending typed text after it', async () => {
    const conversation = cachedConversation();
    conversation.mapping['message-a'].attrs = { edition: 'pro', level: 'max' };
    conversation.mapping['message-a'].children = ['interrupt'];
    conversation.mapping.interrupt = {
      id: 'interrupt',
      parent_id: 'message-a',
      children: [],
      status: 'success',
      message: { role: 'assistant', content: '' },
      attrs: {
        tool_call: {
          status: 'pending',
          interrupts: [
            {
              name: 'create_resource',
              args: {},
              decisions: ['approve', 'reject'],
            },
            {
              name: 'create_resource',
              args: {},
              decisions: ['approve', 'reject'],
            },
          ],
        },
      },
    } as unknown as ConversationDetail['mapping'][string];
    conversation.current_node = 'interrupt';
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    const run = (lastMessageId?: string) => ({
      outcome: { failed: false, lastMessageId },
      cancel: jest.fn().mockResolvedValue(undefined),
      destroy: jest.fn(),
      getLastEventId: () => undefined,
      getLastResponseType: () => undefined,
      isDetached: () => false,
      start: jest.fn().mockResolvedValue(undefined),
    });
    jest
      .mocked(ask)
      .mockReturnValueOnce(run('tool-2'))
      .mockReturnValueOnce(run('answer'));
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    jest.mocked(ask).mockClear();

    await act(async () => {
      await context.sendMessage({
        query: '用一句话介绍北京',
        tools: [],
        selectedResources: [],
        mode: ChatMode.WRITE,
      });
    });

    const [rejectCall, askCall] = jest.mocked(ask).mock.calls;
    expect(rejectCall[1]).toBe('');
    expect(rejectCall[5]).toBe('interrupt');
    expect(rejectCall[13]?.decisions).toEqual([
      expect.objectContaining({ type: 'reject', end_turn: true }),
      expect.objectContaining({ type: 'reject', end_turn: true }),
    ]);
    expect(rejectCall.slice(19)).toEqual([
      'pro',
      'max',
      expect.objectContaining({ deferPendingInterrupt: false }),
    ]);
    expect(askCall[1]).toBe('用一句话介绍北京');
    expect(askCall[5]).toBe('tool-2');
    expect(askCall[21]).toEqual(
      expect.objectContaining({ deferPendingInterrupt: false })
    );
  });

  function pendingInterrupt(id: string, parentId: string) {
    return {
      id,
      parent_id: parentId,
      children: [],
      status: 'success',
      message: { role: 'assistant', content: '' },
      attrs: {
        tool_call: {
          status: 'pending',
          interrupts: [
            {
              name: 'create_resource',
              args: {},
              decisions: ['approve', 'reject'],
            },
          ],
        },
      },
    } as unknown as ConversationDetail['mapping'][string];
  }

  function askRun(
    outcome: object,
    start = jest.fn().mockResolvedValue(undefined)
  ) {
    return {
      outcome: { failed: false, ...outcome },
      cancel: jest.fn().mockResolvedValue(undefined),
      destroy: jest.fn(),
      getLastEventId: () => undefined,
      getLastResponseType: () => undefined,
      isDetached: () => false,
      start,
    };
  }

  async function renderContext() {
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    jest.mocked(ask).mockClear();
    return () => context;
  }

  const typed = {
    query: '用一句话介绍北京',
    tools: [],
    selectedResources: [],
    mode: ChatMode.WRITE,
  };

  it('queues the next question behind a pending stop and uses the persisted anchor', async () => {
    const loaded = cachedConversation();
    const first = loaded.mapping['message-a'];
    first.status = 'success' as typeof first.status;
    setCachedConversation(cacheScope, loaded);
    mockGet.mockResolvedValue(loaded);
    const context = await renderContext();
    const cancellation = deferred<void>();
    jest.mocked(stopStream).mockReturnValueOnce(cancellation.promise);
    mockPost.mockResolvedValue({
      disposition: 'queued',
      client_request_id: 'receipt',
    });
    const anchor = {
      ...first,
      id: 'anchor',
      parent_id: first.id,
      status: 'stopped',
      message: { role: 'assistant', content: '' },
      attrs: { stopped_before_output: true },
    };
    mockGet.mockResolvedValue({
      ...loaded,
      current_node: 'anchor',
      mapping: {
        [first.id]: { ...first, children: ['anchor'] },
        anchor,
      },
    });
    await act(async () => {
      const stop = context().onStop();
      const send = context().sendMessage({ ...typed, mode: ChatMode.ASK });
      await Promise.resolve();
      expect(mockPost).not.toHaveBeenCalled();
      cancellation.resolve();
      await Promise.all([stop, send]);
    });
    expect(mockPost.mock.calls[0][1]).toMatchObject({
      parent_message_id: 'anchor',
    });
  });

  it.each(['streaming', 'success'] as const)(
    'submits an Ask message without a run ID when the previous reply is %s',
    async status => {
      const loaded = cachedConversation();
      const previous = loaded.mapping['message-a'];
      previous.status = status as typeof previous.status;
      previous.message.role = 'assistant' as typeof previous.message.role;
      previous.attrs = { turn_run_id: 'old-run', can_steer: true };
      setCachedConversation(cacheScope, loaded);
      mockGet.mockResolvedValue(loaded);
      mockPost.mockResolvedValue({
        disposition: 'queued',
        client_request_id: 'receipt',
      });
      const context = await renderContext();
      jest.mocked(ask).mockClear();

      await act(async () => {
        await context().sendMessage({ ...typed, mode: ChatMode.ASK });
      });

      expect(mockPost).toHaveBeenCalledTimes(1);
      const [url, body] = mockPost.mock.calls[0];
      expect(url).toBe(
        '/namespaces/namespace-a/wizard/conversations/conversation-a/messages'
      );
      expect(body).toMatchObject({
        query: typed.query,
        client_request_id: expect.any(String),
      });
      expect(body).not.toHaveProperty('expected_run_id');
      expect(ask).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['automatic', {}, 'send-click'],
    ['manual', { posthogEventId: 'retry-click' }, 'retry-click'],
    ['manual without capture', { posthogEventId: undefined }, undefined],
  ] as const)(
    'keeps the submission id and uses the correct event on text retry (%s)',
    async (kind, trigger, expectedEventId) => {
      const begin = jest.spyOn(chatEvents, 'beginChat');
      const record = jest.spyOn(chatSteps, 'recordChatStep');
      const loaded = cachedConversation();
      loaded.mapping['message-a'].message.role = 'assistant' as never;
      setCachedConversation(cacheScope, loaded);
      mockGet.mockResolvedValue(loaded);
      mockPost
        .mockRejectedValueOnce(
          Object.assign(new Error('offline'), { code: 'ERR_NETWORK' })
        )
        .mockResolvedValueOnce({
          disposition: 'queued',
          client_request_id: 'receipt',
        });
      const context = await renderContext();
      const posthogEventId = 'send-click';
      const params = { ...typed, mode: ChatMode.ASK };
      await act(async () => {
        await expect(
          context().sendMessage({ ...params, posthogEventId })
        ).rejects.toThrow('offline');
        await context().sendMessage({ ...params, ...trigger });
      });
      expect(mockPost).toHaveBeenCalledTimes(2);
      expect(mockPost.mock.calls[0][1]).toEqual(mockPost.mock.calls[1][1]);
      // The retry reuses the original behavior action instead of starting a
      // second one that nothing would ever complete.
      expect(mockPost.mock.calls[1][2]).toEqual({
        ...mockPost.mock.calls[0][2],
        posthogEventId: expectedEventId,
      });
      expect(begin.mock.calls.at(-1)?.[0]).toBe(
        mockPost.mock.calls[0][1].client_request_id
      );
      expect(begin.mock.calls.at(-1)?.[3]).toBe(expectedEventId);
      begin.mockRestore();
      expect(
        record.mock.calls
          .filter(([step]) => step === 'loading')
          .map(([, { trigger, isAuto }]) => [trigger, isAuto])
      ).toEqual([
        ['send', false],
        ['retry', kind === 'automatic'],
      ]);
      expect(
        record.mock.calls
          .filter(([step]) => step === 'turn_ended')
          .map(([, , properties]) => properties)
      ).toEqual([{ outcome: 'failed', error_code: 'ERR_NETWORK' }]);
      record.mockRestore();
      expect(mockPost.mock.calls[0][2]?.headers['x-omnibox-action-id']).toBe(
        'action-1'
      );
      expect(mockPost.mock.calls[0][2]?.posthogEventId).toBe(posthogEventId);
      expect(mockPost.mock.calls[0][2]?.headers).not.toHaveProperty(
        'traceparent'
      );
      expect(actionStarts).toBe(1);
    }
  );

  it.each([
    ['at once', 'Message was stopped', 'cancelled'],
    ['at once', 'Out of credits', 'failed'],
    ['later', 'Message was stopped', 'cancelled'],
    ['later', 'Out of credits', 'failed'],
  ] as const)(
    'ends a refused submission by its reason (%s, %s)',
    async (when, error, outcome) => {
      const finish = jest.spyOn(chatEvents, 'finishChat');
      const record = jest.spyOn(chatSteps, 'recordChatStep');
      const loaded = cachedConversation();
      loaded.mapping['message-a'].message.role = 'assistant' as never;
      setCachedConversation(cacheScope, loaded);
      const receipt = (disposition: string, id: string) => ({
        disposition,
        client_request_id: id,
        id: 'message-b',
        error,
      });
      mockGet.mockImplementation(
        async (_url: string, config?: { params?: { id?: string } }) =>
          config?.params?.id ? receipt('failed', config.params.id) : loaded
      );
      mockPost.mockImplementationOnce(
        async (_url: string, body: { client_request_id: string }) =>
          receipt(
            when === 'at once' ? 'failed' : 'queued',
            body.client_request_id
          )
      );
      const context = await renderContext();
      await act(async () => {
        await context().sendMessage({ ...typed, mode: ChatMode.ASK });
      });
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 400));
      });
      const { client_request_id: requestId } = mockPost.mock.calls[0][1];
      expect(finish.mock.calls).toEqual([[requestId, outcome]]);
      expect(
        record.mock.calls
          .filter(([step]) => step === 'turn_ended')
          .map(([, step, properties]) => [step.requestId, properties])
      ).toEqual([[requestId, { outcome }]]);
      finish.mockRestore();
      record.mockRestore();
    }
  );

  it('continues from an approval another client raised after the page loaded', async () => {
    const loaded = cachedConversation();
    loaded.mapping['message-a'].message.role = 'assistant' as never;
    setCachedConversation(cacheScope, loaded);
    const newer = {
      id: 'conversation-a',
      current_node: 'interrupt-x',
      mapping: {
        'question-q': {
          id: 'question-q',
          parent_id: 'message-a',
          children: ['interrupt-x'],
          status: 'success',
          message: { role: 'user', content: 'from the bot' },
        },
        'interrupt-x': pendingInterrupt('interrupt-x', 'question-q'),
      },
    };
    mockGet.mockImplementation((_url: string, config?: { params?: object }) =>
      Promise.resolve(
        config?.params && 'branch_node_id' in config.params ? newer : loaded
      )
    );
    jest
      .mocked(ask)
      .mockReturnValueOnce(askRun({ lastMessageId: 'tool-x' }))
      .mockReturnValueOnce(askRun({ lastMessageId: 'answer' }));
    const context = await renderContext();

    await act(async () => {
      await context().sendMessage(typed);
    });

    expect(mockGet).toHaveBeenCalledWith(
      '/namespaces/namespace-a/conversations/conversation-a/messages',
      { params: { branch_node_id: 'message-a' }, mute: true }
    );
    const [rejectCall, askCall] = jest.mocked(ask).mock.calls;
    expect(rejectCall[5]).toBe('interrupt-x');
    expect(rejectCall[13]?.decisions).toHaveLength(1);
    expect(askCall[1]).toBe('用一句话介绍北京');
    expect(askCall[5]).toBe('tool-x');
  });

  // The server state after a rejection that reached the server although the
  // page saw an error: decision -> rejected tool result under the interrupt.
  function landedRejection() {
    const interrupt = pendingInterrupt('interrupt', 'message-a');
    interrupt.children = ['decision-r'];
    delete interrupt.attrs?.tool_call?.interrupts;
    return {
      id: 'conversation-a',
      current_node: 'tool-r',
      mapping: {
        interrupt,
        'decision-r': {
          id: 'decision-r',
          parent_id: 'interrupt',
          children: ['tool-r'],
          status: 'success',
          message: { role: 'user', content: '' },
        },
        'tool-r': {
          id: 'tool-r',
          parent_id: 'decision-r',
          children: [],
          status: 'success',
          message: { role: 'tool', content: 'rejected' },
        },
      },
    };
  }

  function pendingConversation() {
    const conversation = cachedConversation();
    conversation.mapping['message-a'].children = ['interrupt'];
    conversation.mapping.interrupt = pendingInterrupt('interrupt', 'message-a');
    conversation.current_node = 'interrupt';
    return conversation;
  }

  function serveBranchBelow(
    loaded: ConversationDetail,
    below: Record<string, object>
  ) {
    mockGet.mockImplementation(
      (_url: string, config?: { params?: { branch_node_id?: string } }) =>
        Promise.resolve(
          (config?.params?.branch_node_id &&
            below[config.params.branch_node_id]) ||
            loaded
        )
    );
  }

  it('keeps the text unsent when the rejection fails and syncs with the server', async () => {
    const conversation = pendingConversation();
    setCachedConversation(cacheScope, conversation);
    // The first sync finds the interrupt still pending; after the failure the
    // server shows that the rejection landed.
    let syncs = 0;
    mockGet.mockImplementation(
      (_url: string, config?: { params?: { branch_node_id?: string } }) =>
        Promise.resolve(
          config?.params?.branch_node_id === 'interrupt' && syncs++ > 0
            ? landedRejection()
            : conversation
        )
    );
    jest
      .mocked(ask)
      .mockReturnValueOnce(
        askRun({ failed: true, requestId: 'local-d', errorMessage: '503' })
      );
    mockToastError.mockClear();
    const context = await renderContext();
    mockGet.mockClear();

    let error: unknown;
    await act(async () => {
      await context()
        .sendMessage(typed)
        .catch(e => {
          error = e;
        });
    });

    expect(error).toEqual(expect.objectContaining({ stopped: false }));
    expect(jest.mocked(ask)).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith('chat.decision.reject_failed');
    expect(
      mockGet.mock.calls.filter(
        ([, config]) => config?.params?.branch_node_id === 'interrupt'
      )
    ).toHaveLength(2);
    expect(context().messages.at(-1)?.id).toBe('tool-r');
  });

  it('drops a card decision on an interrupt decided elsewhere and shows the server state', async () => {
    const conversation = pendingConversation();
    setCachedConversation(cacheScope, conversation);
    serveBranchBelow(conversation, { interrupt: landedRejection() });
    jest
      .mocked(ask)
      .mockReturnValueOnce(
        askRun({ failed: true, alreadyDecided: true, requestId: 'local-d' })
      );
    mockToastInfo.mockClear();
    const context = await renderContext();

    await act(async () => {
      await context().sendMessage({
        ...typed,
        query: '',
        decisions: [{ type: 'approve' }],
      });
    });

    expect(jest.mocked(ask)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(ask).mock.calls[0][21]).toEqual(
      expect.objectContaining({ reportAlreadyDecided: true })
    );
    expect(mockToastInfo).toHaveBeenCalledWith('chat.decision.already_decided');
    expect(context().messages.at(-1)?.id).toBe('tool-r');
  });

  it('sends typed text once from the server state when the interrupt was decided elsewhere', async () => {
    const conversation = pendingConversation();
    setCachedConversation(cacheScope, conversation);
    let syncs = 0;
    mockGet.mockImplementation(
      (_url: string, config?: { params?: { branch_node_id?: string } }) =>
        Promise.resolve(
          config?.params?.branch_node_id === 'interrupt' && syncs++ > 0
            ? landedRejection()
            : conversation
        )
    );
    jest
      .mocked(ask)
      .mockReturnValueOnce(
        askRun({ failed: true, alreadyDecided: true, requestId: 'local-d' })
      )
      .mockReturnValueOnce(askRun({ lastMessageId: 'answer' }));
    const context = await renderContext();

    await act(async () => {
      await context().sendMessage(typed);
    });

    const calls = jest.mocked(ask).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toBe('用一句话介绍北京');
    expect(calls[1][5]).toBe('tool-r');
  });

  it('lets the rejection finish but drops the text when the user stops', async () => {
    const conversation = cachedConversation();
    conversation.mapping['message-a'].children = ['interrupt'];
    conversation.mapping.interrupt = pendingInterrupt('interrupt', 'message-a');
    conversation.current_node = 'interrupt';
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    const rejection = deferred<void>();
    const run = askRun(
      { lastMessageId: 'tool-1' },
      jest.fn(() => rejection.promise)
    );
    jest.mocked(ask).mockReturnValueOnce(run);
    mockToastError.mockClear();
    const context = await renderContext();

    let sending!: Promise<void>;
    let error: unknown;
    await act(async () => {
      sending = context()
        .sendMessage(typed)
        .catch(e => {
          error = e;
        });
      await Promise.resolve();
    });
    await act(async () => {
      await context().onStop();
      rejection.resolve();
      await sending;
    });

    expect(run.cancel).not.toHaveBeenCalled();
    expect(error).toEqual(expect.objectContaining({ stopped: true }));
    expect(jest.mocked(ask)).toHaveBeenCalledTimes(1);
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('sends a failed local message again under a server message with its strength', async () => {
    const conversation = cachedConversation();
    conversation.mapping['message-a'].message.role = 'assistant' as never;
    conversation.mapping['message-a'].children = ['local-1'];
    conversation.mapping['local-1'] = {
      id: 'local-1',
      parent_id: 'message-a',
      children: ['local-2'],
      status: 'failed',
      message: { role: 'user', content: 'first' },
      attrs: { client_request_id: 'local-1', pending_query: true },
    } as unknown as ConversationDetail['mapping'][string];
    conversation.mapping['local-2'] = {
      id: 'local-2',
      parent_id: 'local-1',
      children: [],
      status: 'failed',
      message: { role: 'user', content: 'second' },
      attrs: {
        client_request_id: 'local-2',
        pending_query: true,
        edition: 'pro',
        level: 'max',
      },
    } as unknown as ConversationDetail['mapping'][string];
    conversation.current_node = 'local-2';
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest.mocked(extractOriginalMessageSettings).mockReturnValue({
      originalTools: [],
      originalContext: [],
      originalLang: '简体中文',
      originalEnableThinking: false,
    });
    jest.mocked(ask).mockReturnValue(askRun({}));
    const context = await renderContext();

    await act(async () => {
      await context().onEdit('local-2', 'second');
    });

    const call = jest.mocked(ask).mock.calls.at(-1)!;
    expect(call[5]).toBe('message-a');
    expect(call.slice(19, 21)).toEqual(['pro', 'max']);
  });

  it('asks new questions to follow the newest message and shows where they landed', async () => {
    const conversation = cachedConversation();
    conversation.mapping['message-a'].message.role = 'assistant' as never;
    setCachedConversation(cacheScope, conversation);
    const newer = {
      id: 'conversation-a',
      current_node: 'answer-2',
      branch_leaf_id: 'answer-2',
      mapping: {
        'message-a': conversation.mapping['message-a'],
        'question-2': {
          id: 'question-2',
          parent_id: 'message-a',
          children: ['answer-2'],
          status: 'success',
          message: { role: 'user', content: 'from another tab' },
        },
        'answer-2': {
          id: 'answer-2',
          parent_id: 'question-2',
          children: [],
          status: 'success',
          message: { role: 'assistant', content: 'answer' },
        },
      },
    };
    mockGet.mockImplementation(
      (_url: string, config?: { params?: { branch_leaf_id?: string } }) =>
        Promise.resolve(
          config?.params?.branch_leaf_id === 'answer-2' ? newer : conversation
        )
    );
    jest.mocked(ask).mockReturnValueOnce(askRun({ lastMessageId: 'answer' }));
    const context = await renderContext();

    await act(async () => {
      await context().sendMessage(typed);
    });
    const options = jest.mocked(ask).mock.calls[0][21]!;
    expect(options).toEqual(expect.objectContaining({ followLatest: true }));
    const before = context().conversation.current_node;
    await act(async () => {
      options.onReparented?.('answer-2');
      await Promise.resolve();
    });

    expect(mockGet).toHaveBeenCalledWith(
      '/namespaces/namespace-a/conversations/conversation-a/messages',
      { params: { branch_leaf_id: 'answer-2' }, mute: true }
    );
    expect(context().conversation.mapping['answer-2']).toBeDefined();
    expect(context().conversation.current_node).toBe(before);
  });

  it('keeps edits and decisions on their own parent', async () => {
    const conversation = pendingConversation();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest.mocked(ask).mockReturnValueOnce(askRun({ lastMessageId: 'tool-1' }));
    const context = await renderContext();

    await act(async () => {
      await context().sendMessage({
        ...typed,
        query: '',
        decisions: [{ type: 'approve' }],
      });
    });

    expect(jest.mocked(ask).mock.calls[0][21]).toEqual(
      expect.objectContaining({ followLatest: false })
    );
  });

  it('resumes a decision that never produced a result instead of replying under it', async () => {
    const conversation = pendingConversation();
    const interrupt = conversation.mapping.interrupt;
    interrupt.children = ['decision-s'];
    conversation.mapping['decision-s'] = {
      id: 'decision-s',
      parent_id: 'interrupt',
      children: [],
      status: 'success',
      message: { role: 'user', content: '' },
      attrs: {
        tool_call: { status: 'success', decisions: [{ type: 'reject' }] },
      },
    } as unknown as ConversationDetail['mapping'][string];
    conversation.current_node = 'decision-s';
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue({ ...conversation, current_node: 'decision-s' });
    jest
      .mocked(ask)
      .mockReturnValueOnce(askRun({ lastMessageId: 'tool-s' }))
      .mockReturnValueOnce(askRun({ lastMessageId: 'answer' }));
    const context = await renderContext();

    await act(async () => {
      await context().sendMessage(typed);
    });

    const [resume, question] = jest.mocked(ask).mock.calls;
    expect(resume[5]).toBe('decision-s');
    expect(resume[13]?.decisions).toHaveLength(1);
    expect(question[5]).toBe('tool-s');
  });

  it('drops a failed decision under the server ID it was accepted with', async () => {
    const conversation = pendingConversation();
    conversation.mapping.interrupt.children = ['decision-s'];
    conversation.mapping['decision-s'] = {
      id: 'decision-s',
      parent_id: 'interrupt',
      children: [],
      status: 'failed',
      message: { role: 'user', content: '' },
      attrs: { client_request_id: 'local-d' },
    } as unknown as ConversationDetail['mapping'][string];
    setCachedConversation(cacheScope, conversation);
    const server = pendingConversation();
    mockGet.mockResolvedValue(server);
    jest.mocked(ask).mockReturnValueOnce(
      askRun({
        failed: true,
        requestId: 'local-d',
        acceptedMessageId: 'decision-s',
      })
    );
    const context = await renderContext();

    await act(async () => {
      await context()
        .sendMessage(typed)
        .catch(() => undefined);
    });

    expect(context().conversation.mapping['decision-s']).toBeUndefined();
    expect(context().conversation.mapping.interrupt.children).not.toContain(
      'decision-s'
    );
  });

  it('stays on the page while another client is still answering a newer question', async () => {
    const conversation = cachedConversation();
    conversation.mapping['message-a'].message.role = 'assistant' as never;
    setCachedConversation(cacheScope, conversation);
    // The server already has tab B's question under message-a, no answer yet.
    const withQuestion = {
      id: 'conversation-a',
      current_node: 'question-b',
      mapping: {
        'message-a': {
          ...conversation.mapping['message-a'],
          children: ['question-b'],
        },
        'question-b': {
          id: 'question-b',
          parent_id: 'message-a',
          children: [],
          status: 'success',
          message: { role: 'user', content: 'long question from tab B' },
        },
      },
    };
    mockGet.mockImplementation(
      (_url: string, config?: { params?: { branch_node_id?: string } }) =>
        Promise.resolve(
          config?.params?.branch_node_id === 'message-a'
            ? withQuestion
            : conversation
        )
    );
    const held = deferred<void>();
    jest.mocked(ask).mockReturnValueOnce(
      askRun(
        { lastMessageId: 'answer' },
        jest.fn(() => held.promise)
      )
    );
    const context = await renderContext();

    let sending!: Promise<void>;
    await act(async () => {
      sending = context().sendMessage(typed);
      await new Promise(resolve => setTimeout(resolve, 0));
    });

    // While the server holds the question, nothing shows tab B's question
    // beside it: no sibling, no switched view.
    expect(jest.mocked(ask)).toHaveBeenCalledTimes(1);
    expect(jest.mocked(ask).mock.calls[0][5]).toBe('message-a');
    expect(context().conversation.mapping['question-b']).toBeUndefined();
    expect(context().conversation.mapping['message-a'].children).not.toContain(
      'question-b'
    );
    await act(async () => {
      held.resolve();
      await sending;
    });
  });

  it('resumes a decision whose resume failed instead of asking under the failed reply', async () => {
    const conversation = pendingConversation();
    conversation.mapping.interrupt.children = ['decision-d'];
    conversation.mapping['decision-d'] = {
      id: 'decision-d',
      parent_id: 'interrupt',
      children: ['failed-f'],
      status: 'success',
      message: { role: 'user', content: '' },
      attrs: {
        tool_call: {
          status: 'success',
          decisions: [{ type: 'reject', end_turn: true }],
        },
      },
    } as unknown as ConversationDetail['mapping'][string];
    conversation.mapping['failed-f'] = {
      id: 'failed-f',
      parent_id: 'decision-d',
      children: [],
      status: 'failed',
      message: { role: 'assistant', content: '' },
      attrs: { error_message: 'fetch failed' },
    } as unknown as ConversationDetail['mapping'][string];
    conversation.current_node = 'failed-f';
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest
      .mocked(ask)
      .mockReturnValueOnce(askRun({ lastMessageId: 'tool-r' }))
      .mockReturnValueOnce(askRun({ lastMessageId: 'answer' }));
    const context = await renderContext();

    await act(async () => {
      await context().sendMessage(typed);
    });

    const [resume, question] = jest.mocked(ask).mock.calls;
    expect(resume[5]).toBe('decision-d');
    expect(resume[13]?.decisions).toHaveLength(1);
    expect(question[5]).toBe('tool-r');
  });

  it('sends text once when another client resumed the decision it found', async () => {
    const conversation = cachedConversation();
    conversation.mapping['message-a'].message.role = 'assistant' as never;
    setCachedConversation(cacheScope, conversation);
    const decision = {
      id: 'decision-d',
      parent_id: 'message-a',
      children: [],
      status: 'success',
      message: { role: 'user', content: '' },
      attrs: {
        tool_call: { status: 'success', decisions: [{ type: 'approve' }] },
      },
    };
    // Tab B approved; its resume is still running, so D has no child yet.
    const withDecision = {
      id: 'conversation-a',
      current_node: 'decision-d',
      mapping: {
        'message-a': {
          ...conversation.mapping['message-a'],
          children: ['decision-d'],
        },
        'decision-d': decision,
      },
    };
    // After the refusal: B's resume finished with a tool result and a reply.
    const resumed = {
      id: 'conversation-a',
      current_node: 'answer-b',
      mapping: {
        ...withDecision.mapping,
        'decision-d': { ...decision, children: ['tool-b'] },
        'tool-b': {
          id: 'tool-b',
          parent_id: 'decision-d',
          children: ['answer-b'],
          status: 'success',
          message: { role: 'tool', content: 'created' },
        },
        'answer-b': {
          id: 'answer-b',
          parent_id: 'tool-b',
          children: [],
          status: 'success',
          message: { role: 'assistant', content: 'done' },
        },
      },
    };
    serveBranchBelow(conversation, {
      'message-a': withDecision,
      'decision-d': resumed,
    });
    jest
      .mocked(ask)
      .mockReturnValueOnce(
        askRun({ failed: true, alreadyDecided: true, requestId: 'local-d' })
      )
      .mockReturnValueOnce(askRun({ lastMessageId: 'answer' }));
    mockToastInfo.mockClear();
    const context = await renderContext();

    await act(async () => {
      await context().sendMessage(typed);
    });

    const calls = jest.mocked(ask).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][5]).toBe('decision-d');
    expect(calls[0][13]?.decisions).toHaveLength(1);
    expect(calls[1][1]).toBe('用一句话介绍北京');
    expect(calls[1][5]).toBe('answer-b');
    expect(mockToastInfo).toHaveBeenCalledWith('chat.decision.already_decided');
  });

  it('retries the original file and query ID after an image upload fails', async () => {
    const conversation = cachedConversation();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    const upload = jest
      .spyOn(imageUploads, 'resolveConversationImages')
      .mockRejectedValueOnce(new Error('upload offline'))
      .mockResolvedValueOnce([
        { attachment_id: 'uploaded', name: 'image.png', url: '/preview' },
      ]);
    const file = new File(['image'], 'image.png', { type: 'image/png' });
    const images = [
      { id: 'local-image', name: file.name, file, url: 'blob:preview' },
    ];
    jest.mocked(ask).mockReturnValue({
      outcome: { failed: false },
      cancel: jest.fn(),
      destroy: jest.fn(),
      getLastEventId: () => undefined,
      getLastResponseType: () => undefined,
      isDetached: () => false,
      start: jest.fn().mockResolvedValue(undefined),
    });
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    await act(async () => {
      await context.sendMessage({
        query: 'image query',
        tools: [],
        selectedResources: [],
        mode: ChatMode.WRITE,
        images,
      });
    });
    await act(async () => {
      await context.onEdit('pending-query', 'image query');
    });
    expect(upload).toHaveBeenNthCalledWith(
      2,
      'namespace-a',
      'conversation-a',
      images,
      false,
      expect.objectContaining({ requestId: 'pending-query' })
    );
    expect(jest.mocked(ask).mock.calls.at(-1)?.[18]).toBe('pending-query');
    expect(jest.mocked(ask).mock.calls.at(-1)?.[17]?.[0].attachment_id).toBe(
      'uploaded'
    );
    upload.mockRestore();
  });

  it('restores the first message draft and retries with the same request ID', async () => {
    const query = 'First message';
    const composerState = createComposerState(' First message ');
    const payload = {
      query,
      mode: ChatMode.ASK,
      selectedResources: [],
      tools: [],
    };
    setPendingChatPayload('conversation-a', { ...payload, composerState });
    mockPost
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({ id: 'first-message', disposition: 'queued' });

    const context = await renderContext();

    expect(context().initialSendPending).toBe(false);
    const draft = getChatInputDraft('conversation-a');
    expect(draft?.composerState).toEqual(composerState);
    expect(draft?.query.trim()).toBe(query);
    const [url, original] = mockPost.mock.calls[0];
    expect(url).toMatch(/\/conversations\/conversation-a\/messages$/);
    await act(async () => {
      await context().sendMessage({ ...payload, query: draft!.query.trim() });
    });
    expect(mockPost).toHaveBeenNthCalledWith(2, url, original, {
      headers: mockPost.mock.calls[0][2].headers,
    });
  });

  it('reloads the reply after leaving a new conversation before it finishes', async () => {
    setPendingChatPayload('conversation-a', {
      query: '你好',
      tools: [],
      selectedResources: [],
      mode: ChatMode.WRITE,
    });
    let releaseStream!: () => void;
    const started = new Promise<void>(resolve => {
      releaseStream = resolve;
    });
    const destroy = jest.fn(() => releaseStream());
    jest.mocked(ask).mockReturnValue({
      outcome: { failed: false },
      cancel: jest.fn(),
      destroy,
      getLastEventId: () => undefined,
      getLastResponseType: () => undefined,
      isDetached: () => false,
      start: () => started,
    });
    mockGet.mockResolvedValue({ id: 'conversation-a', mapping: {}, total: 0 });
    function Probe() {
      useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(jest.mocked(ask)).toHaveBeenCalled();
    await act(async () => {
      root.unmount();
    });
    expect(destroy).toHaveBeenCalled();

    root = createRoot(container);
    const clientLeafId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    setCachedConversation(cacheScope, {
      id: 'conversation-a',
      current_node: clientLeafId,
      mapping: {
        [clientLeafId]: {
          id: clientLeafId,
          parent_id: '',
          children: [],
          status: 'pending',
          message: { role: 'user', content: '你好' },
        },
      },
    } as ConversationDetail);
    mockGet.mockClear();
    mockResumeStart.mockClear();
    mockGet.mockResolvedValue({
      id: 'conversation-a',
      title: '',
      current_node: 'assistant-1',
      mapping: {
        'user-1': {
          id: 'user-1',
          parent_id: '',
          children: ['assistant-1'],
          status: 'success',
          message: { role: 'user', content: '你好' },
        },
        'assistant-1': {
          id: 'assistant-1',
          parent_id: 'user-1',
          children: [],
          status: 'streaming',
          message: { role: 'assistant', content: '在的' },
        },
      },
    });
    await act(async () => {
      root.render(<Probe />);
    });
    expect(mockGet).toHaveBeenCalledWith(
      '/namespaces/namespace-a/conversations/conversation-a/messages',
      { params: {} }
    );
    expect(
      mockGet.mock.calls.some(
        call => call[1]?.params?.branch_leaf_id === clientLeafId
      )
    ).toBe(false);
    expect(mockResumeStart).toHaveBeenCalled();
  });

  it('requests a generated title from the search-token preview after reopening', async () => {
    jest
      .mocked(findFirstMessageWithMissingParent)
      .mockImplementation(
        jest.requireActual<typeof import('./utils')>('./utils')
          .findFirstMessageWithMissingParent
      );
    mockGet.mockResolvedValue({
      id: 'conversation-a',
      title: '',
      current_node: 'user-1',
      mapping: {
        'user-1': {
          id: 'user-1',
          parent_id: '',
          children: [],
          status: 'success',
          message: {
            role: 'user',
            content: `  ${WEB_SEARCH_QUERY_TOKEN}\n你好  `,
          },
        },
      },
    });
    function Probe() {
      useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    expect(mockFire).toHaveBeenCalledWith('chat:title:update', {
      conversationId: 'conversation-a',
      title: '你好',
    });
    expect(mockFire).toHaveBeenCalledWith('chat:title', {
      conversationId: 'conversation-a',
      text: '你好',
    });
  });

  it('does not request a generated title when the reopened conversation already has one', async () => {
    jest
      .mocked(findFirstMessageWithMissingParent)
      .mockImplementation(
        jest.requireActual<typeof import('./utils')>('./utils')
          .findFirstMessageWithMissingParent
      );
    mockGet.mockResolvedValue({
      id: 'conversation-a',
      title: '别的名字',
      current_node: 'user-1',
      mapping: {
        'user-1': {
          id: 'user-1',
          parent_id: '',
          children: [],
          status: 'success',
          message: {
            role: 'user',
            content: `${WEB_SEARCH_QUERY_TOKEN}你好`,
          },
        },
      },
    });
    function Probe() {
      useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    expect(mockFire).not.toHaveBeenCalledWith('chat:title', expect.anything());
  });

  it('publishes the first message text for the sidebar and clears it when sending fails', async () => {
    mockGet.mockResolvedValue({ id: 'conversation-a', mapping: {}, total: 0 });
    jest.mocked(ask).mockReturnValue({
      outcome: { failed: false },
      cancel: jest.fn(),
      destroy: jest.fn(),
      getLastEventId: () => undefined,
      getLastResponseType: () => undefined,
      isDetached: () => false,
      start: jest.fn().mockRejectedValue(new Error('offline')),
    });
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    await act(async () => {
      await context.sendMessage({
        query: '  [web_search](tool://web_search)\n你好  ',
        tools: [],
        selectedResources: [],
        mode: ChatMode.WRITE,
      });
    });
    expect(mockFire).toHaveBeenCalledWith(
      'chat:conversation:provisional',
      expect.objectContaining({
        userId: 'user-a',
        namespaceId: 'namespace-a',
        conversation: expect.objectContaining({
          id: 'conversation-a',
          title: '你好',
        }),
      })
    );
    expect(mockFire).toHaveBeenCalledWith(
      'chat:conversation:provisional',
      expect.objectContaining({
        userId: 'user-a',
        namespaceId: 'namespace-a',
        clearId: 'conversation-a',
      })
    );
    expect(mockFire).not.toHaveBeenCalledWith(
      'chat:title:update',
      expect.anything()
    );
  });

  it('does not replace an existing conversation title with a later message', async () => {
    const conversation = cachedConversation();
    conversation.title = '简短问候';
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest.mocked(ask).mockReturnValue({
      outcome: { failed: false },
      cancel: jest.fn(),
      destroy: jest.fn(),
      getLastEventId: () => undefined,
      getLastResponseType: () => undefined,
      isDetached: () => false,
      start: jest.fn().mockResolvedValue(undefined),
    });
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => {
      root.render(<Probe />);
    });
    mockFire.mockClear();
    await act(async () => {
      await context.sendMessage({
        query: '再问一句',
        tools: [],
        selectedResources: [],
        mode: ChatMode.WRITE,
      });
    });
    expect(mockFire).not.toHaveBeenCalledWith(
      'chat:conversation:provisional',
      expect.anything()
    );
  });

  it('clears cached messages when conversation authorization fails', async () => {
    setCachedConversation(cacheScope, cachedConversation());
    let rejectLoad!: (reason: unknown) => void;
    const loadPromise = new Promise<ConversationDetail>((_, reject) => {
      rejectLoad = reject;
    });
    mockGet.mockReturnValue(loadPromise);
    let content = '';

    await act(async () => {
      root.render(<ConversationProbe onContent={value => (content = value)} />);
    });
    expect(content).toBe('User A secret');

    await act(async () => {
      rejectLoad({ response: { status: 403 } });
      await loadPromise.catch(() => undefined);
      await Promise.resolve();
    });

    expect(content).toBe('');
    expect(getCachedConversation(cacheScope, 'conversation-a')).toBeUndefined();
    expect(mockFire).toHaveBeenCalledWith('chat:title:clear', {
      conversationId: 'conversation-a',
    });
  });

  it('clears unverified cached messages when the initial load is offline', async () => {
    setCachedConversation(cacheScope, cachedConversation());
    mockGet.mockRejectedValueOnce(new Error('offline'));
    let content = '';

    await act(async () => {
      root.render(<ConversationProbe onContent={value => (content = value)} />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(content).toBe('');
    expect(getCachedConversation(cacheScope, 'conversation-a')).toBeUndefined();
  });

  it('clears visible messages when a 401 removes credentials before rejection', async () => {
    const load = deferred<ConversationDetail>();
    setCachedConversation(cacheScope, cachedConversation());
    mockGet.mockReturnValueOnce(load.promise);
    let content = '';

    await act(async () => {
      root.render(<ConversationProbe onContent={value => (content = value)} />);
    });
    expect(content).toBe('User A secret');
    localStorage.removeItem('uid');
    await act(async () => {
      load.reject({ response: { status: 401 } });
      await load.promise.catch(() => undefined);
      await Promise.resolve();
    });

    expect(content).toBe('');
    expect(getCachedConversation(cacheScope, 'conversation-a')).toBeUndefined();
  });

  it('ignores a conversation response after the authenticated user changes', async () => {
    let resolveLoad!: (conversation: ConversationDetail) => void;
    const loadPromise = new Promise<ConversationDetail>(resolve => {
      resolveLoad = resolve;
    });
    mockGet.mockReturnValue(loadPromise);
    let content = '';

    await act(async () => {
      root.render(<ConversationProbe onContent={value => (content = value)} />);
    });
    localStorage.setItem('uid', 'user-b');

    await act(async () => {
      resolveLoad(cachedConversation());
      await loadPromise;
      await Promise.resolve();
    });

    expect(content).toBe('');
    expect(getCachedConversation(cacheScope, 'conversation-a')).toBeUndefined();
    expect(mockResumeStart).not.toHaveBeenCalled();
  });

  it('hides mounted conversation state as soon as the user scope changes', async () => {
    setCachedConversation(cacheScope, cachedConversation());
    mockGet.mockReturnValue(new Promise(() => undefined));
    let content = '';
    const renderProbe = () =>
      root.render(<ConversationProbe onContent={value => (content = value)} />);

    await act(async () => {
      renderProbe();
    });
    expect(content).toBe('User A secret');

    localStorage.setItem('uid', 'user-b');
    await act(async () => {
      renderProbe();
    });

    expect(content).toBe('');
  });

  it('keeps a loaded conversation when the refresh request has a transient failure', async () => {
    const initialLoad = deferred<ConversationDetail>();
    const resume = deferred<void>();
    const refresh = deferred<ConversationDetail>();
    mockGet
      .mockReturnValueOnce(initialLoad.promise)
      .mockReturnValueOnce(refresh.promise);
    mockResumeStart.mockReturnValueOnce(resume.promise);
    let content = '';

    await act(async () => {
      root.render(<ConversationProbe onContent={value => (content = value)} />);
    });
    await act(async () => {
      initialLoad.resolve(cachedConversation());
      await initialLoad.promise;
      await Promise.resolve();
    });
    expect(content).toBe('User A secret');

    await act(async () => {
      resume.resolve();
      await resume.promise;
      await Promise.resolve();
    });
    await act(async () => {
      refresh.reject({ response: { status: 500 } });
      await refresh.promise.catch(() => undefined);
      await Promise.resolve();
    });

    expect(content).toBe('User A secret');
    expect(getCachedConversation(cacheScope, 'conversation-a')).toBeDefined();
    expect(mockFire).not.toHaveBeenCalledWith('chat:title:clear', {
      conversationId: 'conversation-a',
    });
  });

  it('clears a loaded conversation when the refresh request loses authorization', async () => {
    const initialLoad = deferred<ConversationDetail>();
    const resume = deferred<void>();
    const refresh = deferred<ConversationDetail>();
    mockGet
      .mockReturnValueOnce(initialLoad.promise)
      .mockReturnValueOnce(refresh.promise);
    mockResumeStart.mockReturnValueOnce(resume.promise);
    let content = '';

    await act(async () => {
      root.render(<ConversationProbe onContent={value => (content = value)} />);
    });
    await act(async () => {
      initialLoad.resolve(cachedConversation());
      await initialLoad.promise;
      await Promise.resolve();
    });
    await act(async () => {
      resume.resolve();
      await resume.promise;
      await Promise.resolve();
    });
    await act(async () => {
      refresh.reject({ response: { status: 403 } });
      await refresh.promise.catch(() => undefined);
      await Promise.resolve();
    });

    expect(content).toBe('');
    expect(getCachedConversation(cacheScope, 'conversation-a')).toBeUndefined();
  });

  it('clears unchanged cached data when a destroyed request loses authorization', async () => {
    const load = deferred<ConversationDetail>();
    setCachedConversation(cacheScope, cachedConversation());
    mockGet.mockReturnValueOnce(load.promise);

    await act(async () => {
      root.render(<ConversationProbe onContent={() => undefined} />);
    });
    await act(async () => root.render(null));
    await act(async () => {
      load.reject({ response: { status: 403 } });
      await load.promise.catch(() => undefined);
      await Promise.resolve();
    });

    expect(getCachedConversation(cacheScope, 'conversation-a')).toBeUndefined();
  });

  it('does not let a destroyed request clear newer cached data', async () => {
    const load = deferred<ConversationDetail>();
    setCachedConversation(cacheScope, cachedConversation());
    mockGet.mockReturnValueOnce(load.promise);

    await act(async () => {
      root.render(<ConversationProbe onContent={() => undefined} />);
    });
    await act(async () => root.render(null));
    setCachedConversation(cacheScope, {
      ...cachedConversation(),
      title: 'Newer conversation',
    });
    await act(async () => {
      load.reject({ response: { status: 403 } });
      await load.promise.catch(() => undefined);
      await Promise.resolve();
    });

    expect(getCachedConversation(cacheScope, 'conversation-a')?.title).toBe(
      'Newer conversation'
    );
  });
  it('protects failed-bubble retry uploads with a fresh preparation token', async () => {
    useChatSubmissionStore.setState({ pending: {} });
    const conversation = cachedConversation();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    const retryUpload =
      deferred<
        Awaited<ReturnType<typeof imageUploads.resolveConversationImages>>
      >();
    const upload = jest
      .spyOn(imageUploads, 'resolveConversationImages')
      .mockRejectedValueOnce(new Error('first upload failed'))
      .mockReturnValueOnce(retryUpload.promise);
    const finishInitial = beginChatSubmissionPreparation(
      'namespace-a',
      'conversation-a'
    )!;
    const file = new File(['image'], 'image.png', { type: 'image/png' });
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => root.render(<Probe />));
    await act(async () => {
      await context.sendMessage({
        query: 'retry-image',
        posthogEventId: 'original',
        tools: [],
        selectedResources: [],
        mode: ChatMode.WRITE,
        images: [
          { id: 'image-a', name: file.name, file, url: 'blob:original' },
        ],
        onImagesUploaded: finishInitial,
      });
      finishInitial();
    });
    expect(isChatSubmissionPreparing('namespace-a')).toBe(false);
    let pending!: Promise<unknown>;
    await act(async () => {
      pending = context.onEdit('pending-query', 'retry-image');
      await Promise.resolve();
    });
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1][4]?.posthogEventId).toBeUndefined();
    const protectedRetry = isChatSubmissionPreparing('namespace-a');
    await act(async () => {
      await context.onEdit('pending-query', 'retry-image');
    });
    expect(upload).toHaveBeenCalledTimes(2);
    await act(async () => {
      retryUpload.reject(new Error('controlled cleanup'));
      await pending;
    });
    upload.mockRestore();
    useChatSubmissionStore.setState({ pending: {} });
    expect(protectedRetry).toBe(true);
  });
  it('releases a successful bubble retry before generation and never reuses its old composer token', async () => {
    const conversation = cachedConversation();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    const retryUpload =
      deferred<
        Awaited<ReturnType<typeof imageUploads.resolveConversationImages>>
      >();
    const stream = deferred<void>();
    const upload = jest
      .spyOn(imageUploads, 'resolveConversationImages')
      .mockRejectedValueOnce(new Error('first failure'))
      .mockReturnValueOnce(retryUpload.promise);
    jest.mocked(ask).mockReturnValue(
      askRun(
        { failed: false },
        jest.fn(() => stream.promise)
      )
    );
    const finishComposer = beginChatSubmissionPreparation(
      'namespace-a',
      'conversation-a'
    )!;
    const file = new File(['image'], 'retry.png', { type: 'image/png' });
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => root.render(<Probe />));
    await act(async () => {
      await context.sendMessage({
        query: 'image retry',
        posthogEventId: 'send-click',
        tools: [],
        selectedResources: [],
        mode: ChatMode.WRITE,
        images: [{ id: 'local', name: file.name, file, url: 'blob:retry' }],
        onImagesUploaded: finishComposer,
      });
      finishComposer();
    });
    const click = jest
      .spyOn(buttons, 'currentClickId')
      .mockReturnValue('retry-click');
    const begin = jest.spyOn(chatEvents, 'beginChat');
    let retry!: Promise<unknown>;
    await act(async () => {
      retry = context.onEdit('pending-query', 'image retry');
      await Promise.resolve();
    });
    expect(upload.mock.calls[0][4]?.posthogEventId).toBe('send-click');
    expect(upload.mock.calls[1][4]?.posthogEventId).toBe('retry-click');
    expect(begin.mock.calls.at(-1)?.[3]).toBe('retry-click');
    begin.mockRestore();
    click.mockRestore();
    expect(isChatSubmissionPreparing('namespace-a')).toBe(true);
    await act(async () => {
      retryUpload.resolve([
        { attachment_id: 'uploaded', name: file.name, url: '/preview' },
      ]);
      await Promise.resolve();
    });
    const request = jest.mocked(ask).mock.calls.at(-1)!;
    expect(request[18]).toBe('pending-query');
    expect(request[21]?.posthogEventId).toBe('retry-click');
    expect(isChatSubmissionPreparing('namespace-a')).toBe(false);
    const finishNew = beginChatSubmissionPreparation(
      'namespace-a',
      'turn:conversation-a'
    )!;
    await act(async () => {
      stream.resolve();
      await retry;
    });
    expect(isChatSubmissionPreparing('namespace-a')).toBe(true);
    finishNew();
    upload.mockRestore();
  });

  it('acquires a new token for every failed bubble retry and releases after each failure', async () => {
    const conversation = cachedConversation();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    const second =
      deferred<
        Awaited<ReturnType<typeof imageUploads.resolveConversationImages>>
      >();
    const third =
      deferred<
        Awaited<ReturnType<typeof imageUploads.resolveConversationImages>>
      >();
    const upload = jest
      .spyOn(imageUploads, 'resolveConversationImages')
      .mockRejectedValueOnce(new Error('first failure'))
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    const file = new File(['image'], 'retry.png', { type: 'image/png' });
    let context!: ReturnType<typeof useContext>;
    function Probe() {
      context = useContext();
      return null;
    }
    await act(async () => root.render(<Probe />));
    await act(async () => {
      await context.sendMessage({
        query: 'image retry',
        tools: [],
        selectedResources: [],
        mode: ChatMode.WRITE,
        images: [{ id: 'local', name: file.name, file, url: 'blob:retry' }],
      });
    });
    expect(isChatSubmissionPreparing('namespace-a')).toBe(false);
    for (const pendingUpload of [second, third]) {
      let retry!: Promise<unknown>;
      await act(async () => {
        retry = context.onEdit('pending-query', 'image retry');
        await Promise.resolve();
      });
      expect(isChatSubmissionPreparing('namespace-a')).toBe(true);
      await act(async () => {
        pendingUpload.reject(new Error('retry failure'));
        await retry;
      });
      expect(isChatSubmissionPreparing('namespace-a')).toBe(false);
    }
    expect(upload).toHaveBeenCalledTimes(3);
    upload.mockRestore();
  });

  function decisionLeaf(
    decisions: { type: 'approve' | 'reject' }[] = [{ type: 'approve' }]
  ) {
    const conversation = pendingConversation();
    conversation.mapping.interrupt.children = ['decision-d'];
    conversation.mapping['decision-d'] = {
      id: 'decision-d',
      parent_id: 'interrupt',
      children: [],
      status: 'success',
      message: { role: 'user', content: '' },
      attrs: {
        edition: 'pro',
        level: 'max',
        lang: 'English',
        tool_call: { status: 'success', decisions },
      },
    } as unknown as ConversationDetail['mapping'][string];
    conversation.current_node = 'decision-d';
    return conversation;
  }

  function spyOnMessageOperator() {
    const path = '@/page/chat/core/messageOperator.ts';
    const real =
      jest.requireActual<typeof import('../core/messageOperator')>(path);
    return jest
      .spyOn(jest.requireMock<typeof real>(path), 'createMessageOperator')
      .mockImplementation(real.createMessageOperator);
  }

  it.each([false, true])(
    'refreshes a move completed after steering, remount=%s',
    async remount => {
      const factory = spyOnMessageOperator();
      try {
        mockGet.mockResolvedValueOnce(cachedConversation());
        let context = await renderContext();
        const operator = context().messageOperator;
        await act(async () => {
          operator.add({
            response_type: 'bos',
            id: 'move',
            parentId: 'message-a',
            role: OpenAIMessageRole.TOOL,
            attrs: { tool_call: { status: 'running' } },
          });
          operator.done('move');
          operator.add({
            response_type: 'bos',
            id: 'steer',
            parentId: 'move',
            role: OpenAIMessageRole.USER,
          });
        });
        const refreshes = () =>
          mockFire.mock.calls.filter(
            ([name]) => name === 'refresh_resource_children'
          );
        expect(refreshes()).toEqual([]);
        if (remount) {
          mockGet.mockReturnValue(deferred<ConversationDetail>().promise);
          context = await renderContext();
        }
        const complete = () =>
          context().messageOperator.update(
            {
              response_type: 'delta',
              message: { tool_call_id: 'move-call' },
              attrs: {
                tool_call: {
                  status: 'success',
                  operations: ['from', 'to'].map(resource_id => ({
                    name: 'refresh_resource_children',
                    args: { resource_id },
                  })),
                },
              },
            },
            'move'
          );
        await act(async () => complete());
        await act(async () => complete());
        const options = { refreshingParents: new Set(['from', 'to']) };
        expect(refreshes()).toEqual([
          ['refresh_resource_children', 'from', options],
          ['refresh_resource_children', 'to', options],
        ]);
      } finally {
        factory.mockRestore();
      }
    }
  );

  it('refreshes an approved edit without rendering messages and skips replay on a warm remount', async () => {
    const conversation = decisionLeaf();
    const interrupt = conversation.mapping.interrupt;
    const args = { resource_id: 'doc' };
    interrupt.message.tool_calls = [
      {
        id: 'edit',
        type: 'function',
        function: { name: 'edit_resource', arguments: JSON.stringify(args) },
      },
    ];
    interrupt.attrs = {
      answer_phase: 'process',
      tool_call: {
        status: 'pending',
        interrupts: [{ name: 'edit_resource', args, decisions: ['approve'] }],
      },
    };
    mockGet.mockResolvedValue(conversation);
    const factory = spyOnMessageOperator();
    try {
      const context = await renderContext();
      const operator = context().messageOperator;
      await act(async () => {
        const id = operator.add({
          response_type: 'bos',
          role: OpenAIMessageRole.TOOL,
          id: 'result',
          parentId: 'decision-d',
        });
        operator.update(
          {
            response_type: 'delta',
            message: { tool_call_id: 'edit' },
            attrs: {
              tool_call: {
                status: 'success',
                operations: [{ name: 'refresh_resource', args }],
              },
            },
          },
          id
        );
        operator.done(id);
      });
      expect(mockFire).toHaveBeenCalledWith('refresh_resource', 'doc');
      expect(mockFire).not.toHaveBeenCalledWith('update_resource', 'doc');

      mockFire.mockClear();
      mockGet.mockReturnValue(deferred<ConversationDetail>().promise);
      const remounted = await renderContext();
      expect(remounted().conversation.current_node).toBe('result');
      expect(mockFire).not.toHaveBeenCalledWith('refresh_resource', 'doc');
    } finally {
      factory.mockRestore();
    }
  });

  it('retries a decision under itself with the original settings and no pending message', async () => {
    const conversation = decisionLeaf();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest.mocked(extractOriginalMessageSettings).mockReturnValue({
      originalTools: [ToolType.REASONING],
      originalContext: [],
      originalLang: 'English',
      originalEnableThinking: true,
    });
    jest.mocked(ask).mockReturnValueOnce(askRun({ lastMessageId: 'tool-d' }));
    const context = await renderContext();
    jest.mocked(beginPendingQuery).mockClear();
    const click = jest
      .spyOn(buttons, 'currentClickId')
      .mockReturnValue('decision-retry');

    await act(async () => {
      await context().retryDecision('decision-d');
    });
    click.mockRestore();

    const call = jest.mocked(ask).mock.calls.at(-1)!;
    expect(call[1]).toBe('');
    expect(call[2]).toEqual([ToolType.REASONING]);
    expect(call[5]).toBe('decision-d');
    expect(call[8]).toBe('English');
    expect(call[13]).toEqual({ decisions: [{ type: 'approve' }] });
    expect(call[18]).toBeUndefined();
    expect(call.slice(19, 21)).toEqual(['pro', 'max']);
    expect(call[21]).toEqual(
      expect.objectContaining({
        reportAlreadyDecided: true,
        posthogEventId: 'decision-retry',
        trigger: 'retry',
      })
    );
    expect(beginPendingQuery).not.toHaveBeenCalled();
    expect(
      Object.values(context().conversation.mapping).some(
        message =>
          message.attrs?.pending_query ||
          (message.message.role === 'user' &&
            Boolean(message.attrs?.tool_call?.decisions?.length) &&
            message.id !== 'decision-d')
      )
    ).toBe(false);
    expect(context().busyDecision).toBeNull();
    expect(context().loading).toBe(false);
  });

  it('re-sends the remembered reject after a failed reject under the decision', async () => {
    const conversation = decisionLeaf();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest.mocked(extractOriginalMessageSettings).mockReturnValue({
      originalTools: [],
      originalContext: [],
      originalLang: 'English',
      originalEnableThinking: false,
    });
    const context = await renderContext();
    mockToastError.mockClear();
    jest
      .mocked(ask)
      .mockReturnValueOnce(
        askRun({
          failed: true,
          requestId: 'local-reject',
          errorMessage: 'busy',
        })
      )
      .mockReturnValueOnce(askRun({ lastMessageId: 'tool-d' }));

    let error: unknown;
    await act(async () => {
      await context()
        .sendMessage(typed)
        .catch(caught => {
          error = caught;
        });
    });
    expect(error).toBeInstanceOf(PendingDecisionNotRejected);
    expect(jest.mocked(ask)).toHaveBeenCalledTimes(1);
    expect(mockToastError).toHaveBeenCalledWith('chat.decision.reject_failed');

    await act(async () => {
      await context().retryDecision('decision-d');
    });

    const retry = jest.mocked(ask).mock.calls.at(-1)!;
    expect(retry[5]).toBe('decision-d');
    expect(retry[18]).toBeUndefined();
    expect(retry[13]?.decisions).toEqual([
      expect.objectContaining({ type: 'reject', end_turn: true }),
    ]);
    expect(beginPendingQuery).not.toHaveBeenCalled();
  });

  it('applies an id-less retry error under the decision, never to the decision', async () => {
    const conversation = decisionLeaf();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest.mocked(extractOriginalMessageSettings).mockReturnValue({
      originalTools: [],
      originalContext: [],
      originalLang: 'English',
      originalEnableThinking: false,
    });
    jest.mocked(ask).mockReturnValue(askRun({ failed: true }));
    const context = await renderContext();
    mockOperatorAdd.mockClear();
    mockOperatorError.mockClear();

    await act(async () => {
      await context().retryDecision('decision-d');
    });

    const operator = jest.mocked(ask).mock.calls.at(-1)![6] as {
      error: (response: unknown, id?: string) => void;
    };
    await act(async () => {
      operator.error({ response_type: 'error', message: 'gateway timeout' });
    });

    expect(mockOperatorAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        parentId: 'decision-d',
        attrs: { client_request_id: expect.any(String) },
      })
    );
    const [response, targetId] = mockOperatorError.mock.calls.at(-1)!;
    expect(response).toEqual(
      expect.objectContaining({ message: 'gateway timeout' })
    );
    expect(targetId).toBe(mockOperatorAdd.mock.results.at(-1)?.value);
    expect(targetId).not.toBe('decision-d');
  });

  it('shows the already-decided copy under the decision for a stale retry', async () => {
    const conversation = decisionLeaf();
    setCachedConversation(cacheScope, conversation);
    mockGet.mockResolvedValue(conversation);
    jest
      .mocked(ask)
      .mockReturnValueOnce(askRun({ failed: true, alreadyDecided: true }));
    const context = await renderContext();
    mockOperatorAdd.mockClear();
    mockOperatorError.mockClear();

    await act(async () => {
      await context().retryDecision('decision-d');
    });

    const [response, targetId] = mockOperatorError.mock.calls.at(-1)!;
    expect(response).toEqual(
      expect.objectContaining({ code: 'interrupt_already_decided' })
    );
    expect(targetId).not.toBe('decision-d');
    expect(mockToastInfo).toHaveBeenCalledWith('chat.decision.already_decided');
    expect(
      mockGet.mock.calls.some(
        ([, config]) => config?.params?.branch_node_id === 'decision-d'
      )
    ).toBe(true);
  });
});
