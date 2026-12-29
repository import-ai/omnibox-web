import type { ChatResponse } from '@/page/chat/core/types/chatResponse';

import { captureAtomic } from './atomicEvents';
import {
  linkChatRun,
  linkChatTurn,
  loadedChatRun,
  type LoadedTurn,
  observeChatStream,
  recordChatBlocked,
  recordChatStep,
  resetChatSteps,
  settleChatTurn,
  settledChatRequest,
} from './chatSteps';

jest.mock('./atomicEvents', () => ({ captureAtomic: jest.fn() }));
const capture = jest.mocked(captureAtomic);

const steps = () =>
  capture.mock.calls
    .filter(([event]) => event === 'chat_step')
    .map(([, props]) => props as Record<string, unknown>);
const names = () => steps().map(item => item.step);
const frames = (
  stream: ReturnType<typeof observeChatStream>,
  list: unknown[]
) => list.forEach(item => stream.frame(item as ChatResponse));

const user = {
  response_type: 'bos',
  role: 'user',
  id: 'u1',
  attrs: { client_request_id: 'r1' },
};
const start = (id: string, role = 'assistant', attrs = {}) => ({
  response_type: 'bos',
  role,
  id,
  attrs: { turn_id: 'u1', ...attrs },
});
const text = (id: string, content: string, attrs = {}) => ({
  response_type: 'delta',
  id,
  message: { content },
  attrs,
});
const end = (id: string) => ({ response_type: 'eos', id });

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  capture.mockClear();
  resetChatSteps();
});
afterEach(() => jest.useRealTimers());

