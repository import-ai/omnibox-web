import { http } from '@/lib/request';

import { matchesPreview, type Preview, type Quote } from './checkoutQuote';

const pap = 'payments/wechat/pap';
const returnParam = 'wechat_h5_order';
const options = { mute: true, timeout: 10000 };
const linkLifetime = 5 * 60_000;

// Only non-secret identifiers and the price accepted by this user survive navigation.
export interface WechatOrder {
  userId: string;
  namespaceId: string;
  orderId: string;
  renewalId: string;
  amount: number;
}

export interface WechatCheckout {
  order: WechatOrder;
  link?: { href: string; expiresAt: number };
  notice?: 'link_error' | 'check_error' | 'returned' | 'changed';
  updatedAmount?: number;
}

interface PapResponse {
  order_id: string;
  auto_renewal_id: string;
  mweb_url?: string;
}

interface OrderStatus {
  id: string;
  namespace_id: string;
  status: string;
  amount: number;
  currency: string;
  processing_status?: string;
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value);
}

function key(userId: string, namespaceId: string) {
  return 'pricing:wechat-h5:' + userId + ':' + namespaceId;
}

function pendingOrder(namespaceId: string) {
  const userId = localStorage.getItem('uid');
  if (!userId || !validId(namespaceId)) return;
  const saved = localStorage.getItem(key(userId, namespaceId));
  if (!saved) return;
  const order: WechatOrder = JSON.parse(saved);
  if (
    order?.userId === userId &&
    order.namespaceId === namespaceId &&
    validId(order.orderId) &&
    validId(order.renewalId) &&
    Number.isSafeInteger(order.amount) &&
    order.amount > 0
  )
    return order;
}

export function currentWechatOrder(order: WechatOrder) {
  const current = pendingOrder(order.namespaceId);
  return (
    current?.userId === order.userId &&
    current?.orderId === order.orderId &&
    current?.renewalId === order.renewalId
  );
}

export function forgetWechatOrder(order: WechatOrder) {
  if (currentWechatOrder(order))
    localStorage.removeItem(key(order.userId, order.namespaceId));
}

function returnUrl(namespaceId: string) {
  return new URL(
    '/' + encodeURIComponent(namespaceId) + '/chat',
    location.origin
  );
}

export function returnedWechatCheckout(): WechatCheckout | null {
  const url = new URL(location.href);
  const orderId = url.searchParams.get(returnParam);
  if (!orderId) return null;
  const namespaceId = url.pathname.split('/')[1];
  try {
    const order = pendingOrder(namespaceId);
    if (
      order?.orderId === orderId &&
      url.pathname === returnUrl(namespaceId).pathname
    ) {
      return { order, notice: 'returned' };
    }
  } catch {
    // Never start a lookup from URL parameters alone.
  }
  return null;
}

export function clearWechatReturn() {
  const url = new URL(location.href);
  if (!url.searchParams.has(returnParam)) return;
  url.searchParams.delete(returnParam);
  history.replaceState(history.state, '', url);
}

function linkFor(order: WechatOrder, data: PapResponse, started: number) {
  if (
    data?.order_id !== order.orderId ||
    data.auto_renewal_id !== order.renewalId ||
    !data.mweb_url
  )
    return;
  try {
    const url = new URL(data.mweb_url);
    if (
      url.protocol !== 'https:' ||
      url.host !== 'wx.tenpay.com' ||
      url.username ||
      url.password
    )
      return;
    const target = returnUrl(order.namespaceId);
    target.searchParams.set(returnParam, order.orderId);
    url.searchParams.set('redirect_url', target.href);
    return { href: url.href, expiresAt: started + linkLifetime };
  } catch {
    return;
  }
}

export function openWechatLink(checkout: WechatCheckout) {
  if (
    !checkout.link ||
    checkout.link.expiresAt <= Date.now() ||
    !currentWechatOrder(checkout.order)
  )
    return false;
  try {
    window.location.assign(checkout.link.href);
    return true;
  } catch {
    return false;
  }
}

interface WechatPaymentInput {
  namespaceId: string;
  quote: Quote;
  preview: Preview;
  promotionCode?: string;
  entry?: string;
}

// Closing the sheet or changing orientation must not start a second order
// while the first request is still in flight.
const creating = new Map<string, Promise<WechatCheckout>>();
export async function startWechatH5Payment(
  input: WechatPaymentInput
): Promise<WechatCheckout> {
  const userId = localStorage.getItem('uid');
  if (!userId) throw new Error('Sign in required');
  const id = key(userId, input.namespaceId);
  const previous = pendingOrder(input.namespaceId);
  if (previous) return { order: previous, notice: 'returned' };
  const pending = creating.get(id);
  if (pending) return { order: (await pending).order, notice: 'returned' };
  const request = createWechatOrder(input, userId);
  creating.set(id, request);
  try {
    return await request;
  } finally {
    creating.delete(id);
  }
}

