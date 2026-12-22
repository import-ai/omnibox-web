/** @jest-environment jsdom */
import {
  bindErrorMessage,
  recordDisplay,
  restartDecisionDisplay,
  startErrorAttempt,
} from './chatDisplay';

test('dedupes a displayed row but preserves a new attempt with the same request id', () => {
  const send = jest.fn();
  const row = {
    surface: 'inline' as const,
    requestId: 'r',
    messageId: 'm',
    chatId: 'c',
    code: 'content_filter_input',
    text: 'safe',
    error_message: 'private',
    query: 'private',
  };
  startErrorAttempt('r', { action_id: 'a', trace_id: 't' });
  bindErrorMessage('r', 'm');
  expect(send).not.toHaveBeenCalled();
  recordDisplay(row, send);
  recordDisplay({ ...row, requestId: undefined }, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).toEqual({
    action_id: 'a',
    trace_id: 't',
    stage: 'display',
    user_visible: true,
    display_message: 'safe',
    error_surface: 'inline',
    error_code: 'content_filter_input',
    chat_id: 'c',
    message_id: 'm',
  });
  startErrorAttempt('r', { action_id: 'b' });
  recordDisplay(row, send);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][0].action_id).toBe('b');
});
test.each([
  'content_filter_input',
  'content_filter_output',
  'content_filter_unknown',
  'ERR_NETWORK',
])('keeps %s without requiring a message', code => {
  const send = jest.fn();
  recordDisplay({ surface: 'toast', code, text: 'localized' }, send);
  expect(send.mock.calls[0][0].error_code).toBe(code);
});
test('never sends unrecognized raw error details', () => {
  const send = jest.fn();
  recordDisplay({ surface: 'toast', text: '', code: 'x' }, send);
  expect(send).not.toHaveBeenCalled();
  recordDisplay(
    { surface: 'toast', text: '[redacted]', code: 'secret@example.com' },
    send
  );
  expect(send.mock.calls[0][0].error_code).toBe('unknown');
});

test('distinct notices survive row recycling, late message IDs and unrelated attempts', () => {
  const seen: string[] = [];
  const send = (p: { display_message: string }) => seen.push(p.display_message);
  const row = {
    surface: 'inline' as const,
    chatId: 'thread',
    requestId: 'pending-3471',
    text: 'send failed',
  };
  startErrorAttempt(row.requestId, { action_id: 'first' });
  recordDisplay(row, send);
  const bound = { ...row, messageId: 'bound-3471' };
  bindErrorMessage(row.requestId, bound.messageId);
  recordDisplay(bound, send);
  for (const notice of ['decision', 'image:0', 'image:1']) {
    const other = { ...bound, notice, text: notice };
    recordDisplay(other, send);
    recordDisplay(other, send);
  }
  for (let i = 0; i < 513; i++)
    startErrorAttempt('other-' + i, { action_id: 'other-' + i });
  recordDisplay(bound, send);
  expect(seen).toEqual(['send failed', 'decision', 'image:0', 'image:1']);
});
test('a rejected capture does not consume the row', () => {
  const row = {
    surface: 'inline' as const,
    messageId: 'sdk-3471',
    text: 'safe',
  };
  let calls = 0;
  for (let i = 0; i < 3; i++) recordDisplay(row, () => ++calls > 1);
  expect(calls).toBe(2);
});

test('only a new decision attempt reopens its own notice', () => {
  const row = {
    surface: 'inline' as const,
    chatId: 'c',
    messageId: 'd',
    notice: 'decision',
    text: 'failed',
  };
  const seen: unknown[] = [];
  startErrorAttempt('parent', { action_id: 'unrelated' });
  bindErrorMessage('parent', 'd');
  const send = (p: { action_id?: string }) => seen.push(p.action_id);
  recordDisplay(row, send);
  recordDisplay(row, send);
  restartDecisionDisplay('c', 'd');
  recordDisplay(row, send);
  expect(seen).toEqual([undefined, undefined]);
});
