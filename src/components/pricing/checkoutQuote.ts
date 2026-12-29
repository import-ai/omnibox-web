import {
  checkoutOrderForSelection,
  type CheckoutProduct,
  type CheckoutSelection,
  featurePrice,
} from './h5Checkout';

export function productsForSelection(
  products: CheckoutProduct[],
  renewal: boolean
) {
  const plan = products.find(
    item =>
      item.type === (renewal ? 'renewal_space' : 'upgrade_space') &&
      !item.customizable &&
      item.benefits?.namespace_tier === 'premium'
  );
  const addon = products.find(item => item.customizable);
  return { plan, addon };
}

export function checkoutQuote(
  products: CheckoutProduct[],
  selection: CheckoutSelection
) {
  const order = checkoutOrderForSelection(products, selection);
  const { plan, addon } = productsForSelection(products, selection.renewal);
  const product = selection.tab === 'addon' ? addon : plan;
  if (!order || !product?.id) return null;
  const productId = product.id;
  const price = product.prices?.find(p => p.id === order.items[0].priceId);
  const auto =
    selection.tab === 'upgrade' && selection.planId === 'monthly_auto';
  const agreement = auto
    ? price?.metadata?.auto_renewal_agreement_url
    : undefined;
  if (auto && !agreement?.startsWith('https://')) return null;
  const features = [
    featurePrice(product, 'credits'),
    featurePrice(product, 'storage'),
  ];

  for (const { priceId, quantity, priceType } of order.items) {
    const feature = features.find(f => f?.id === priceId);
    const standard = priceType === 'standard';
    const unitPrice = standard ? price?.amount : feature?.unit_price;
    const currency = standard ? price?.currency : feature?.currency;
    if (
      !priceId ||
      !unitPrice ||
      !Number.isSafeInteger(unitPrice) ||
      unitPrice < 1 ||
      currency?.toUpperCase() !== 'CNY' ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1
    )
      return null;
    if (
      !standard &&
      feature &&
      (quantity < (feature.min_quantity ?? 1) ||
        quantity > (feature.max_quantity ?? Infinity) ||
        (quantity - (feature.min_quantity ?? 0)) % (feature.step || 1) !== 0)
    )
      return null;
  }
  return { order, productId, agreement, auto };
}

export type Quote = NonNullable<ReturnType<typeof checkoutQuote>>;
export interface Preview {
  currency: string;
  subtotal: number;
  basic_space_diff: number;
  order_total: number;
  discount_amount: number;
  final_amount: number;
  items: Array<{
    price_id: string;
    product_id: string;
    quantity: number;
    unit_price: number;
    total: number;
  }>;
}
export function matchesPreview(quote: Quote, preview: Preview) {
  return (
    preview?.currency === 'CNY' &&
    Number.isSafeInteger(preview.final_amount) &&
    preview.final_amount > 0 &&
    Array.isArray(preview.items) &&
    preview.items.length === quote.order.items.length &&
    quote.order.items.every(({ priceId, quantity }) =>
      preview.items.some(
        item =>
          item.price_id === priceId &&
          item.product_id === quote.productId &&
          item.quantity === quantity &&
          Number.isSafeInteger(item.total) &&
          item.total > 0
      )
    )
  );
}

export function buildCheckoutUrl(
  origin: string,
  locale: string,
  namespaceId: string,
  entry: string | undefined,
  quote: Quote,
  code: string,
  preview: Preview,
  promotionCode?: string
) {
  const url = new URL(
    '/' +
      (locale.toLowerCase().startsWith('zh') ? 'zh-cn' : 'en') +
      '/checkout',
    origin
  );
  if (url.protocol !== 'https:' || !namespaceId || !code)
    throw new Error('Invalid checkout context');
  if (!matchesPreview(quote, preview)) throw new Error('Invalid preview');
  const { order, productId, auto } = quote;
  const params = new URLSearchParams({
    code,
    items: JSON.stringify(order.items),
    namespaceId,
    productName: order.productName,
    orderType: order.orderType,
    productId,
    quotedAmount: String(preview.final_amount),
    currency: 'CNY',
  });
  if (entry && /^[a-z][a-z0-9_]{0,39}$/.test(entry)) params.set('entry', entry);
  if (promotionCode) params.set('promotionCode', promotionCode);
  if (auto) {
    params.set('autoRenewal', '1');
    params.set('tier', 'premium');
    params.set('pcQr', '1');
  }
  url.search = params.toString();
  return url.href;
}

interface Renewal {
  namespace_id: string | null;
  tier: string;
  status: string;
  contract_active?: boolean;
}
export function blocksSignup(renewals: Renewal[], namespaceId: string) {
  return renewals.some(
    r =>
      (r.namespace_id !== namespaceId || r.tier === 'premium') &&
      (['signing', 'active', 'canceling', 'past_due'].includes(r.status) ||
        (r.status === 'failed' && r.contract_active))
  );
}
