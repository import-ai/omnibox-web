import type { ChatResponse } from '@/page/chat/core/types/chatResponse';

import { captureAtomic } from './atomicEvents';
import {
  loadedChatTurn,
  observeChatStream,
  recordChatBlocked,
  recordChatStep,
  resetChatSteps,
  settleChatTurn,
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
  const leaf = { id: 'a1', message: { role: 'assistant', content: 'Hi' } };
  const second = observeChatStream({}, { leaf });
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

  const again = observeChatStream({
    requestId: 'r2',
    clickEventId: 'c2',
    trigger: 'regenerate',
    turnId: 'u1',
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
      { turnId: 'u2', messageId: 'a2', outcome: 'success', hasAnswer: true }
    );
    expect(owners('final_started')).toHaveLength(2);
    expect(owners('final_ended').at(-1)).toEqual(['r2', 'u2', 'a2', 'c2']);
    // Only the newest turn is ended by the history.
    expect(owners('turn_ended')).toEqual([['r2', 'u2', 'a2', 'c2']]);
  });

  it('is not carried over when the first message is answered again', () => {
    frames(observeChatStream({ requestId: 'r1' }), [
      ...first,
      ...second,
      { response_type: 'done' },
    ]);
    const again = observeChatStream({
      requestId: 'r3',
      clickEventId: 'c3',
      turnId: 'u1',
    });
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

describe('whose answer a message is', () => {
  type Leaf = Parameters<typeof loadedChatTurn>[0];
  const row = (id: string, role: string, parent_id = '', attrs = {}): Leaf => ({
    id,
    parent_id,
    status: 'success',
    message: { role, content: 'Hi' },
    attrs,
  });
  const u1 = row('u1', 'user', '', { client_request_id: 'r1' });
  const reply = (id: string, run: string, parent = 'u1') =>
    row(id, 'assistant', parent, {
      turn_id: 'u1',
      turn_run_id: run,
      answer_phase: 'answer',
    });
  const bos = ({ id, parent_id, message, attrs }: Leaf) => ({
    response_type: 'bos',
    role: message.role,
    id,
    parentId: parent_id,
    attrs,
  });
  const requestOf = (leaf: Leaf, ...others: Leaf[]) =>
    loadedChatTurn(
      leaf,
      Object.fromEntries([u1, ...others].map(item => [item.id, item]))
    ).requestId;
  const send = (
    requestId: string,
    trigger: 'send' | 'retry' | 'regenerate' = 'send'
  ) =>
    recordChatStep('loading', {
      requestId,
      clickEventId: `c-${requestId}`,
      trigger,
    });

  it('is told by the message above it and the run', () => {
    expect(requestOf(reply('a1', 'r1'))).toBe('r1');
    expect(requestOf(reply('b1', 'elsewhere'))).toBeUndefined();
    // The page may not reach the message it answers.
    expect(requestOf(reply('a1', 'r1', 'missing'))).toBeUndefined();
    // An added message is answered by the run of the message before it.
    const added = row('u2', 'user', 'a1', {
      turn_id: 'u1',
      client_request_id: 'r2',
    });
    expect(requestOf(reply('a2', 'r1', 'u2'), added)).toBe('r2');
  });

  it('is told by the stream that showed it', () => {
    send('r2', 'regenerate');
    const stream = observeChatStream({ requestId: 'r2', turnId: 'u1' });
    frames(stream, [bos(reply('p2', 'server-run'))]);
    // The answer came after a disconnection.
    const answer = reply('a2', 'server-run', 'p2');
    expect(requestOf(answer, reply('p2', 'server-run'))).toBe('r2');
    expect(requestOf(reply('a1', 'r1'))).toBe('r1');
  });

  it.each(['failed', 'stopped'])(
    'is not the retry that replaces it (%s)',
    status => {
      const old = { ...reply('old', 'r1'), status };
      send('r1');
      frames(observeChatStream({ requestId: 'r1' }), [bos(u1), bos(old)]);
      expect(requestOf(old)).toBe('r1');
      send('r1', 'retry');
      expect(requestOf(old)).toBeUndefined();
    }
  );

  it('is not the request waiting when another run is resumed', () => {
    send('r1');
    capture.mockClear();
    for (const leaf of [u1, reply('b1', 'elsewhere')]) {
      const stream = observeChatStream({}, { leaf, mapping: { u1 } });
      frames(stream, [
        bos(reply('b1', 'elsewhere')),
        text('b1', 'Hi'),
        end('b1'),
        { response_type: 'done' },
      ]);
      expect(stream.requestId()).toBeUndefined();
      expect(stream.clickEventId()).toBeUndefined();
    }
    expect(steps().filter(item => item.request_id)).toEqual([]);
  });

  it('is not the first request when its message is answered again', () => {
    // After a reload, the replayed question still names that request.
    frames(observeChatStream({}, {}), [
      bos(u1),
      bos(reply('b1', 'elsewhere')),
      { response_type: 'done' },
    ]);
    expect(steps()).toMatchObject([{ step: 'turn_ended', message_id: 'b1' }]);
    expect(steps()[0].request_id).toBeUndefined();
  });

  it('is another run that a sending stream reconnected to', () => {
    send('r2', 'regenerate');
    const stream = observeChatStream({ requestId: 'r2', turnId: 'u1' });
    frames(stream, [bos(reply('a2', 'server-run'))]);
    expect(stream.requestId()).toBe('r2');
    frames(stream, [bos(reply('b1', 'elsewhere'))]);
    expect(stream.requestId()).toBeUndefined();
  });

  it('keeps the click and the first text of an answer the history opened', () => {
    for (const content of ['Hi', '']) {
      resetChatSteps();
      send('r1');
      capture.mockClear();
      const leaf = reply('a1', 'r1');
      leaf.message.content = content;
      const stream = observeChatStream({}, { leaf, mapping: { u1 } });
      expect(stream.clickEventId()).toBe('c-r1');
      frames(stream, [
        ...(content ? [] : [text('a1', 'Hi')]),
        end('a1'),
        { response_type: 'done' },
      ]);
      expect(names()).toEqual(['final_started', 'final_ended', 'turn_ended']);
      for (const item of steps())
        expect(item).toMatchObject({
          request_id: 'r1',
          turn_id: 'u1',
          message_id: 'a1',
        });
    }
  });

  it('has no known start or click after a reload', () => {
    const leaf = reply('a1', 'r1');
    const stream = observeChatStream({}, { leaf, mapping: { u1 } });
    expect(stream.clickEventId()).toBeUndefined();
    frames(stream, [text('a1', 'Hi'), end('a1'), { response_type: 'done' }]);
    expect(names()).toEqual(['turn_ended']);
    expect(steps()[0].request_id).toBe('r1');
  });

  it('stays the same while an earlier tool finishes in the background', () => {
    const tool = (status: string) => ({
      response_type: 'delta',
      id: 't1',
      message: {},
      attrs: { tool_call: { status } },
    });
    const attrs = { turn_id: 'u1', client_request_id: 'r2' };
    const stream = observeChatStream({ requestId: 'r1' });
    frames(stream, [
      bos(u1),
      bos(reply('p1', 'r1')),
      bos({ ...reply('t1', 'r1', 'p1'), message: { role: 'tool' } }),
      tool('running'),
      bos(row('u2', 'user', 't1', attrs)),
      bos(reply('a2', 'r1', 'u2')),
      tool('success'),
      { response_type: 'done' },
    ]);
    expect(
      steps().map(item => [item.step, item.request_id, item.turn_id])
    ).toEqual([
      ['request_accepted', 'r1', 'u1'],
      ['tool_started', 'r1', 'u1'],
      ['request_accepted', 'r2', 'u2'],
      ['tool_ended', 'r1', 'u1'],
      ['turn_ended', 'r1', 'u1'],
      ['turn_ended', 'r2', 'u2'],
    ]);
  });
});
