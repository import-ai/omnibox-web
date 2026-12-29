/** @jest-environment jsdom */

import posthog from 'posthog-js';

import {
  endPaywall,
  exposePaywall,
  paywallExposure,
} from '@/components/paywall/paywallAnalytics';
import type { PaywallRequest } from '@/components/paywall/paywallTypes';
import type { ChatResponse } from '@/page/chat/core/types/chatResponse';
import type { ConversationDetail } from '@/page/chat/core/types/conversation';
import { referralInteraction } from '@/page/inviteReferral/businessEvents';

import { captureRegistration, failAction } from './businessEvents';
import {
  beginChat,
  beginHomeChat,
  bindChatMessage,
  finishChat,
  pendingChat,
  reconcileChatHistory,
} from './chatBusinessEvents';
import {
  linkChatTurn,
  observeChatStream,
  recordChatStep,
  resetChatSteps,
} from './chatSteps';
import {
  discardResourceDraft,
  resourceWrite,
  startResourceDraft,
  trackFileAddition,
} from './resourceBusinessEvents';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(() => ({})),
}));
jest.mock('./pageViews', () => ({
  currentProductPage: () => 'chat_home_page',
  pageNames: { chat_home_page: '对话首页' },
}));
const captured = (): Record<string, unknown>[] =>
  jest
    .mocked(posthog.capture)
    .mock.calls.map(([event, props]) => ({ event, ...props }));
