/**
 * @jest-environment jsdom
 * @jest-environment-options {"url":"https://app.example.org/n/chat?unrelated=discard"}
 */
import { http } from '@/lib/request';

import type { Preview, Quote } from './checkoutQuote';
import {
  clearWechatReturn,
  continueWechatH5Payment,
  currentWechatOrder,
  forgetWechatOrder,
  readWechatResult,
  returnedWechatCheckout,
  startWechatH5Payment,
} from './wechatH5';

jest.mock('@/lib/request', () => ({
  http: { get: jest.fn(), post: jest.fn() },
}));

const post = jest.mocked(http.post);
const get = jest.mocked(http.get);
const quote: Quote = {
  productId: 'product',
  agreement: 'https://example.org/agreement',
  auto: true,
  order: {
    items: [{ priceId: 'monthly-auto', priceType: 'standard', quantity: 1 }],
    productName: 'Pro',
    orderType: 'upgrade',
  },
};
const preview: Preview = {
  currency: 'CNY',
  subtotal: 3500,
  basic_space_diff: 500,
  order_total: 4000,
  discount_amount: 100,
  final_amount: 3900,
  items: [
    {
      product_id: 'product',
      price_id: 'monthly-auto',
      quantity: 1,
      unit_price: 3500,
      total: 3500,
    },
  ],
};
const input = {
  namespaceId: 'n',
  quote,
  preview,
  promotionCode: 'coupon',
  entry: 'sidebar',
};
const data = {
  order_id: 'order-1',
  auto_renewal_id: 'agreement-1',
  mweb_url:
    'https://wx.tenpay.com/cgi-bin/mmpayweb-bin/checkmweb?prepay_id=secret&redirect_url=https://other.example.org',
};
const pending = {
  id: 'order-1',
  namespace_id: 'n',
  currency: 'CNY',
  status: 'pending',
  amount: 3900,
};
const settled = { ...pending, status: 'paid', processing_status: 'processed' };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('uid', 'user');
  history.replaceState(null, '', '/n/chat?unrelated=discard');
  post.mockReset().mockResolvedValue(data);
  get.mockReset().mockResolvedValue(pending);
});
afterEach(() => {
  jest.restoreAllMocks();
});

it('sends the preview items and discount to MWEB, validates the real total and redirects only to the original namespace', async () => {
  const result = await startWechatH5Payment(input);
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith(
    'payments/wechat/pap/transactions/h5',
    {
      namespaceId: 'n',
      items: quote.order.items,
      orderType: 'upgrade',
      description: 'Pro',
      promotionCode: 'coupon',
      metadata: { entry: 'sidebar', platform: 'web' },
      returnUrl: 'https://app.example.org/n/chat',
    },
    expect.objectContaining({ mute: true })
  );
  expect(get).toHaveBeenCalledWith('orders/order-1', expect.anything());
  const url = new URL(result.link!.href);
  expect(url.origin).toBe('https://wx.tenpay.com');
  expect(url.searchParams.get('prepay_id')).toBe('secret');
  expect(url.searchParams.getAll('redirect_url')).toEqual([
    'https://app.example.org/n/chat?wechat_h5_order=order-1',
  ]);
  expect(JSON.stringify(localStorage)).not.toMatch(/coupon|secret|tenpay/);
  history.replaceState(null, '', url.searchParams.get('redirect_url')!);
  expect(returnedWechatCheckout()).toEqual({
    order: result.order,
    notice: 'returned',
  });
  clearWechatReturn();
  expect(location.search).toBe('');
  expect(returnedWechatCheckout()).toBeNull();
});

it.each([
  'http://wx.tenpay.com/pay',
  'blob:https://wx.tenpay.com/example',
  'https://wx.tenpay.com.attacker.example/pay',
  'https://foo@wx.tenpay.com/pay',
  'https://wx.tenpay.com:8080/pay',
  'invalid',
  undefined,
])('never follows an invalid MWEB link: %s', async mweb_url => {
  post.mockResolvedValue({
    ...data,
    mweb_url,
    h5_url: 'https://wx.tenpay.com/ordinary',
  });
  const result = await startWechatH5Payment(input);
  expect(result.link).toBeUndefined();
  expect(result.notice).toBe('link_error');
  expect((await startWechatH5Payment(input)).order.orderId).toBe('order-1');
  expect(post).toHaveBeenCalledTimes(1);
});

it.each([
  { amount: 4100 },
  { currency: 'USD' },
  { id: 'different' },
  { namespace_id: 'different' },
  { status: 'closed' },
])('does not launch an unverified or non-payable order (%j)', async change => {
  get.mockResolvedValueOnce({ ...pending, ...change });
  expect((await startWechatH5Payment(input)).link).toBeUndefined();
});

it('does not submit a stale quote or a non-subscription as a contract order', async () => {
  await expect(
    startWechatH5Payment({ ...input, preview: { ...preview, items: [] } })
  ).rejects.toThrow();
  await expect(
    startWechatH5Payment({ ...input, quote: { ...quote, auto: false } })
  ).rejects.toThrow();
  expect(post).not.toHaveBeenCalled();
});