it('records only the answer message as final', () => {
  const stream = observeChatStream({ requestId: 'r1', clickEventId: 'c1' });
  frames(stream, [
    user,
    start('a1'),
    text('a1', 'Looking it up', { answer_phase: 'process' }),
    {
      response_type: 'delta',
      id: 'a1',
      message: {
        tool_calls: [{ id: 't', function: { name: 'web_search' } }],
      },
    },
    end('a1'),
    start('t1', 'tool'),
    {
      response_type: 'delta',
      id: 't1',
      message: { tool_call_id: 't' },
      attrs: { tool_call: { status: 'running' } },
    },
    end('t1'),
    {
      response_type: 'delta',
      id: 't1',
      message: { tool_call_id: 't', content: 'Result' },
      attrs: { tool_call: { status: 'failed', error: 'Secret' } },
    },
    start('a2', 'assistant', { answer_phase: 'answer' }),
    {
      response_type: 'delta',
      id: 'a2',
      message: { reasoning_content: 'hidden' },
    },
    text('a2', '\n'),
    text('a2', 'Answer'),
    text('a2', ' continues'),
    end('a2'),
    { response_type: 'done' },
  ]);
  expect(names()).toEqual([
    'request_accepted',
    'tool_started',
    'tool_ended',
    'thinking_started',
    'final_started',
    'final_ended',
    'turn_ended',
  ]);
  expect(steps()[1]).toMatchObject({
    tool_name: 'web_search',
    turn_id: 'u1',
    request_id: 'r1',
  });
  expect(steps()[2]).toMatchObject({
    tool_name: 'web_search',
    outcome: 'failed',
  });
  expect(capture.mock.calls[0][2]).toEqual({ parentEventId: 'c1' });
  const sent = JSON.stringify(capture.mock.calls);
  for (const secret of ['Looking', 'Answer', 'hidden', 'Result', 'Secret'])
    expect(sent).not.toContain(secret);
  expect(sent).not.toMatch(/_ms"/);
});

it('keeps the first text time of a message without a phase', () => {
  const stream = observeChatStream({ requestId: 'r1' });
  frames(stream, [user, start('a1'), text('a1', 'Hi')]);
  expect(names()).not.toContain('final_started');
  jest.setSystemTime(new Date('2026-01-01T00:00:05.000Z'));
  stream.frame(end('a1') as ChatResponse);
  expect(steps().slice(-2)).toMatchObject([
    { step: 'final_started', occurred_at: '2026-01-01T00:00:00.000Z' },
    { step: 'final_ended', occurred_at: '2026-01-01T00:00:05.000Z' },
  ]);
});

it('continues a turn on another connection without repeating steps', () => {
  recordChatStep('request_accepted', { requestId: 'r1', clickEventId: 'c1' });
  const first = observeChatStream({ requestId: 'r1' });
  const answer = start('a1', 'assistant', { answer_phase: 'answer' });
  frames(first, [user, answer, text('a1', 'Hi')]);
  first.closed(false);
  const second = observeChatStream({});
  second.connecting();
  frames(second, [text('a1', ' there'), end('a1'), { response_type: 'done' }]);
  second.closed(false);
  expect(names()).toEqual([
    'request_accepted',
    'final_started',
    'stream_interrupted',
    'stream_connecting',
    'final_ended',
    'turn_ended',
  ]);
  expect(steps().at(-1)).toMatchObject({ request_id: 'r1', turn_id: 'u1' });
  expect(capture.mock.calls.at(-1)?.[2]).toEqual({ parentEventId: 'c1' });
});

it('keeps a regenerated answer apart from the first one', () => {
  const answer = (id: string) => [
    start(id),
    { response_type: 'delta', id, message: { reasoning_content: 'hidden' } },
    text(id, 'Hi', { answer_phase: 'answer' }),
  ];
  const sent = observeChatStream({ requestId: 'r1', clickEventId: 'c1' });
  frames(sent, [user, ...answer('a1'), end('a1'), { response_type: 'done' }]);
  capture.mockClear();

  linkChatTurn('u1', 'r2');
  const again = observeChatStream({
    requestId: 'r2',
    clickEventId: 'c2',
    trigger: 'regenerate',
    isServerNamed: true,
  });
  frames(again, answer('a2'));
  again.closed(false);
  // The replayed question still names the request that first sent it.
  const resumed = observeChatStream({});
  frames(resumed, [
    user,
    ...answer('a2'),
    end('a2'),
    { response_type: 'done' },
  ]);
  expect(names()).toEqual([
    'thinking_started',
    'final_started',
    'stream_interrupted',
    'request_accepted',
    'final_ended',
    'turn_ended',
  ]);
  for (const step of steps())
    expect(step).toMatchObject({ request_id: 'r2', trigger: 'regenerate' });
  for (const [, , options] of capture.mock.calls)
    expect(options).toEqual({ parentEventId: 'c2' });
});

it('ends a refused request as failed instead of interrupted', () => {
  const stream = observeChatStream({ requestId: 'r1' });
  stream.failed('QA_INVALID');
  stream.closed(false);
  expect(names()).toEqual(['turn_ended']);
  expect(steps()[0]).toMatchObject({
    outcome: 'failed',
    error_code: 'QA_INVALID',
  });
});

it('does not invent a first text when joining mid-message', () => {
  const stream = observeChatStream({});
  frames(stream, [
    text('old', 'middle', { answer_phase: 'answer' }),
    end('old'),
  ]);
  expect(names()).toEqual([]);
});

it('records approvals, failures and local disconnects', () => {
  const stream = observeChatStream({ requestId: 'r1' });
  frames(stream, [
    user,
    start('a1'),
    {
      response_type: 'delta',
      id: 'a1',
      message: {},
      attrs: { tool_call: { interrupts: [{ name: 'x', args: {} }] } },
    },
    { response_type: 'error', code: 'upstream', message: 'Raw' },
  ]);
  expect(names()).toEqual(['request_accepted', 'approval_shown', 'turn_ended']);
  expect(steps()[1]).toMatchObject({ message_id: 'a1', tool_name: 'x' });
  expect(steps().at(-1)).toMatchObject({
    outcome: 'failed',
    error_code: 'upstream',
  });
  capture.mockClear();
  observeChatStream({ requestId: 'r2' }).closed(true);
  expect(capture).not.toHaveBeenCalled();
});

it('does not end a tool that keeps running in the background', () => {
  const stream = observeChatStream({ requestId: 'r1' });
  const status = (value: string) => ({
    response_type: 'delta',
    id: 't1',
    message: { tool_call_id: 't' },
    attrs: { tool_call: { status: value } },
  });
  frames(stream, [user, start('t1', 'tool'), status('running'), end('t1')]);
  expect(names()).toEqual(['request_accepted', 'tool_started']);
  frames(stream, [start('a1'), status('success'), status('success')]);
  expect(names().slice(2)).toEqual(['tool_ended']);
  expect(steps().at(-1)).toMatchObject({
    message_id: 't1',
    outcome: 'success',
  });
});

it('tells automatic retries from the ones a user starts', () => {
  recordChatStep('loading', {
    requestId: 'r1',
    trigger: 'send',
    isAuto: false,
  });
  recordChatStep('loading', {
    requestId: 'r1',
    trigger: 'retry',
    isAuto: true,
  });
  recordChatStep('request_sent', { requestId: 'r1' });
  recordChatStep('loading', {
    requestId: 'r1',
    trigger: 'retry',
    isAuto: false,
  });
  expect(steps().map(item => item.is_auto)).toEqual([
    undefined,
    true,
    true,
    false,
  ]);
});

it('records why a send was blocked', () => {
  recordChatBlocked('send', 'empty');
  expect(capture).toHaveBeenCalledWith('chat_send_blocked', {
    action: 'send',
    reason: 'empty',
    occurred_at: '2026-01-01T00:00:00.000Z',
    chat_id: undefined,
    message_id: undefined,
  });
});

it('ends a stopped turn as cancelled instead of interrupted', async () => {
  const stream = observeChatStream({ requestId: 'r1' });
  await stream.cancel(async () => stream.closed(false));
  expect(names()).toEqual(['turn_ended']);
  expect(steps()[0].outcome).toBe('cancelled');
});

it('sending again belongs to the new click, even an unknown one', () => {
  const step = { requestId: 'r1', trigger: 'retry' as const };
  recordChatStep('loading', { ...step, clickEventId: 'c1' });
  recordChatStep('loading', { ...step, clickEventId: 'c2' });
  recordChatStep('request_sent', { requestId: 'r1' });
  recordChatStep('loading', step);
  observeChatStream({ requestId: 'r1', clickEventId: 'c3' }).requested();
  expect(
    capture.mock.calls
      .slice(0, 5)
      .map(([, , options]) => options?.parentEventId)
  ).toEqual(['c1', 'c2', 'c2', null, 'c3']);
});

describe('a turn settled from the history', () => {
  const turn = {
    turnId: 'u1',
    messageId: 'a1',
    outcome: 'success' as const,
    hasAnswer: true,
  };

  it('records only the steps the lost connection missed', () => {
    const stream = observeChatStream({ requestId: 'r1', clickEventId: 'c1' });
    frames(stream, [
      user,
      start('a1', 'assistant', { answer_phase: 'answer' }),
      text('a1', 'Hi'),
    ]);
    stream.closed(false);
    settleChatTurn({ requestId: 'r1' }, turn);
    // A late frame of the old connection adds nothing.
    frames(stream, [{ response_type: 'done' }]);
    expect(names()).toEqual([
      'request_accepted',
      'final_started',
      'stream_interrupted',
      'final_ended',
      'turn_ended',
    ]);
    expect(steps().at(-1)).toMatchObject({
      outcome: 'success',
      request_id: 'r1',
      turn_id: 'u1',
      message_id: 'a1',
    });
    expect(capture.mock.calls.at(-1)?.[2]).toEqual({ parentEventId: 'c1' });
  });

  it.each([
    ['done', 'success'],
    ['stopped', 'cancelled'],
    ['error', 'failed'],
  ] as const)(
    'adds nothing after a stream that ended with %s',
    (type, outcome) => {
      const stream = observeChatStream({ requestId: 'r1' });
      frames(stream, [
        user,
        start('a1', 'assistant', { answer_phase: 'answer' }),
        text('a1', 'Hi'),
        end('a1'),
        { response_type: type },
      ]);
      const before = names();
      settleChatTurn({ requestId: 'r1' }, { ...turn, outcome });
      expect(names()).toEqual(before);
      expect(before.filter(step => step === 'turn_ended')).toHaveLength(1);
    }
  );

  it('adds nothing after the user stopped the turn', async () => {
    const stream = observeChatStream({ requestId: 'r1' });
    frames(stream, [user]);
    await stream.cancel(async () => {});
    settleChatTurn({ requestId: 'r1' }, { ...turn, outcome: 'cancelled' });
    expect(names()).toEqual(['request_accepted', 'turn_ended']);
  });

  it('names the message when a resumed stream continues it', () => {
    const stream = observeChatStream({ requestId: 'r1' });
    frames(stream, [text('a1', 'rest'), end('a1'), { response_type: 'done' }]);
    expect(steps().at(-1)).toMatchObject({
      step: 'turn_ended',
      message_id: 'a1',
    });
  });

  it('does not time an answer that was first seen after a reload', () => {
    settleChatTurn({ requestId: 'r1', clickEventId: 'c1' }, turn);
    expect(names()).toEqual(['turn_ended']);
    expect(capture.mock.calls[0][2]).toEqual({ parentEventId: 'c1' });
  });

  it('lets a later attempt end anew', () => {
    recordChatStep('loading', { requestId: 'r1' });
    settleChatTurn({ requestId: 'r1' }, { ...turn, outcome: 'failed' });
    const stream = observeChatStream({ requestId: 'r1' });
    stream.requested();
    frames(stream, [{ response_type: 'done' }]);
    expect(names().filter(step => step === 'turn_ended')).toHaveLength(2);
  });
});

it('ends a turn once when its whole stream is replayed', () => {
  const answer = [
    user,
    start('a1'),
    text('a1', 'Hi', { answer_phase: 'answer' }),
    end('a1'),
    { response_type: 'done' },
  ];
  for (let replay = 0; replay < 2; replay++)
    frames(observeChatStream({ requestId: 'r1' }), answer);
  const once = [
    'request_accepted',
    'final_started',
    'final_ended',
    'turn_ended',
  ];
  expect(names()).toEqual(once);

  const again = observeChatStream({ requestId: 'r1' });
  again.requested();
  frames(again, answer);
  expect(names().filter(name => name === 'turn_ended')).toHaveLength(2);
});

it('ends a rejected tool that never started, once', () => {
  const stream = observeChatStream({ requestId: 'r1' });
  const tool = (id: string, tool_call: object) => ({
    response_type: 'delta',
    id,
    message: { tool_call_id: 'call' },
    attrs: { tool_call },
  });
  frames(stream, [
    user,
    start('waiting'),
    tool('waiting', { interrupts: [{ name: 'x', args: {} }] }),
    start('result', 'tool'),
    tool('result', { status: 'rejected' }),
    tool('result', { status: 'rejected' }),
  ]);
  expect(names()).toEqual(['request_accepted', 'approval_shown', 'tool_ended']);
  expect(steps().at(-1)).toMatchObject({
    outcome: 'cancelled',
    message_id: 'result',
    tool_call_id: 'call',
  });
});

describe('a message added while the run is answering', () => {
  const added = {
    response_type: 'bos',
    role: 'user',
    id: 'u2',
    attrs: { client_request_id: 'r2', turn_id: 'u1' },
  };
  const first = [user, start('a1'), text('a1', 'One'), end('a1')];
  const second = [
    added,
    start('a2'),
    text('a2', 'Two', { answer_phase: 'answer' }),
    end('a2'),
  ];
  const owners = (step: string) =>
    capture.mock.calls
      .filter(([, props]) => (props as { step?: string }).step === step)
      .map(([, props, options]) => {
        const item = props as Record<string, unknown>;
        return [
          item.request_id,
          item.turn_id,
          item.message_id,
          options?.parentEventId,
        ];
      });
  beforeEach(() => {
    recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
    recordChatStep('loading', { requestId: 'r2', clickEventId: 'c2' });
  });

  it('owns the answer that follows, and both end with the run', () => {
    frames(observeChatStream({ requestId: 'r1' }), [
      ...first,
      ...second,
      { response_type: 'done' },
    ]);
    const both = [
      ['r1', 'u1', 'a1', 'c1'],
      ['r2', 'u2', 'a2', 'c2'],
    ];
    expect(owners('final_started')).toEqual(both);
    expect(owners('final_ended')).toEqual(both);
    expect(owners('turn_ended')).toEqual(both);
  });

  it('keeps its answer when the stream is replayed or finished by the history', () => {
    frames(observeChatStream({ requestId: 'r1' }), [
      ...first,
      ...second.slice(0, 3),
    ]);
    frames(observeChatStream({ requestId: 'r1' }), [
      ...first,
      ...second.slice(0, 3),
    ]);
    settleChatTurn(
      { requestId: 'r2' },
      { turnId: 'u1', messageId: 'a2', outcome: 'success', hasAnswer: true }
    );
    expect(owners('final_started')).toHaveLength(2);
    expect(owners('final_ended').at(-1)).toEqual(['r2', 'u2', 'a2', 'c2']);
    expect(owners('turn_ended')).toEqual([
      ['r1', 'u1', 'a1', 'c1'],
      ['r2', 'u2', 'a2', 'c2'],
    ]);
  });

  it('is not carried over when the first message is answered again', () => {
    frames(observeChatStream({ requestId: 'r1' }), [
      ...first,
      ...second,
      { response_type: 'done' },
    ]);
    linkChatTurn('u1', 'r3');
    const again = observeChatStream({ requestId: 'r3', clickEventId: 'c3' });
    again.requested();
    frames(again, [
      start('a3'),
      text('a3', 'Three', { answer_phase: 'answer' }),
      end('a3'),
      { response_type: 'done' },
    ]);
    expect(owners('turn_ended').slice(2)).toEqual([['r3', 'u1', 'a3', 'c3']]);
  });
});

it('names the answer when only its last frames arrive after a resume', () => {
  const opening = [user, start('a1'), text('a1', 'Hi')];
  for (const rest of [[end('a1')], []]) {
    resetChatSteps();
    capture.mockClear();
    frames(observeChatStream({ requestId: 'r1' }), opening);
    frames(observeChatStream({ requestId: 'r1' }), [
      ...rest,
      { response_type: 'done' },
    ]);
    expect(steps().at(-1)).toMatchObject({
      step: 'turn_ended',
      message_id: 'a1',
      turn_id: 'u1',
    });
  }
});

it('ends an attempt once when its failure is told before the history', () => {
  recordChatStep('loading', { requestId: 'r1' });
  const failed = { outcome: 'failed', error_code: 'ERR_NETWORK' } as const;
  recordChatStep('turn_ended', { requestId: 'r1' }, failed);
  settleChatTurn(
    { requestId: 'r1' },
    { turnId: 'u1', messageId: 'a1', outcome: 'success', hasAnswer: true }
  );
  frames(observeChatStream({ requestId: 'r1' }), [{ response_type: 'done' }]);
  const ends = steps().filter(item => item.step === 'turn_ended');
  expect(ends).toHaveLength(1);
  expect(ends[0]).toMatchObject(failed);
});

const loaded = {
  id: 'a1',
  turnId: 'u1',
  phase: 'answer',
  hasToolCalls: false,
} as const;

it.each([true, false])(
  'records an answer that the history opened and the stream finished (text: %s)',
  hasText => {
    recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
    const stream = observeChatStream({ requestId: 'r1' });
    stream.loaded({ ...loaded, hasText });
    frames(stream, [
      ...(hasText ? [] : [text('a1', 'Hi')]),
      end('a1'),
      { response_type: 'done' },
    ]);
    expect(steps().map(item => item.step)).toEqual([
      'loading',
      'final_started',
      'final_ended',
      'turn_ended',
    ]);
    for (const item of steps().slice(1))
      expect(item).toMatchObject({ message_id: 'a1', turn_id: 'u1' });
  }
);

it('names a loaded answer of an earlier session, but not its start', () => {
  const stream = observeChatStream({ requestId: 'r1' });
  stream.loaded({ ...loaded, hasText: true });
  frames(stream, [end('a1'), { response_type: 'done' }]);
  expect(steps()).toHaveLength(1);
  expect(steps()[0]).toMatchObject({
    step: 'turn_ended',
    message_id: 'a1',
    turn_id: 'u1',
  });
});

it('finds the turn of a loaded message from the branch above it', () => {
  const row = (
    id: string,
    role: string,
    parent_id?: string,
    turn_id?: string
  ) => ({ id, parent_id, message: { role }, attrs: { turn_id } }) as const;
  const mapping = Object.fromEntries(
    [
      row('u1', 'user'),
      row('a1', 'assistant', 'u1', 'u1'),
      row('u2', 'user', 'a1', 'u1'),
      row('t2', 'tool', 'u2', 'u1'),
      row('other', 'user', 'a1'),
    ].map(item => [item.id, item])
  );
  const run = (leaf: ReturnType<typeof row>, pages = mapping) =>
    loadedChatRun(leaf, pages).map(turn => [turn.turnId, turn.messages]);
  const answer = row('a2', 'assistant', 't2', 'u1');
  expect(run(answer)).toEqual([
    ['u1', ['a1']],
    ['u2', ['a2']],
  ]);
  // Another branch does not change what the first answer belongs to.
  expect(run(mapping.a1)).toEqual([['u1', ['a1']]]);
  // A message only this page knows is not part of the server's run.
  expect(run(row('a3', 'assistant', 'other', 'u1'))).toEqual([['u1', ['a3']]]);
  // The page can end before the added message, or before the first one.
  linkChatTurn('u2', 'r2');
  expect(run(row('a2', 'assistant', 'u2', 'u1'), {})).toEqual([
    ['u1', []],
    ['u2', ['a2']],
  ]);
  expect(run(answer, {})).toEqual([['u1', ['a2', 't2']]]);
});

it('ends both messages of a run when only its last frame is resumed', () => {
  recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
  recordChatStep('loading', { requestId: 'r2', clickEventId: 'c2' });
  linkChatTurn('u2', 'r2');
  // The opening frame of the added message was missed.
  frames(observeChatStream({ requestId: 'r1' }), [
    user,
    {
      response_type: 'bos',
      role: 'assistant',
      id: 'a2',
      parentId: 'u2',
      attrs: { turn_id: 'u1' },
    },
  ]);
  frames(observeChatStream({ requestId: 'r2' }), [{ response_type: 'done' }]);
  expect(
    steps()
      .filter(item => item.step === 'turn_ended')
      .map(item => [item.request_id, item.turn_id, item.message_id])
  ).toEqual([
    ['r1', 'u1', undefined],
    ['r2', 'u2', 'a2'],
  ]);
});

it.each(['history', 'stream'])(
  'keeps a tool before an added message with its sender (%s)',
  seen => {
    for (const n of [1, 2]) {
      recordChatStep('loading', { requestId: `r${n}`, clickEventId: `c${n}` });
      linkChatTurn(`u${n}`, `r${n}`);
    }
    if (seen === 'history')
      linkChatRun([
        { turnId: 'u1', messages: ['p1'], tools: ['t1'], complete: true },
        { turnId: 'u2', messages: [], complete: true },
      ]);
    const attrs = { turn_id: 'u1' };
    // The added message was already accepted when the run is repeated.
    const added = { response_type: 'bos', role: 'user', id: 'u2', attrs };
    const tool = (status: string) => ({
      response_type: 'delta',
      id: 't1',
      message: {},
      attrs: { tool_call: { status } },
    });
    const bos = (id: string, role: string, parentId: string) => ({
      response_type: 'bos',
      role,
      id,
      parentId,
      attrs,
    });
    frames(observeChatStream({ requestId: 'r2' }), [added]);
    frames(observeChatStream({ requestId: 'r2' }), [
      user,
      bos('p1', 'assistant', 'u1'),
      bos('t1', 'tool', 'p1'),
      tool('running'),
      tool('success'),
      added,
      bos('p2', 'assistant', 'u2'),
      bos('t2', 'tool', 'p2'),
      bos('a2', 'assistant', 't2'),
      { response_type: 'delta', id: 'a2', message: { content: 'Hi' } },
      { response_type: 'eos', id: 'a2' },
      { response_type: 'done' },
    ]);
    const of = (step: string) =>
      steps()
        .filter(item => item.step === step)
        .map(item => [item.request_id, item.turn_id, item.message_id]);
    expect(of('tool_started')).toEqual([['r1', 'u1', 't1']]);
    expect(of('tool_ended')).toEqual([['r1', 'u1', 't1']]);
    expect(of('final_ended')).toEqual([['r2', 'u2', 'a2']]);
    expect(of('turn_ended')).toEqual([
      ['r1', 'u1', 'p1'],
      ['r2', 'u2', 'a2'],
    ]);
  }
);

it('does not give a later answer to a message its run passed over', () => {
  for (const seen of ['stream', 'history']) {
    resetChatSteps();
    capture.mockClear();
    for (const n of [1, 2]) {
      recordChatStep('loading', { requestId: `r${n}`, clickEventId: `c${n}` });
      linkChatTurn(`u${n}`, `r${n}`);
    }
    const attrs = { turn_id: 'u1' };
    const bos = (id: string, role: string, parentId: string) => ({
      response_type: 'bos',
      role,
      id,
      parentId,
      attrs,
    });
    // Nothing was answered between both messages.
    if (seen === 'history')
      linkChatRun([
        { turnId: 'u1', messages: [], complete: true },
        { turnId: 'u2', messages: ['a2'], complete: true },
      ]);
    frames(observeChatStream({ requestId: 'r2' }), [
      ...(seen === 'stream' ? [user, bos('u2', 'user', 'u1')] : []),
      bos('a2', 'assistant', 'u2'),
      { response_type: 'done' },
    ]);
    const ended = () =>
      steps()
        .filter(item => item.step === 'turn_ended')
        .map(item => [item.request_id, item.turn_id, item.message_id]);
    const both = [
      ['r1', 'u1', undefined],
      ['r2', 'u2', 'a2'],
    ];
    expect(ended()).toEqual(both);
    // Another page answers the first message again.
    frames(observeChatStream({}), [
      bos('a3', 'assistant', 'u1'),
      { response_type: 'delta', id: 'a3', message: { content: 'Hi' } },
      { response_type: 'eos', id: 'a3' },
      { response_type: 'done' },
    ]);
    expect(ended()).toEqual([...both, [undefined, 'u1', 'a3']]);
    expect(
      steps()
        .filter(item => item.step === 'final_ended')
        .map(item => item.request_id)
    ).toEqual([undefined]);
  }
});

it('a stream repeating only the end of a loaded answer adds nothing', () => {
  recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
  linkChatTurn('u1', 'r1');
  const loaded = { turnId: 'u1', messages: ['a1'], complete: true };
  linkChatRun([loaded]);
  settleChatTurn(
    { requestId: 'r1' },
    {
      turnId: 'u1',
      messageId: 'a1',
      outcome: 'success',
      hasAnswer: true,
      loaded,
    }
  );
  const count = steps().length;
  const again = observeChatStream({});
  again.loaded({ id: 'a1', turnId: 'u1', hasToolCalls: false, hasText: true });
  frames(again, [{ response_type: 'done' }]);
  expect(steps()).toHaveLength(count);
});

it('records the status of a tool that the history had opened', () => {
  for (const calls of [
    { tool_call_summaries: [{ id: 'call', name: 'web_search' }] },
    {
      message: {
        role: 'assistant',
        tool_calls: [{ id: 'call', function: { name: 'web_search' } }],
      },
    },
  ]) {
    resetChatSteps();
    capture.mockClear();
    const row = (id: string, role: string, parent_id?: string, more = {}) => ({
      id,
      parent_id,
      message: { role },
      attrs: { turn_id: 'u1' },
      ...more,
    });
    const tool = (status: string) => ({
      response_type: 'delta',
      id: 't1',
      message: { tool_call_id: 'call' },
      attrs: { tool_call: { status } },
    });
    const mapping = {
      u1: row('u1', 'user'),
      p1: row('p1', 'assistant', 'u1', {
        ...calls,
      }),
    };
    recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
    linkChatTurn('u1', 'r1');
    linkChatRun(loadedChatRun(row('t1', 'tool', 'p1'), mapping));
    // The history alone does not tell when the tool started.
    expect(names()).toEqual(['loading']);
    frames(observeChatStream({ requestId: 'r1' }), [
      tool('running'),
      tool('success'),
    ]);
    expect(
      steps()
        .slice(1)
        .map(item => [
          item.step,
          item.request_id,
          item.turn_id,
          item.message_id,
          item.tool_name,
        ])
    ).toEqual([
      ['tool_started', 'r1', 'u1', 't1', 'web_search'],
      ['tool_ended', 'r1', 'u1', 't1', 'web_search'],
    ]);
  }
});

it('a tool finishing in the background does not take over the answer', () => {
  for (const n of [1, 2]) {
    recordChatStep('loading', { requestId: `r${n}`, clickEventId: `c${n}` });
    linkChatTurn(`u${n}`, `r${n}`);
  }
  const attrs = { turn_id: 'u1' };
  const bos = (id: string, role: string, parentId: string) => ({
    response_type: 'bos',
    role,
    id,
    parentId,
    attrs,
  });
  const tool = (status: string) => ({
    response_type: 'delta',
    id: 't1',
    message: { tool_call_id: 'call' },
    attrs: { tool_call: { status } },
  });
  const stream = observeChatStream({ requestId: 'r1' });
  frames(stream, [
    user,
    bos('p1', 'assistant', 'u1'),
    bos('t1', 'tool', 'p1'),
    tool('running'),
    bos('u2', 'user', 't1'),
    bos('a2', 'assistant', 'u2'),
    tool('success'),
  ]);
  expect(stream.requestId()).toBe('r2');
  stream.frame({ response_type: 'done' } as ChatResponse);
  const of = (step: string) =>
    steps()
      .filter(item => item.step === step)
      .map(item => [item.request_id, item.turn_id, item.message_id]);
  expect(of('tool_ended')).toEqual([['r1', 'u1', 't1']]);
  expect(of('turn_ended')).toEqual([
    ['r1', 'u1', 'p1'],
    ['r2', 'u2', 'a2'],
  ]);
});

it('moves an open tool to the added message the history shows above it', () => {
  recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
  recordChatStep('loading', { requestId: 'r2', clickEventId: 'c2' });
  linkChatTurn('u1', 'r1');
  const tool = (status: string) => ({
    response_type: 'delta',
    id: 't2',
    message: {},
    attrs: { tool_call: { status } },
  });
  // Neither the added message nor its link had arrived.
  frames(observeChatStream({ requestId: 'r1' }), [
    start('p2'),
    start('t2', 'tool'),
  ]);
  linkChatTurn('u2', 'r2');
  linkChatRun([
    { turnId: 'u1', messages: [], complete: true },
    { turnId: 'u2', messages: ['p2'], tools: ['t2'], complete: true },
  ]);
  frames(observeChatStream({ requestId: 'r2' }), [
    tool('running'),
    tool('success'),
  ]);
  expect(
    steps()
      .filter(item => String(item.step).startsWith('tool_'))
      .map(item => [item.step, item.request_id, item.turn_id])
  ).toEqual([
    ['tool_started', 'r2', 'u2'],
    ['tool_ended', 'r2', 'u2'],
  ]);
});

it('a stream joined at a tool opening keeps the sender the history told', () => {
  for (const n of [1, 2]) {
    recordChatStep('loading', { requestId: `r${n}`, clickEventId: `c${n}` });
    linkChatTurn(`u${n}`, `r${n}`);
  }
  linkChatRun([
    { turnId: 'u1', messages: ['p1'], tools: ['t1'], complete: true },
    { turnId: 'u2', messages: [], complete: true },
  ]);
  frames(observeChatStream({ requestId: 'r2' }), [
    {
      response_type: 'bos',
      role: 'tool',
      id: 't1',
      parentId: 'p1',
      attrs: { turn_id: 'u1' },
    },
    {
      response_type: 'delta',
      id: 't1',
      message: {},
      attrs: { tool_call: { status: 'running' } },
    },
  ]);
  expect(
    steps()
      .filter(item => item.step === 'tool_started')
      .map(item => [item.request_id, item.turn_id])
  ).toEqual([['r1', 'u1']]);
});

describe('a stream that stops', () => {
  const attrs = { turn_id: 'u1' };
  const bos = (id: string, role: string, parentId: string) => ({
    response_type: 'bos',
    role,
    id,
    parentId,
    attrs,
  });
  const send = (n: number, turnId: string, trigger = 'send') => {
    recordChatStep('loading', {
      requestId: `r${n}`,
      clickEventId: `c${n}`,
      trigger: trigger as 'send',
    });
    linkChatTurn(turnId, `r${n}`);
  };
  const stop = async (
    requestId: string | undefined,
    id: string,
    role: string,
    run: LoadedTurn[],
    repeated: unknown[]
  ) => {
    linkChatRun(run);
    const stream = observeChatStream(requestId ? { requestId } : {});
    stream.loaded({
      id,
      role,
      turnId: run[run.length - 1].turnId,
      hasToolCalls: false,
      hasText: false,
    });
    frames(stream, repeated);
    await stream.cancel(async () => {});
    return steps()
      .filter(item => item.step === 'turn_ended')
      .map(item => [item.request_id, item.turn_id, item.message_id]);
  };

  it('names the reply that came after the loaded message', async () => {
    send(1, 'u1');
    const run = [
      { turnId: 'u1', messages: ['p1'], tools: ['t1'], complete: true },
    ];
    expect(
      await stop('r1', 't1', 'tool', run, [bos('a1', 'assistant', 't1')])
    ).toEqual([['r1', 'u1', 'a1']]);
  });

  it('knows the request of a loaded message without a reply', async () => {
    send(1, 'u1');
    const run = [{ turnId: 'u1', messages: [], complete: true }];
    expect(await stop(undefined, 'u1', 'user', run, [])).toEqual([
      ['r1', 'u1', 'u1'],
    ]);
  });
});

it('a reply made elsewhere is not of the request still waiting', () => {
  const reply = (id: string, run?: string) => ({
    response_type: 'bos',
    role: 'assistant',
    id,
    parentId: 'u1',
    attrs: { turn_id: 'u1', turn_run_id: run },
  });
  const loaded = (id: string, startedBy?: string) => [
    { turnId: 'u1', startedBy, complete: true, messages: [id] },
  ];
  recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
  linkChatTurn('u1', 'r1');
  // Another run began it.
  expect(settledChatRequest(loaded('b1', 'elsewhere'), true)).toBe(undefined);
  // This request already has a reply.
  frames(observeChatStream({ requestId: 'r1' }), [reply('a1')]);
  expect(settledChatRequest(loaded('b2'), true)).toBe(undefined);
  const stream = observeChatStream({ requestId: 'r1', clickEventId: 'c1' });
  frames(stream, [
    reply('b3', 'elsewhere'),
    { response_type: 'delta', id: 'b3', message: { content: 'Hi' } },
    { response_type: 'eos', id: 'b3' },
  ]);
  const last = steps().at(-1)!;
  expect(last.step).toBe('final_ended');
  expect(last.message_id).toBe('b3');
  expect(last.request_id).toBe(undefined);
  expect(capture.mock.calls.at(-1)?.[2]?.parentEventId).toBe(null);
});

it('a partly loaded branch keeps the message a reply was recorded under', () => {
  for (const [turn, request] of [
    ['u1', 'r1'],
    ['u2', 'r2'],
  ]) {
    recordChatStep('loading', { requestId: request });
    linkChatTurn(turn, request);
  }
  const attrs = { turn_id: 'u1', answer_phase: 'answer' };
  const stream = observeChatStream({ requestId: 'r1' });
  frames(stream, [
    {
      response_type: 'bos',
      role: 'user',
      id: 'u2',
      attrs: { turn_id: 'u1', client_request_id: 'r2' },
    },
    {
      response_type: 'bos',
      role: 'assistant',
      id: 'a2',
      parentId: 'u2',
      attrs,
    },
  ]);
  linkChatRun([{ turnId: 'u1', messages: ['a2'] }]);
  frames(stream, [
    { response_type: 'delta', id: 'a2', message: { content: 'Hi' }, attrs },
  ]);
  const last = steps().at(-1)!;
  expect(last.step).toBe('final_started');
  expect(last.request_id).toBe('r2');
  expect(last.turn_id).toBe('u2');
});

it('replayed text of an earlier loaded message is not timed', () => {
  recordChatStep('loading', { requestId: 'r1' });
  recordChatStep('loading', { requestId: 'r2' });
  linkChatTurn('u1', 'r1');
  linkChatTurn('u2', 'r2');
  linkChatRun([
    { turnId: 'u1', complete: true, messages: ['a1'] },
    { turnId: 'u2', complete: true, messages: [] },
  ]);
  const stream = observeChatStream({ requestId: 'r2' });
  stream.loaded({
    id: 'u2',
    role: 'user',
    turnId: 'u2',
    hasToolCalls: false,
    hasText: true,
  });
  frames(stream, [
    {
      response_type: 'delta',
      id: 'a1',
      message: { content: 'Hi' },
      attrs: { answer_phase: 'answer' },
    },
    { response_type: 'eos', id: 'a1' },
  ]);
  expect(names()).not.toContain('final_started');
});

it('resuming at a tool does not take it for the answer', () => {
  recordChatStep('loading', { requestId: 'r1' });
  linkChatTurn('u1', 'r1');
  linkChatRun([
    { turnId: 'u1', complete: true, messages: ['p1'], tools: ['t1'] },
  ]);
  const stream = observeChatStream({ requestId: 'r1' });
  const tool = {
    id: 't1',
    role: 'tool',
    turnId: 'u1',
    hasToolCalls: false,
    hasText: true,
  };
  stream.loaded({ ...tool, phase: 'answer' });
  frames(stream, [{ response_type: 'eos', id: 't1' }]);
  expect(names()).not.toContain('final_started');
});

it('a retry does not take the failed reply it replaces', () => {
  recordChatStep('loading', { requestId: 'r1', trigger: 'retry' });
  linkChatTurn('u1', 'r1');
  linkChatRun([{ turnId: 'u1', complete: true, messages: ['old'] }]);
  observeChatStream({ requestId: 'r1' }).failed('x');
  const last = steps().at(-1)!;
  expect(last.step).toBe('turn_ended');
  expect(last.message_id).toBe(undefined);
});

it('a step that cannot be recorded does not break the chat', () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const stream = observeChatStream({ requestId: 'r1' });
  capture.mockImplementation(() => {
    throw new Error('broken');
  });
  frames(stream, [user, { response_type: 'done' }]);
  capture.mockReset();
  expect(log).toHaveBeenCalledTimes(2);
  log.mockRestore();
});