const events = () => captured().filter(item => item.event !== 'chat_step');
const steps = () => captured().filter(item => item.event === 'chat_step');
beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  resetChatSteps();
});
test('reports a confirmed registration once with the account identity and method', () => {
  captureRegistration({ id: 'existing' }, 'wechat');
  captureRegistration({ id: 'new', is_new_user: true }, 'email');
  captureRegistration({ id: 'new', is_new_user: true }, 'email');
  expect(events()).toEqual([
    expect.objectContaining({
      event: 'registration_completed',
      event_name: '注册成功',
      distinct_id: 'new',
      signup_method: 'email',
    }),
  ]);
});
test('one upload attempt per file includes storage failures and excludes automatic additions', async () => {
  expect(
    resourceWrite('POST', '/namespaces/n/resources', {
      resourceType: 'rss_item',
    })
  ).toBeUndefined();
  expect(
    resourceWrite('POST', '/namespaces/n/resources', {
      resourceType: 'file',
      file_id: 'f',
    })
  ).toBeUndefined();
  await trackFileAddition(async () => ({ id: 'a' }));
  await expect(
    trackFileAddition(async () => {
      throw Object.assign(new Error(), { code: 'STORAGE_LIMIT' });
    })
  ).rejects.toThrow();
  expect(events().map(e => e.event)).toEqual([
    'resource_add_started',
    'resource_add_success',
    'resource_add_started',
    'resource_add_failed',
  ]);
  const [start, success, retry, failed] = events();
  expect(success).toMatchObject({
    action_id: start.action_id,
    resource_id: 'a',
    status: 'success',
  });
  expect(failed).toMatchObject({
    action_id: retry.action_id,
    error_code: 'STORAGE_LIMIT',
    status: 'failed',
  });
  expect(retry.action_id).not.toBe(start.action_id);
});
test('pairs one draft with each save or explicit cancellation and preserves comment IDs', () => {
  startResourceDraft('doc', 'edit');
  startResourceDraft('doc', 'edit');
  const save = resourceWrite('PATCH', '/namespaces/n/resources/doc', {
    name: 'private title',
  })!;
  failAction(save.finish, { code: 'CONFLICT' });
  save.success({ id: 'doc' });
  startResourceDraft('doc', 'edit');
  discardResourceDraft('doc', 'edit');
  startResourceDraft('doc', 'annotation', 'thread');
  const reply = resourceWrite(
    'POST',
    '/namespaces/n/resources/doc/comment-threads/thread/comments',
    { content: 'private text' }
  )!;
  reply.success({ id: 'thread', comments: [{ id: 'first' }, { id: 'new' }] });
  reply.success({ id: 'thread', comments: [{ id: 'new' }] });
  const all = events();
  expect(all).toHaveLength(6);
  expect(all[1]).toMatchObject({
    event: 'resource_edit_failed',
    event_name: '资源编辑失败',
    action_id: all[0].action_id,
    status: 'failed',
  });
  expect(all[3]).toMatchObject({
    event: 'resource_edit_cancelled',
    event_name: '资源编辑取消',
    action_id: all[2].action_id,
    status: 'cancelled',
  });
  expect(all[5]).toMatchObject({
    event: 'comment_submit_success',
    event_name: '标注／文档评论提交成功',
    action_id: all[4].action_id,
    comment_id: 'new',
    thread_id: 'thread',
    status: 'success',
  });
  expect(JSON.stringify(all)).not.toContain('private');
});
test('retries do not restart or reattribute a pending business event', () => {
  beginChat('turn', 'conv', 'conversation', 'send');
  beginChat('turn', 'conv', 'conversation', 'manual-retry');
  // Resuming the stream follows the click that sent it again.
  expect(pendingChat('conv')).toEqual({
    requestId: 'turn',
    clickEventId: 'manual-retry',
  });
  // An unknown click does not fall back to an earlier one.
  beginChat('turn', 'conv', 'conversation', undefined);
  expect(pendingChat('conv')?.clickEventId).toBeUndefined();
  finishChat('turn', 'success');
  expect(events()).toHaveLength(2);
  const [start, result] = events();
  expect(start.click_event_id).toBe('send');
  expect(result).toMatchObject({
    event: 'ai_conversation_success',
    click_event_id: 'send',
    action_id: start.action_id,
  });
});
test('correlates a queued first turn with its own terminal server reply', () => {
  const id = beginHomeChat('copilot')!;
  beginChat(id, 'conv', 'conversation');
  bindChatMessage(id, 'question', 'user');
  const snapshot = (parent_id: string, status: string) =>
    ({
      current_node: 'answer',
      mapping: {
        question: { id: 'question', message: { role: 'user' } },
        other: { id: 'other', message: { role: 'user' } },
        answer: {
          id: 'answer',
          parent_id,
          message: { role: 'assistant' },
          status,
        },
      },
    }) as unknown as ConversationDetail;
  reconcileChatHistory('conv', snapshot('other', 'success'));
  reconcileChatHistory('conv', snapshot('question', 'streaming'));
  expect(events()).toHaveLength(1);
  reconcileChatHistory('conv', snapshot('question', 'success'));
  finishChat(id, 'cancelled');
  expect(steps().map(item => item.step)).toEqual(['turn_ended']);
  expect(steps()[0]).toMatchObject({
    outcome: 'success',
    request_id: id,
    chat_id: 'conv',
    turn_id: 'question',
    message_id: 'answer',
  });
  const [start, result] = events();
  expect(result).toMatchObject({
    event: 'ai_conversation_success',
    event_name: 'AI 对话成功',
    action_id: start.action_id,
    action_started_at: start.action_started_at,
    status: 'success',
    surface: 'copilot',
    message_id: 'answer',
  });
  expect(events()).toHaveLength(2);
});
test('a history refresh after a normal end closes the turn without ending it twice', () => {
  beginChat('turn', 'conv', 'conversation', 'send');
  const stream = observeChatStream({ requestId: 'turn', chatId: 'conv' });
  const frame = (item: unknown) => stream.frame(item as ChatResponse);
  frame({
    response_type: 'bos',
    role: 'user',
    id: 'question',
    attrs: { client_request_id: 'turn' },
  });
  bindChatMessage('turn', 'question', 'user');
  frame({
    response_type: 'bos',
    role: 'assistant',
    id: 'answer',
    attrs: { turn_id: 'question', answer_phase: 'answer' },
  });
  frame({ response_type: 'delta', id: 'answer', message: { content: 'Hi' } });
  frame({ response_type: 'eos', id: 'answer' });
  frame({ response_type: 'done' });
  reconcileChatHistory('conv', {
    current_node: 'answer',
    mapping: {
      question: { id: 'question', message: { role: 'user' } },
      answer: {
        id: 'answer',
        parent_id: 'question',
        message: { role: 'assistant', content: 'Hi' },
        status: 'success',
      },
    },
  } as unknown as ConversationDetail);
  expect(events().map(item => item.event)).toEqual([
    'ai_conversation_started',
    'ai_conversation_success',
  ]);
  expect(steps().map(item => item.step)).toEqual([
    'request_accepted',
    'final_started',
    'final_ended',
    'turn_ended',
  ]);
});
test('text before a tool call does not finish the turn', () => {
  beginChat('turn', 'conv', 'conversation', 'send');
  bindChatMessage('turn', 'question', 'user');
  const page = (id: string, attrs: object, message: object) =>
    ({
      current_node: id,
      mapping: {
        question: { id: 'question', message: { role: 'user' } },
        [id]: {
          id,
          parent_id: 'question',
          status: 'success',
          attrs,
          message: { role: 'assistant', content: 'Hi', ...message },
        },
      },
    }) as unknown as ConversationDetail;
  reconcileChatHistory('conv', page('a', { answer_phase: 'process' }, {}));
  reconcileChatHistory('conv', page('a', {}, { tool_calls: [{ id: 't' }] }));
  expect(steps()).toEqual([]);
  expect(events()).toHaveLength(1);
  reconcileChatHistory('conv', page('b', { answer_phase: 'answer' }, {}));
  expect(steps().map(item => [item.step, item.message_id])).toEqual([
    ['final_started', 'b'],
    ['final_ended', 'b'],
    ['turn_ended', 'b'],
  ]);
  expect(events()).toHaveLength(2);
});
test('the history finishes a turn that waits for an approval', () => {
  beginChat('r', 'conv', 'conversation', 'p');
  recordChatStep('loading', { requestId: 'r', clickEventId: 'p' });
  bindChatMessage('r', 'u', 'user');
  const page = loadedPage(
    ['u', 'user'],
    [
      'a',
      'assistant',
      'u',
      { turn_id: 'u', tool_call: { interrupts: [{ name: 'x', args: {} }] } },
    ]
  );
  page.mapping.a.message.tool_calls = [
    { id: 't', type: 'function', function: { name: 'x', arguments: '{}' } },
  ];
  reconcileChatHistory('conv', page);
  reconcileChatHistory('conv', page);
  expect(steps().map(item => item.step)).toEqual(['loading', 'turn_ended']);
  expect(steps()[1]).toMatchObject({ outcome: 'success', message_id: 'a' });
  expect(events().map(item => item.event)).toEqual([
    'ai_conversation_started',
    'ai_conversation_success',
  ]);
});
test('an approval shown before a retry does not finish the retry', () => {
  beginChat('r', 'conv', 'conversation', 'p');
  recordChatStep('loading', { requestId: 'r', trigger: 'retry' });
  bindChatMessage('r', 'u', 'user');
  const page = loadedPage(
    ['u', 'user'],
    ['old', 'assistant', 'u', { tool_call: { interrupts: [{ name: 'x' }] } }]
  );
  reconcileChatHistory('conv', page);
  expect(steps().map(item => item.step)).toEqual(['loading']);
  expect(events()).toHaveLength(1);
});
test.each(['streamed', 'unseen'])(
  'the history finishes an answered approval without a business result (%s)',
  shown => {
    const stream = observeChatStream({
      requestId: 'retry',
      chatId: 'conv',
      trigger: 'retry',
      clickEventId: 'click',
    });
    linkChatTurn('decision', 'retry');
    stream.requested(true);
    const page = (id: string, status: string) =>
      ({
        current_node: id,
        mapping: {
          decision: { id: 'decision', message: { role: 'user' } },
          [id]: {
            id,
            parent_id: 'decision',
            status,
            message: { role: 'assistant', content: 'Hi' },
          },
        },
      }) as unknown as ConversationDetail;
    // The failed reply this retry replaces says nothing about it.
    reconcileChatHistory('conv', page('old', 'failed'));
    expect(steps().at(-1)?.step).toBe('stream_connecting');
    if (shown === 'streamed')
      stream.frame({
        response_type: 'bos',
        role: 'assistant',
        id: 'answer',
        attrs: { turn_id: 'decision' },
      } as ChatResponse);
    reconcileChatHistory('conv', page('answer', 'success'));
    reconcileChatHistory('conv', page('answer', 'success'));
    const ends = steps().filter(item => item.step === 'turn_ended');
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({
      request_id: 'retry',
      trigger: 'retry',
      outcome: 'success',
      message_id: 'answer',
    });
    expect(steps().filter(item => item.step === 'final_ended')).toHaveLength(1);
    expect(events()).toEqual([]);
  }
);
type Loaded = [id: string, role: string, parent?: string, attrs?: object];
const loadedPage = (...rows: Loaded[]) =>
  ({
    current_node: rows[rows.length - 1][0],
    mapping: Object.fromEntries(
      rows.map(([id, role, parent_id, attrs]) => [
        id,
        {
          id,
          parent_id,
          attrs,
          status: 'success',
          message: { role, content: 'Hi' },
        },
      ])
    ),
  }) as unknown as ConversationDetail;