it('does not trust IDs in the URL or a different account, even after a reload', async () => {
  const { order } = await startWechatH5Payment(input);
  history.replaceState(null, '', '/other/chat?wechat_h5_order=order-1');
  expect(returnedWechatCheckout()).toBeNull();
  history.replaceState(null, '', '/n/chat?wechat_h5_order=order-2');
  expect(returnedWechatCheckout()).toBeNull();
  history.replaceState(null, '', '/n/chat?wechat_h5_order=order-1');
  localStorage.setItem('uid', 'other');
  expect(returnedWechatCheckout()).toBeNull();
  expect(currentWechatOrder(order)).toBe(false);
  await expect(readWechatResult(order, true)).rejects.toThrow();
  expect(get).toHaveBeenCalledTimes(1);
});

it('reuses the original order on reload or expiry and rejects mismatched continuation responses', async () => {
  const checkout = await startWechatH5Payment(input);
  expect((await continueWechatH5Payment(checkout)).link).toEqual(checkout.link);
  expect(post).toHaveBeenCalledTimes(1);
  jest.spyOn(Date, 'now').mockReturnValue(checkout.link!.expiresAt);
  const refreshed = await continueWechatH5Payment(checkout);
  expect(refreshed.link).toBeDefined();
  expect(post).toHaveBeenLastCalledWith(
    'payments/wechat/pap/transactions/h5/order-1',
    {},
    expect.anything()
  );
  post.mockResolvedValueOnce({ ...data, auto_renewal_id: 'other' });
  expect(
    (await continueWechatH5Payment({ order: checkout.order })).link
  ).toBeUndefined();
  forgetWechatOrder(checkout.order);
  await expect(continueWechatH5Payment(checkout)).rejects.toThrow();
});

it.each([
  ['pending', undefined, 'pending'],
  ['closed', undefined, 'closed'],
  ['paid', 'pending', 'processing'],
  ['paid', 'failed', 'settlement_error'],
  ['refunded', 'processed', 'refunded'],
  ['partially_refunded', 'processed', 'refunded'],
])(
  'distinguishes %s / %s from an active subscription',
  async (status, processing_status, expected) => {
    const checkout = await startWechatH5Payment(input);
    get.mockResolvedValueOnce({ ...pending, status, processing_status });
    expect(await readWechatResult(checkout.order, true)).toEqual({
      status: expected,
    });
    expect(get).toHaveBeenLastCalledWith(
      'payments/wechat/pap/query/order-1',
      expect.anything()
    );
  }
);

it.each([
  ['agreement-1', 'active', 'success'],
  ['agreement-1', 'signing', 'signing'],
  ['other', 'active', 'signing'],
  ['agreement-1', 'failed', 'unsigned'],
  ['agreement-1', 'canceled', 'unsigned'],
])(
  'verifies the matching agreement after fulfillment: %s %s',
  async (id, status, expected) => {
    const { order } = await startWechatH5Payment(input);
    get.mockResolvedValueOnce(settled).mockResolvedValueOnce({ id, status });
    expect(await readWechatResult(order, false)).toEqual({ status: expected });
    expect(get).toHaveBeenLastCalledWith(
      'namespaces/n/auto-renewal?tier=premium',
      expect.anything()
    );
  }
);

it('does not create another order after the sheet is closed and immediately reopened', async () => {
  const [initial, second] = await Promise.all([
    startWechatH5Payment(input),
    startWechatH5Payment(input),
  ]);
  expect(post).toHaveBeenCalledTimes(1);
  expect(initial.link).toBeDefined();
  expect(second).toEqual({ order: initial.order, notice: 'returned' });
});

it('requires explicit confirmation of a changed first charge', async () => {
  get.mockResolvedValueOnce({ ...pending, amount: 4000 });
  const checkout = await startWechatH5Payment(input);
  expect(checkout.notice).toBe('changed');
  expect(checkout.updatedAmount).toBe(4000);
  expect(checkout.link).toBeUndefined();
});

it('does not allow a gateway outage to turn an unconfirmed order into a payable one', async () => {
  const { order } = await startWechatH5Payment(input);
  get
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce(pending);
  await expect(readWechatResult(order, true)).rejects.toThrow('unavailable');
  get
    .mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce(settled)
    .mockResolvedValueOnce({ id: 'agreement-1', status: 'active' });
  expect(await readWechatResult(order, true)).toEqual({ status: 'success' });
});

it('keeps the paid state when the renewal lookup is temporarily unavailable', async () => {
  const { order } = await startWechatH5Payment(input);
  get
    .mockResolvedValueOnce(settled)
    .mockRejectedValueOnce(new Error('unavailable'));
  expect(await readWechatResult(order, true)).toEqual({ status: 'signing' });
});

it('keeps localized mobile subscription notices and placeholders in sync', () => {
  const zh = jest.requireActual('@/i18n/locales/zh.json').pricing.payment.h5;
  const en = jest.requireActual('@/i18n/locales/en.json').pricing.payment.h5;
  const names = [
    'opening',
    'unavailable',
    'owner_only',
    'existing',
    'unknown',
    'launched',
    'returned',
    'link_error',
    'check_error',
    'checking',
    'confirm',
    'pending',
    'changed',
    'resume',
    'closed',
    'refunded',
    'settlement_error',
    'processing',
    'signing',
    'unsigned',
    'alipay_error',
  ];
  for (const key of names) {
    expect(zh[key]).toBeTruthy();
    expect(en[key]).toBeTruthy();
    expect(en[key].match(/{{\w+}}/g)).toEqual(zh[key].match(/{{\w+}}/g));
  }
});