it('a message added from elsewhere does not take the click of this stream', () => {
  const stream = observeChatStream({ requestId: 'r1', clickEventId: 'c1' });
  stream.requested();
  const attrs = { turn_id: 'u1', client_request_id: 'r2' };
  capture.mockClear();
  frames(stream, [
    { response_type: 'bos', role: 'user', id: 'u2', attrs },
    { ...start('a2'), parentId: 'u2' },
    text('a2', 'Hi'),
    end('a2'),
    { response_type: 'done' },
  ]);
  const own = capture.mock.calls.filter(
    ([, props]) => (props as { request_id?: string }).request_id === 'r2'
  );
  expect(own.map(([, props]) => (props as { step: string }).step)).toEqual([
    'request_accepted',
    'final_started',
    'final_ended',
    'turn_ended',
  ]);
  for (const [, , options] of own) expect(options?.parentEventId).toBeNull();
});

it.each(['loaded', 'stream'])(
  'a first reply of another run is not of the request waiting (%s)',
  source => {
    recordChatStep('loading', { requestId: 'r1', clickEventId: 'c1' });
    linkChatTurn('u1', 'r1');
    const stream = observeChatStream({ requestId: 'r1', clickEventId: 'c1' });
    capture.mockClear();
    if (source === 'loaded') {
      const turn = { turnId: 'u1', startedBy: 'elsewhere', complete: true };
      linkChatRun([{ ...turn, messages: ['b1'] }]);
      const shown = { phase: 'answer', hasToolCalls: false, hasText: true };
      stream.loaded({ id: 'b1', ...turn, ...shown } as Parameters<
        typeof stream.loaded
      >[0]);
    } else
      frames(stream, [start('b1', 'assistant', { turn_run_id: 'elsewhere' })]);
    frames(stream, [text('b1', 'Hi'), end('b1'), { response_type: 'done' }]);
    expect(steps().filter(item => item.request_id)).toEqual([]);
    expect(stream.requestId()).toBeUndefined();
  }
);