const stepsOf = (step: string) =>
  steps()
    .filter(item => item.step === step)
    .map(item => [item.request_id, item.turn_id, item.message_id]);

test.each(['kept', 'reloaded'])(
  'the history ends every message of a run whose added message was not streamed (%s)',
  memory => {
    for (const [request, user, click] of [
      ['r1', 'u1', 'p1'],
      ['r2', 'u2', 'p2'],
    ]) {
      beginChat(request, 'conv', 'conversation', click);
      recordChatStep('loading', { requestId: request, clickEventId: click });
      bindChatMessage(request, user, 'user');
    }
    if (memory === 'reloaded') resetChatSteps();
    const page = loadedPage(
      ['u1', 'user'],
      ['a1', 'assistant', 'u1', { turn_id: 'u1' }],
      ['u2', 'user', 'a1', { turn_id: 'u1' }],
      ['a2', 'assistant', 'u2', { turn_id: 'u1' }]
    );
    reconcileChatHistory('conv', page);
    reconcileChatHistory('conv', page);
    expect(stepsOf('turn_ended').sort()).toEqual([
      ['r1', 'u1', 'a1'],
      ['r2', 'u2', 'a2'],
    ]);
    expect(stepsOf('final_ended')).toEqual(
      memory === 'kept' ? [['r2', 'u2', 'a2']] : []
    );
    expect(
      events()
        .slice(2)
        .map(item => [item.event, item.click_event_id, item.message_id])
        .sort()
    ).toEqual([
      ['ai_conversation_success', 'p1', 'a1'],
      ['ai_conversation_success', 'p2', 'a2'],
    ]);
  }
);
test.each(['edit', 'regenerate'] as const)(
  'the history finishes a turn cut off after its text before a tool (%s)',
  trigger => {
    beginChat('r', 'conv', 'conversation', 'p');
    const stream = observeChatStream({ requestId: 'r', trigger });
    linkChatTurn('u', 'r');
    stream.requested();
    stream.frame({
      response_type: 'bos',
      role: 'assistant',
      id: 'process',
      attrs: { turn_id: 'u', answer_phase: 'process' },
    } as ChatResponse);
    bindChatMessage('r', 'process', 'assistant');
    // The reply this turn replaces is not its answer.
    reconcileChatHistory(
      'conv',
      loadedPage(['u', 'user'], ['old', 'assistant', 'u', { turn_id: 'u' }])
    );
    expect(stepsOf('turn_ended')).toEqual([]);
    reconcileChatHistory(
      'conv',
      loadedPage(
        ['u', 'user'],
        ['process', 'assistant', 'u', { turn_id: 'u' }],
        ['tool', 'tool', 'process', { turn_id: 'u' }],
        ['a', 'assistant', 'tool', { turn_id: 'u' }]
      )
    );
    for (const step of ['final_started', 'final_ended', 'turn_ended'])
      expect(stepsOf(step)).toEqual([['r', 'u', 'a']]);
    expect(events().at(-1)).toMatchObject({
      event: 'ai_conversation_success',
      message_id: 'a',
    });
  }
);
test('an answer that arrives after the failure keeps the failure', () => {
  beginChat('r', 'conv', 'conversation', 'p');
  recordChatStep('loading', { requestId: 'r', clickEventId: 'p' });
  finishChat('r', 'failed', 'ECONNABORTED');
  recordChatStep('turn_ended', { requestId: 'r' }, { outcome: 'failed' });
  const page = loadedPage(
    ['u', 'user', undefined, { client_request_id: 'r' }],
    ['a', 'assistant', 'u', { turn_id: 'u', turn_run_id: 'r' }]
  );
  reconcileChatHistory('conv', page);
  reconcileChatHistory('conv', page);
  expect(steps().map(item => item.step)).toEqual([
    'loading',
    'turn_ended',
    'final_started',
    'final_ended',
  ]);
  expect(stepsOf('final_ended')).toEqual([['r', 'u', 'a']]);
  expect(events()).toHaveLength(2);
});
test('another answer to the same message is not of the turn that ended', () => {
  beginChat('r1', 'conv', 'conversation', 'p');
  recordChatStep('loading', { requestId: 'r1', clickEventId: 'p' });
  bindChatMessage('r1', 'u', 'user');
  const question: Loaded = [
    'u',
    'user',
    undefined,
    { client_request_id: 'r1' },
  ];
  reconcileChatHistory(
    'conv',
    loadedPage(question, ['a1', 'assistant', 'u', { turn_id: 'u' }])
  );
  expect(stepsOf('turn_ended')).toEqual([['r1', 'u', 'a1']]);
  jest.clearAllMocks();
  const again = { turn_id: 'u', turn_run_id: 'elsewhere' };
  reconcileChatHistory(
    'conv',
    loadedPage(question, ['a2', 'assistant', 'u', again])
  );
  // Nor when its stream is followed from here.
  const stream = observeChatStream({ chatId: 'conv', requestId: 'r1' });
  for (const item of [
    { response_type: 'bos', role: 'assistant', id: 'p3', parentId: 'u' },
    { response_type: 'bos', role: 'tool', id: 't3', parentId: 'p3' },
    { response_type: 'bos', role: 'assistant', id: 'a3', parentId: 't3' },
    { response_type: 'delta', id: 'a3', message: { content: 'Hi' } },
    { response_type: 'eos', id: 'a3' },
    { response_type: 'done' },
  ])
    stream.frame({ attrs: again, ...item } as unknown as ChatResponse);
  const replay = observeChatStream({ chatId: 'conv' });
  for (const item of [
    { response_type: 'bos', role: 'assistant', id: 'a3', parentId: 't3' },
    { response_type: 'done' },
  ])
    replay.frame({ attrs: again, ...item } as unknown as ChatResponse);
  expect(stepsOf('turn_ended')).toEqual([[undefined, 'u', 'a3']]);
  expect(steps().filter(item => item.request_id === 'r1')).toEqual([]);
  expect(events()).toEqual([]);
});
test.each([true, false])(
  'the history of an earlier branch does not end the turn that replaces it (%s)',
  opened => {
    const send = (requestId: string, user: string, trigger?: 'regenerate') => {
      beginChat(requestId, 'conv', 'conversation', requestId);
      recordChatStep('loading', {
        requestId,
        trigger,
        isServerNamed: Boolean(trigger),
      });
      if (trigger) linkChatTurn(user, requestId);
      else bindChatMessage(requestId, user, 'user');
    };
    const run = { turn_id: 'u1', turn_run_id: 'r1' };
    const page = loadedPage(
      ['u1', 'user', undefined, { client_request_id: 'r1' }],
      ['a1', 'assistant', 'u1', run],
      ['u2', 'user', 'a1', { ...run, client_request_id: 'r2' }],
      ['a2', 'assistant', 'u2', run]
    );
    send('r1', 'u1');
    send('r2', 'u2');
    reconcileChatHistory('conv', page);
    send('r3', 'u1', 'regenerate');
    const stream = observeChatStream({ requestId: 'r3' });
    if (opened)
      stream.frame({
        response_type: 'bos',
        role: 'assistant',
        id: 'a3',
        parentId: 'u1',
        attrs: { turn_id: 'u1' },
      } as ChatResponse);
    jest.clearAllMocks();
    reconcileChatHistory('conv', page);
    expect(captured()).toEqual([]);
    stream.frame({ response_type: 'stopped' } as ChatResponse);
    expect(steps()).toMatchObject([
      { step: 'turn_ended', request_id: 'r3', outcome: 'cancelled' },
    ]);
  }
);
test.each([
  ['send', 'r1'],
  ['send', undefined],
  ['retry', undefined],
] as const)(
  'a stream repeating an answer the history ended adds only its tool (%s, %s)',
  (trigger, turn_run_id) => {
    beginChat('r1', 'conv', 'conversation', 'p');
    recordChatStep('loading', { requestId: 'r1', clickEventId: 'p', trigger });
    bindChatMessage('r1', 'u', 'user');
    const attrs = { turn_id: 'u', turn_run_id };
    reconcileChatHistory(
      'conv',
      loadedPage(
        ['u', 'user', undefined, { client_request_id: 'r1' }],
        ['p1', 'assistant', 'u', attrs],
        ['t1', 'tool', 'p1', attrs],
        ['a1', 'assistant', 't1', attrs]
      )
    );
    const stream = observeChatStream({ requestId: 'r1', chatId: 'conv' });
    const tool = (status: string) => ({
      response_type: 'delta',
      id: 't1',
      message: {},
      attrs: { tool_call: { status } },
    });
    for (const item of [
      {
        response_type: 'bos',
        role: 'assistant',
        id: 'p1',
        parentId: 'u',
        attrs,
      },
      { response_type: 'eos', id: 'p1' },
      { response_type: 'bos', role: 'tool', id: 't1', parentId: 'p1', attrs },
      tool('running'),
      tool('success'),
      { response_type: 'eos', id: 't1' },
      {
        response_type: 'bos',
        role: 'assistant',
        id: 'a1',
        parentId: 't1',
        attrs,
      },
      { response_type: 'delta', id: 'a1', message: { content: 'Hi' } },
      { response_type: 'eos', id: 'a1' },
      { response_type: 'done' },
    ])
      stream.frame(item as unknown as ChatResponse);
    expect(steps().map(item => [item.step, item.request_id])).toEqual(
      [
        'loading',
        'final_started',
        'final_ended',
        'turn_ended',
        'tool_started',
        'tool_ended',
      ].map(step => [step, 'r1'])
    );
    expect(events()).toHaveLength(2);
  }
);
test('the history ends a turn answered again whose replies only a resumed stream showed', () => {
  const again = (request: string, user: string) => {
    beginChat(request, 'conv', 'conversation', `p-${request}`);
    recordChatStep('loading', {
      requestId: request,
      trigger: user === 'u1' ? 'regenerate' : 'send',
      isServerNamed: user === 'u1',
    });
    linkChatTurn(user, request);
  };
  again('r1', 'u1');
  again('r2', 'u2');
  const attrs = { turn_id: 'u1' };
  const stream = observeChatStream({ requestId: 'r1', chatId: 'conv' });
  for (const [id, role, parentId] of [
    ['p1', 'assistant', 'u1'],
    ['u2', 'user', 'p1'],
    ['a2', 'assistant', 'u2'],
  ])
    stream.frame({
      response_type: 'bos',
      id,
      role,
      parentId,
      attrs,
    } as ChatResponse);
  const page = loadedPage(
    ['u1', 'user'],
    ['p1', 'assistant', 'u1', attrs],
    ['u2', 'user', 'p1', attrs],
    ['a2', 'assistant', 'u2', attrs]
  );
  reconcileChatHistory('conv', page);
  reconcileChatHistory('conv', page);
  expect(stepsOf('turn_ended').sort()).toEqual([
    ['r1', 'u1', 'p1'],
    ['r2', 'u2', 'a2'],
  ]);
  expect(
    events()
      .slice(2)
      .map(item => [item.event, item.click_event_id, item.message_id])
      .sort()
  ).toEqual([
    ['ai_conversation_success', 'p-r1', 'p1'],
    ['ai_conversation_success', 'p-r2', 'a2'],
  ]);
});
test('an old answer loaded after a reload records nothing', () => {
  reconcileChatHistory(
    'conv',
    loadedPage(
      ['u', 'user', undefined, { client_request_id: 'r' }],
      ['a', 'assistant', 'u', { turn_id: 'u' }]
    )
  );
  expect(captured()).toEqual([]);
});
test('a stored turn is found by its message after a reload', () => {
  for (const [request, user] of [
    ['r1', 'u1'],
    ['r2', 'u2'],
  ]) {
    beginChat(request, 'conv', 'conversation', `click-${request}`);
    bindChatMessage(request, user, 'user');
  }
  resetChatSteps();
  const turn = { turnId: 'u2', messages: ['a2'] };
  expect(pendingChat('conv', undefined, turn)?.clickEventId).toBe('click-r2');
  // The message is being answered again, so its older reply does not count.
  bindChatMessage('r2', 'again', 'assistant');
  expect(pendingChat('conv', undefined, turn)).toBeUndefined();
});
test('distinguishes an unshown paywall from a real presentation and dismissal', () => {
  const req: PaywallRequest = {
    id: 1,
    scene: 'credits_limit',
    trigger: 'send',
  };
  endPaywall({ ...req }, 'replaced');
  exposePaywall(req, 'owner', 'basic');
  exposePaywall(req, 'owner', 'basic');
  const exposure_id = paywallExposure(req);
  endPaywall(req, 'navigate');
  const [suppressed, shown, closed] = events();
  expect(suppressed).toMatchObject({
    event: 'paywall_suppressed',
    event_name: '付费墙触发后未展示',
    attempt_id: expect.any(String),
  });
  expect(shown).toMatchObject({
    event: '$element_viewed',
    event_name: '元素曝光',
    element_id: 'paywall',
    element_name: '付费墙',
    element_type: 'dialog',
    scene: 'credits_limit',
    trigger: 'send',
    exposure_id,
  });
  expect(closed).toMatchObject({
    event: 'paywall_dismiss',
    event_name: '付费墙关闭',
    exposure_id,
    reason: 'navigate',
  });
  expect(events()).toHaveLength(3);
});
test('records the invitation task and copy target without the copied content', () => {
  window.history.replaceState({}, '', '/?entry=activation');
  referralInteraction('invite_referral_page_task_button', 'task', {
    task_module: 'gift',
    task_code: 'phone_bound',
  });
  referralInteraction('referral_share_dialog_copy_code_button', 'copy', {
    copy_target: 'code',
  });
  expect(events()).toEqual([
    expect.objectContaining({
      event: 'referral_task_interacted',
      entry: 'activation',
      task_module: 'gift',
      task_code: 'phone_bound',
    }),
    expect.objectContaining({
      event: 'referral_task_interacted',
      action: 'copy',
      copy_target: 'code',
    }),
  ]);
});

