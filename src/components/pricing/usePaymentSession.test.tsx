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
    .mockResolvedValueOnce(session('old', 9 / 1440))
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(session('new'));
  await act(async () => root.render(<Probe />));
  await tick(151);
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

it('hides the QR on scan and honors a late settlement after a reported failure', async () => {
  get
    .mockResolvedValueOnce({ paid: false, status: 'paying' })
    .mockResolvedValueOnce({
      paid: false,
      status: 'failed',
      reason: 'failed',
    })
    .mockResolvedValue({ paid: true, order_id: 'paid' });
  await act(async () => root.render(<Probe />));
  await tick(150);
  expect(value.locked).toBe(true);
  expect(value.code).toBeUndefined();
  await tick();
  expect(value.issue).toBe('checkout_failed');
  await tick(4500);
  expect(paid).toHaveBeenCalledTimes(1);
});

it('rotates a used code once, keeping the session for late settlement', async () => {
  get.mockResolvedValue({ status: 'failed', reason: 'failed' });
  await act(async () => root.render(<Probe />));
  await tick(150);
  expect(value.issue).toBe('checkout_failed');
  post.mockResolvedValueOnce(session('replacement'));
  get.mockResolvedValue({ status: 'waiting' });
  await act(async () => {
    value.retry();
    value.retry();
  });
  expect(post.mock.calls.map(c => c[0])).toEqual([
    'payments/sessions',
    'payments/sessions/id/code',
  ]);
  expect(value.code).toBe('replacement');
  expect(value.locked).toBe(false);
  get.mockResolvedValue({
    status: 'success',
    paid: true,
    order_id: 'old-order',
  });
  await tick();
  expect(paid).toHaveBeenCalledTimes(1);
});

it('never treats a fulfillment issue as permission to pay again', async () => {
  get.mockResolvedValue({
    status: 'failed',
    reason: 'fulfillment_failed',
    paid: false,
  });
  await act(async () => root.render(<Probe />));
  await tick(150);
  expect(value.issue).toBe('checkout_settlement');
  await act(async () => value.retry());
  await tick();
  expect(post).toHaveBeenCalledTimes(1);
  expect(value.locked).toBe(true);
});

it('reuses the regular session after looking at signing', async () => {
  post
    .mockResolvedValueOnce(session('old'))
    .mockResolvedValueOnce({ ...session('sign'), session_id: 'other' });
  get.mockImplementation(async path =>
    path === 'auto-renewals' ? [] : { status: null }
  );
  await act(async () => root.render(<Probe />));
  await tick(150);
  await act(async () => root.render(<Probe auto />));
  await tick(150);
  expect(value.code).toBe('sign');
  await act(async () => root.render(<Probe />));
  await tick(150);
  expect(value.code).toBe('old');
  expect(post).toHaveBeenCalledTimes(2);
});
it('does not refresh until ten minutes remain', async () => {
  post
    .mockImplementationOnce(async () => session('old', 30 / 1440))
    .mockResolvedValueOnce(session('rotated'));
  await act(async () => root.render(<Probe />));
  await tick(150);
  await tick(20 * 60000 - 1);
  expect(value.code).toBe('old');
  await tick(1);
  expect(value.code).toBe('rotated');
});
it('immediately rechecks a payment confirmed during refresh', async () => {
  get
    .mockResolvedValueOnce({ status: 'paying' })
    .mockResolvedValue({ paid: true, order_id: 'o' });
  await act(async () => root.render(<Probe />));
  await tick(150);
  post.mockRejectedValueOnce({
    response: { data: { code: 'SESSION_ALREADY_PAID' } },
  });
  await act(async () => value.retry());
  expect(paid).toHaveBeenCalledTimes(1);
});
it('refreshes a pending order even when the code has ample time left', async () => {
  get
    .mockResolvedValueOnce({ status: 'paying' })
    .mockResolvedValue({ status: 'waiting' });
  await act(async () => root.render(<Probe />));
  await tick(150);
  expect(value.canRefresh).toBe(true);
  post.mockResolvedValueOnce(session('new'));
  await act(async () => value.retry());
  expect(value.code).toBe('new');
  expect(value.locked).toBe(false);
  expect(post.mock.calls[1][0]).toBe('payments/sessions/id/code');
});

it('discards a pending poll from before manual code rotation', async () => {
  let resolve!: (data: unknown) => void;
  get.mockResolvedValueOnce({ status: 'paying' }).mockReturnValueOnce(
    new Promise(r => {
      resolve = r;
    })
  );
  await act(async () => root.render(<Probe />));
  await tick(1650);
  post.mockResolvedValueOnce(session('fresh'));
  await act(async () => value.retry());
  await act(async () => resolve({ status: 'failed', reason: 'failed' }));
  expect(value.code).toBe('fresh');
  expect(value.issue).toBeUndefined();
});

it('requires a confirmed PAP cancellation before replacing a signing session', async () => {
  get
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce({ status: 'paying' })
    .mockResolvedValueOnce({ status: 'signing', order_id: 'o' })
    .mockResolvedValueOnce([])
    .mockResolvedValue({ status: null });
  await act(async () => root.render(<Probe auto />));
  await tick(150);
  post
    .mockResolvedValueOnce({ canceled: true })
    .mockResolvedValueOnce(session('signed-again'));
  await act(async () => value.retry());
  await tick(150);
  expect(value.code).toBe('signed-again');
});

it('backs off on rate limits and recovers without a second session', async () => {
  get.mockRejectedValueOnce({ response: { status: 429 } });
  await act(async () => root.render(<Probe />));
  await tick(150);
  await tick(5999);
  expect(get).toHaveBeenCalledTimes(1);
  await tick(1);
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
});

it('preserves the signing fulfillment failure and never offers a second debit', async () => {
  get.mockResolvedValueOnce([]).mockResolvedValueOnce({
    paid: false,
    status: 'failed',
    reason: 'fulfillment_failed',
  });
  await act(async () => root.render(<Probe auto />));
  await tick(150);
  expect(value.issue).toBe('fulfillment_failed');
  await act(async () => value.retry());
  expect(post).toHaveBeenCalledTimes(1);
  expect(value.canRefresh).toBe(false);
});
