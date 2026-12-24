/** @jest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { http } from '@/lib/request';

import { usePaymentSession } from './usePaymentSession';

jest.mock('@/lib/request', () => ({
  http: { get: jest.fn(), post: jest.fn() },
}));
const get = jest.mocked(http.get),
  post = jest.mocked(http.post);
const paid = jest.fn();
let root: Root;
let value: ReturnType<typeof usePaymentSession>;
function Probe({ auto = false, active = true }) {
  value = usePaymentSession('ns', active, auto, paid);
  return null;
}
async function tick(ms = 1500) {
  await act(() => jest.advanceTimersByTimeAsync(ms));
}
function session(code = 'code', days = 3) {
  return {
    session_id: 'id',
    code,
    expires_at: new Date(Date.now() + days * 86400000).toISOString(),
  };
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  jest.useFakeTimers();
  jest.resetAllMocks();
  root = createRoot(document.createElement('div'));
  post.mockResolvedValue(session());
  get.mockResolvedValue({ paid: false });
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});
it('creates one session, waits for the settled order and stops polling', async () => {
  await act(async () => root.render(<Probe />));
  await tick(150);
  expect(value.code).toBe('code');
  expect(paid).not.toHaveBeenCalled();
  get.mockResolvedValue({ paid: true, order_id: 'order' });
  await tick(6000);
  expect(paid).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
});
it('hides a failed refresh, then retries without replacing the session', async () => {
  post
    .mockResolvedValueOnce(session('old', 1))
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(session('new'));
  await act(async () => root.render(<Probe />));
  await tick(150);
  expect(value.issue).toBe('refresh');
  expect(value.code).toBeUndefined();
  await act(async () => value.retry());
  expect(value.code).toBe('new');
  expect(post.mock.calls.map(c => c[0])).toEqual([
    'payments/sessions',
    'payments/sessions/id/code',
    'payments/sessions/id/code',
  ]);
});
it('checks the contract before signing and locks the selection until settlement', async () => {
  get
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce({ paid: false })
    .mockResolvedValueOnce({ status: 'signing', order_id: 'o', amount: 3500 });
  await act(async () => root.render(<Probe auto />));
  await tick(150);
  expect(get.mock.calls[0][0]).toBe('auto-renewals');
  expect(value.locked).toBe(true);
  expect(value.code).toBeUndefined();
  expect(paid).not.toHaveBeenCalled();
  post.mockResolvedValueOnce({ canceled: false });
  await act(async () => value.retry());
  expect(post.mock.calls[1].slice(0, 2)).toEqual([
    'payments/wechat/pap/signup/o/cancel',
    { sessionId: 'id' },
  ]);
  expect(value.locked).toBe(true);
});
it('does not create a code when signing is blocked', async () => {
  get.mockResolvedValueOnce([
    { namespace_id: 'ns', tier: 'premium', status: 'active' },
  ]);
  await act(async () => root.render(<Probe auto />));
  await tick(150);
  expect(value.issue).toBe('unavailable');
  expect(post).not.toHaveBeenCalled();
});
it('ignores a late settlement after leaving the dialog', async () => {
  let resolve!: (s: unknown) => void;
  get.mockReturnValueOnce(
    new Promise(r => {
      resolve = r;
    })
  );
  await act(async () => root.render(<Probe />));
  await tick(150);
  await act(async () => root.render(<Probe active={false} />));
  await act(async () => resolve({ paid: true, order_id: 'old' }));
  expect(value.code).toBeUndefined();
  expect(paid).not.toHaveBeenCalled();
});
it('recovers queries on the original session after network errors', async () => {
  get.mockRejectedValue(new Error());
  await act(async () => root.render(<Probe />));
  await tick(3300);
  expect(value.issue).toBe('query');
  get.mockResolvedValue({ paid: true, order_id: 'id' });
  await act(async () => value.retry());
  expect(paid).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledTimes(1);
});