test('reports a recovered filter code once without sending the error text', () => {
  beginChat('retry', 'conv', 'conversation');
  bindChatMessage('retry', 'answer', 'assistant');
  const page = {
    current_node: 'answer',
    mapping: {
      answer: {
        id: 'answer',
        message: { role: 'assistant' },
        status: 'failed',
        attrs: {
          error_code: 'content_filter_output',
          error_message: 'private',
        },
      },
    },
  } as unknown as ConversationDetail;
  reconcileChatHistory('conv', page);
  reconcileChatHistory('conv', page);
  expect(events()).toHaveLength(2);
  expect(events()[1]).toMatchObject({
    event: 'ai_conversation_failed',
    error_code: 'content_filter_output',
  });
  expect(steps()).toHaveLength(1);
  expect(steps()[0]).toMatchObject({
    step: 'turn_ended',
    outcome: 'failed',
    error_code: 'content_filter_output',
  });
  expect(JSON.stringify(captured())).not.toContain('private');
});
test.each([true, false])(
  'the failed reply of an earlier attempt does not end the retry (seen: %s)',
  seen => {
    const attempt = (clickEventId: string, trigger: 'send' | 'retry') => {
      beginChat('r1', 'conv', 'conversation', clickEventId);
      recordChatStep('loading', { requestId: 'r1', clickEventId, trigger });
    };
    attempt('p1', 'send');
    bindChatMessage('r1', 'u', 'user');
    const attrs = { turn_id: 'u', turn_run_id: 'r1' };
    if (seen)
      observeChatStream({ requestId: 'r1' }).frame({
        response_type: 'bos',
        role: 'assistant',
        id: 'old',
        parentId: 'u',
        attrs,
      } as unknown as ChatResponse);
    recordChatStep('turn_ended', { requestId: 'r1' }, { outcome: 'failed' });
    attempt('p2', 'retry');
    const page = loadedPage(
      ['u', 'user', undefined, { client_request_id: 'r1' }],
      ['old', 'assistant', 'u', attrs]
    );
    page.mapping.old.status = 'failed' as never;
    jest.clearAllMocks();
    reconcileChatHistory('conv', page);
    expect(captured()).toEqual([]);
    recordChatStep(
      'turn_ended',
      { requestId: 'r1' },
      { outcome: 'failed', error_code: 'ERR_NETWORK' }
    );
    expect(steps()).toHaveLength(1);
    expect(steps()[0]).toMatchObject({
      error_code: 'ERR_NETWORK',
      parent_event_id: 'p2',
    });
  }
);
test('the answer of another run does not end the request that sent the message', () => {
  beginChat('r1', 'conv', 'conversation', 'p1');
  recordChatStep('loading', { requestId: 'r1', clickEventId: 'p1' });
  bindChatMessage('r1', 'u', 'user');
  jest.clearAllMocks();
  reconcileChatHistory(
    'conv',
    loadedPage(
      ['u', 'user', undefined, { client_request_id: 'r1' }],
      ['b1', 'assistant', 'u', { turn_id: 'u', turn_run_id: 'elsewhere' }]
    )
  );
  expect(captured()).toEqual([]);
});
test('a record that cannot be updated does not bring back an earlier click', () => {
  beginChat('r1', 'conv', 'conversation', 'p1');
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const write = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new Error('full');
    });
  beginChat('r1', 'conv', 'conversation', 'p2');
  recordChatStep('loading', {
    requestId: 'r1',
    clickEventId: 'p2',
    trigger: 'retry',
  });
  expect(pendingChat('conv', 'r1')?.clickEventId).toBe('p2');
  write.mockRestore();
  log.mockRestore();
});
