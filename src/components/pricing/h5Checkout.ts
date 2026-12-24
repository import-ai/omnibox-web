import type { AddonSku, UpgradePlanId } from './catalog';

export interface CheckoutPrice {
  id: string;
  billing_period: string;
  active: boolean;
  amount?: number;
  currency?: string;
  metadata?: { auto_renewal_agreement_url?: string } | null;
}

export interface CheckoutProduct {
  id?: string;
  product_name: string;
  type: string;
  customizable?: boolean;
  benefits?: { namespace_tier?: 'basic' | 'premium' };
  prices?: CheckoutPrice[];
  features?: {
    data?: {
      pricing_key?: string;
      pricing?: {
        id: string;
        unit_price?: number;
        currency?: string;
        min_quantity?: number;
        max_quantity?: number | null;
        step?: number;
      };
    }[];
  }[];
}

export interface CheckoutItem {
  priceId: string;
  quantity: number;
  priceType: 'standard' | 'feature';
}

export interface CheckoutOrder {
  productName: string;
  orderType: 'upgrade' | 'renewal';
  items: CheckoutItem[];
}

export interface CheckoutSelection {
  tab: 'upgrade' | 'addon';
  planId: UpgradePlanId;
  renewal: boolean;
  quantities: Record<AddonSku, number>;
}

export function productLocale(locale: string) {
  const lower = locale.toLowerCase();
  if (lower.startsWith('zh')) return 'zh-CN';
  if (lower.startsWith('en')) return 'en-US';
  return locale;
}

export function featurePrice(product: CheckoutProduct, key: AddonSku) {
  for (const feature of product.features ?? []) {
    for (const item of feature.data ?? []) {
      if (item.pricing_key === key && item.pricing?.id) return item.pricing;
    }
  }
  return undefined;
}

/** Match the product-page checkout items for the dialog selection. */
export function checkoutOrderForSelection(
  products: CheckoutProduct[],
  selection: CheckoutSelection
): CheckoutOrder | null {
  if (selection.tab === 'addon') {
    const product = products.find(item => item.customizable);
    if (!product) return null;
    const items = (['credits', 'storage'] as const).flatMap(sku => {
      const quantity = selection.quantities[sku];
      const priceId = featurePrice(product, sku)?.id;
      if (quantity <= 0 || !priceId) return [];
      return [{ priceId, quantity, priceType: 'feature' as const }];
    });
    if (
      !items.length ||
      items.length !==
        Object.values(selection.quantities).filter(q => q > 0).length
    )
      return null;
    return {
      productName: product.product_name,
      orderType: 'upgrade',
      items,
    };
  }

  const product = products.find(
    item =>
      item.type === (selection.renewal ? 'renewal_space' : 'upgrade_space') &&
      !item.customizable &&
      item.benefits?.namespace_tier === 'premium'
  );
  const price = product?.prices?.find(
    item => item.active && item.billing_period === selection.planId
  );
  if (!product || !price) return null;
  return {
    productName: product.product_name,
    orderType: selection.renewal ? 'renewal' : 'upgrade',
    items: [{ priceId: price.id, quantity: 1, priceType: 'standard' }],
  };
}

/** Alipay hosts the open-app / download-app page. Only follow that host. */
export function isAlipayCheckoutUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'alipay.com' || url.hostname.endsWith('.alipay.com'))
    );
  } catch {
    return false;
  }
}

export async function startAlipayBrowserPayment(input: {
  locale: string;
  namespaceId: string;
  entry?: string;
  selection: CheckoutSelection;
  returnUrl?: string;
  promotionCode?: string;
}) {
  const [{ http }, { default: i18next }, { toast }] = await Promise.all([
    import('@/lib/request'),
    import('i18next'),
    import('sonner'),
  ]);
  const products = (await http.get<CheckoutProduct[]>(
    `products?locale=${productLocale(input.locale)}`
  )) as CheckoutProduct[];
  const order = checkoutOrderForSelection(
    Array.isArray(products) ? products : [],
    input.selection
  );
  if (!order) {
    toast.error(i18next.t('pricing.payment.link_failed'));
    return;
  }
  const response = (await http.post('payments/alipay/transactions/h5', {
    items: order.items,
    promotionCode: input.promotionCode,
    namespaceId: input.namespaceId,
    description: order.productName,
    returnUrl: input.returnUrl || window.location.href,
    orderType: order.orderType,
    metadata: {
      entry: input.entry,
      platform: 'web',
    },
  })) as { url?: string };
  if (!response.url || !isAlipayCheckoutUrl(response.url)) {
    toast.error(i18next.t('pricing.payment.link_failed'));
    return;
  }
  window.location.assign(response.url);
}