async function createWechatOrder(
  input: WechatPaymentInput,
  userId: string
): Promise<WechatCheckout> {
  const { namespaceId, quote, preview, promotionCode, entry } = input;
  const { items, productName, orderType } = quote.order;
  if (
    !validId(namespaceId) ||
    !quote.auto ||
    !matchesPreview(quote, preview) ||
    items.length !== 1 ||
    items[0].quantity !== 1 ||
    items[0].priceType !== 'standard'
  )
    throw new Error('Invalid subscription checkout');
  const started = Date.now();
  const data: PapResponse = await http.post(
    pap + '/transactions/h5',
    {
      namespaceId,
      items,
      orderType,
      promotionCode,
      description: productName,
      returnUrl: returnUrl(namespaceId).href,
      metadata: { entry, platform: 'web' },
    },
    options
  );
  if (
    !validId(data?.order_id) ||
    !validId(data.auto_renewal_id) ||
    localStorage.getItem('uid') !== userId
  )
    throw new Error('Invalid payment response');
  const order: WechatOrder = {
    userId,
    namespaceId,
    orderId: data.order_id,
    renewalId: data.auto_renewal_id,
    amount: preview.final_amount,
  };
  localStorage.setItem(key(userId, namespaceId), JSON.stringify(order));
  const link = linkFor(order, data, started);
  if (!link) return { order, notice: 'link_error' };
  // Unlike a desktop QR, MWEB does not accept pcQrAmount. Check the actual
  // order before sending the user to a payment link for a stale quote.
  try {
    const result = await readWechatResult(order, false);
    if (result.status === 'pending') return { order, link };
    if (result.status === 'changed')
      return { order, notice: 'changed', updatedAmount: result.amount };
    return { order, notice: 'returned' };
  } catch {
    // Keep this order recoverable even when the verification request fails.
  }
  return { order, notice: 'check_error' };
}

export async function readWechatResult(
  order: WechatOrder,
  queryGateway: boolean
) {
  if (!currentWechatOrder(order)) throw new Error('Checkout changed');
  const path = 'orders/' + order.orderId;
  const data: OrderStatus = queryGateway
    ? await http
        .get(pap + '/query/' + order.orderId, options)
        .catch(async error => {
          // A successful callback can arrive despite a channel query error.
          // A local pending order, however, is not permission to relaunch.
          if (!currentWechatOrder(order)) throw error;
          const stored: OrderStatus = await http.get(path, options);
          if (stored?.status === 'pending') throw error;
          return stored;
        })
    : await http.get(path, options);
  if (
    data?.id !== order.orderId ||
    data.namespace_id !== order.namespaceId ||
    data.currency !== 'CNY' ||
    !Number.isSafeInteger(data.amount) ||
    data.amount <= 0
  )
    throw new Error('Invalid order');
  if (data.status === 'closed') return { status: 'closed' } as const;
  if (data.status === 'refunded' || data.status === 'partially_refunded')
    return { status: 'refunded' } as const;
  if (data.status === 'pending') {
    if (data.amount !== order.amount)
      return { status: 'changed', amount: data.amount } as const;
    return { status: 'pending' } as const;
  }
  if (data.status !== 'paid') throw new Error('Unknown payment state');
  if (data.processing_status === 'failed')
    return { status: 'settlement_error' } as const;
  if (data.processing_status !== 'processed')
    return { status: 'processing' } as const;

  // A namespace may already have a different agreement. Payment alone is
  // not proof that this agreement was activated.
  const renewal = await http
    .get(
      'namespaces/' + order.namespaceId + '/auto-renewal?tier=premium',
      options
    )
    .catch(() => null);
  if (renewal?.id === order.renewalId) {
    if (renewal.status === 'active') return { status: 'success' } as const;
    if (['failed', 'canceled', 'canceling'].includes(renewal.status))
      return { status: 'unsigned' } as const;
  }
  return { status: 'signing' } as const;
}

export async function continueWechatH5Payment(
  checkout: WechatCheckout
): Promise<WechatCheckout> {
  const { order, link } = checkout;
  if (!currentWechatOrder(order)) throw new Error('Checkout changed');
  const started = Date.now();
  if (link && link.expiresAt > started) return { order, link };
  const response = await http.post(
    pap + '/transactions/h5/' + order.orderId,
    {},
    options
  );
  return { order, link: linkFor(order, response, started) };
}
