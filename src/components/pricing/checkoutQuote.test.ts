import { blocksSignup, buildCheckoutUrl, checkoutQuote } from './checkoutQuote';
import type { CheckoutProduct, CheckoutSelection } from './h5Checkout';

const products: CheckoutProduct[] = [
  {
    id: 'pro',
    type: 'upgrade_space',
    product_name: '高级版',
    benefits: { namespace_tier: 'premium' },
    prices: [
      {
        id: 'year',
        billing_period: 'yearly',
        amount: 36900,
        active: true,
        currency: 'CNY',
      },
      {
        id: 'auto',
        billing_period: 'monthly_auto',
        amount: 3500,
        active: true,
        currency: 'CNY',
        metadata: {
          auto_renewal_agreement_url: 'https://www.omnibox.pro/agreement',
        },
      },
    ],
  },
  {
    id: 'extra',
    type: 'upgrade_space',
    product_name: '加油包',
    customizable: true,
    features: [
      {
        data: [
          {
            pricing_key: 'credits',
            pricing: { id: 'c', unit_price: 100, currency: 'CNY' },
          },
          {
            pricing_key: 'storage',
            pricing: { id: 's', unit_price: 200, currency: 'CNY' },
          },
        ],
      },
    ],
  },
];
const selection: CheckoutSelection = {
  tab: 'upgrade',
  planId: 'yearly',
  quantities: { credits: 0, storage: 0 },
  renewal: false,
};
const preview = {
  currency: 'CNY',
  subtotal: 36900,
  basic_space_diff: 4677,
  order_total: 41577,
  discount_amount: 11577,
  final_amount: 30000,
  items: [
    {
      product_id: 'pro',
      price_id: 'year',
      quantity: 1,
      unit_price: 36900,
      total: 36900,
    },
  ],
};
const origin = 'https://www.omnibox.pro';

it('encodes one neutral checkout link with the validated quote in cents', () => {
  const quote = checkoutQuote(products, selection)!;
  const url = new URL(
    buildCheckoutUrl(
      origin,
      'zh-CN',
      'space',
      'sidebar',
      quote,
      'opaque+code',
      preview,
      'X&Y'
    )
  );
  expect(url.pathname).toBe('/zh-cn/checkout');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    code: 'opaque+code',
    namespaceId: 'space',
    orderType: 'upgrade',
    productName: '高级版',
    productId: 'pro',
    quotedAmount: '30000',
    currency: 'CNY',
    entry: 'sidebar',
    promotionCode: 'X&Y',
    items: JSON.stringify([
      { priceId: 'year', quantity: 1, priceType: 'standard' },
    ]),
  });
  expect(() =>
    buildCheckoutUrl(
      'http://localhost',
      'zh',
      'space',
      undefined,
      quote,
      'a',
      preview
    )
  ).toThrow();
});
it('encodes desktop signing only for continuous monthly plans', () => {
  const quote = checkoutQuote(products, {
    ...selection,
    planId: 'monthly_auto',
  })!;
  const url = new URL(
    buildCheckoutUrl(origin, 'en', 'ns', undefined, quote, 'a', {
      ...preview,
      final_amount: 4000,
      items: [{ ...preview.items[0], price_id: 'auto' }],
    })
  );
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    autoRenewal: '1',
    pcQr: '1',
    tier: 'premium',
    quotedAmount: '4000',
  });
  expect(url.searchParams.has('method')).toBe(false);
});
it('quotes all selected add-ons or none', () => {
  const addon: CheckoutSelection = {
    ...selection,
    tab: 'addon',
    quantities: { credits: 2, storage: 3 },
  };
  expect(checkoutQuote(products, addon)).not.toHaveProperty('total');
  expect(checkoutQuote(products, addon)?.order.items).toHaveLength(2);
  expect(
    checkoutQuote(
      [
        {
          ...products[1],
          features: [{ data: products[1].features?.[0].data?.slice(0, 1) }],
        },
      ],
      addon
    )
  ).toBeNull();
  expect(checkoutQuote(products, { ...selection, tab: 'addon' })).toBeNull();
});
it('blocks duplicate active signing and failed contracts still in force', () => {
  expect(
    blocksSignup(
      [{ namespace_id: 'ns', tier: 'premium', status: 'active' }],
      'ns'
    )
  ).toBe(true);
  expect(
    blocksSignup(
      [
        {
          namespace_id: 'ns',
          tier: 'premium',
          status: 'failed',
          contract_active: true,
        },
      ],
      'ns'
    )
  ).toBe(true);
  expect(blocksSignup([], 'ns')).toBe(false);
});
