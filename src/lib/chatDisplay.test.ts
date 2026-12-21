/** @jest-environment jsdom */
import {
  bindErrorMessage,
  recordDisplay,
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
