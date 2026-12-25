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
      { code: 'X&Y', amount: 30000 }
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
    buildCheckoutUrl('http://localhost', 'zh', 'space', undefined, quote, 'a')
  ).toThrow();
});
it('encodes desktop signing only for continuous monthly plans', () => {
  const quote = checkoutQuote(products, {
    ...selection,
    planId: 'monthly_auto',
  })!;
  const url = new URL(
    buildCheckoutUrl(origin, 'en', 'ns', undefined, quote, 'a')
  );
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    autoRenewal: '1',
    pcQr: '1',
    tier: 'premium',
    quotedAmount: '3500',
  });
  expect(url.searchParams.has('method')).toBe(false);
});
it('quotes all selected add-ons or none', () => {
  const addon: CheckoutSelection = {
    ...selection,
    tab: 'addon',
    quantities: { credits: 2, storage: 3 },
  };
  expect(checkoutQuote(products, addon)?.total).toBe(800);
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