it('the run ID does not keep a request from its own later answers', () => {
  for (const [turn, request] of [
    ['u1', 'r1'],
    ['u2', 'r2'],
  ]) {
    recordChatStep('loading', { requestId: request });
    linkChatTurn(turn, request);
  }
  // The run of the first message goes on to answer the added one.
  const attrs = { turn_id: 'u1', turn_run_id: 'r1' };
  frames(observeChatStream({ requestId: 'r1' }), [
    {
      response_type: 'bos',
      role: 'assistant',
      id: 'a2',
      parentId: 'u2',
      attrs,
    },
    { response_type: 'done' },
  ]);
  expect(steps().at(-1)!.request_id).toBe('r2');
  // Its run is not named after a request that was sent without its ID.
  for (const [requestId, trigger] of [
    ['r3', 'regenerate'],
    ['r4', 'retry'],
  ] as const) {
    recordChatStep('loading', { requestId, trigger, isServerNamed: true });
    linkChatTurn('u1', requestId);
    const again = { turn_id: 'u1', turn_run_id: 'other' };
    frames(observeChatStream({ requestId }), [
      {
        response_type: 'bos',
        role: 'assistant',
        id: `a-${requestId}`,
        parentId: 'u1',
        attrs: again,
      },
      { response_type: 'done' },
    ]);
    expect(steps().at(-1)!.message_id).toBe(`a-${requestId}`);
    expect(steps().at(-1)!.request_id).toBe(requestId);
  }
});

it('a loaded reply can be the one that is being replaced', () => {
  const old = [{ turnId: 'u1', complete: true, messages: ['old'] }];
  recordChatStep('loading', { requestId: 'r1', trigger: 'retry' });
  linkChatTurn('u1', 'r1');
  expect(settledChatRequest(old, false, 'r1')).toBeUndefined();
  recordChatStep('loading', { requestId: 'r2', isServerNamed: true });
  linkChatTurn('u1', 'r2');
  expect(settledChatRequest(old, true)).toBeUndefined();
});
