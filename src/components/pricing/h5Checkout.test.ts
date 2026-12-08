import {
  checkoutOrderForSelection,
  type CheckoutProduct,
  isAlipayCheckoutUrl,
} from './h5Checkout';

const products: CheckoutProduct[] = [
  {
    product_name: 'Pro',
    type: 'upgrade_space',
    benefits: { namespace_tier: 'premium' },
    prices: [
      { id: 'year', billing_period: 'yearly', active: true },
      { id: 'auto', billing_period: 'monthly_auto', active: true },
    ],
  },
  {
    product_name: 'Pro renewal',
    type: 'renewal_space',
    benefits: { namespace_tier: 'premium' },
    prices: [{ id: 'renew-year', billing_period: 'yearly', active: true }],
  },
  {
    product_name: 'Add-on',
    type: 'upgrade_space',
    customizable: true,
    features: [
      { data: [{ pricing_key: 'credits', pricing: { id: 'credit-price' } }] },
      { data: [{ pricing_key: 'storage', pricing: { id: 'storage-price' } }] },
    ],
  },
];

const quantities = { credits: 0, storage: 0 };

describe('checkoutOrderForSelection', () => {
  it('uses the premium upgrade price for a new subscription', () => {
    expect(
      checkoutOrderForSelection(products, {
        tab: 'upgrade',
        planId: 'yearly',
        renewal: false,
        quantities,
      })
    ).toEqual({
      productName: 'Pro',
      orderType: 'upgrade',
      items: [{ priceId: 'year', quantity: 1, priceType: 'standard' }],
    });
  });

  it('uses the renewal price for an active premium namespace', () => {
    expect(
      checkoutOrderForSelection(products, {
        tab: 'upgrade',
        planId: 'yearly',
        renewal: true,
        quantities,
      })?.items[0].priceId
    ).toBe('renew-year');
  });

  it('sends only the selected add-on quantities', () => {
    expect(
      checkoutOrderForSelection(products, {
        tab: 'addon',
        planId: 'yearly',
        renewal: false,
        quantities: { credits: 2, storage: 0 },
      })
    ).toEqual({
      productName: 'Add-on',
      orderType: 'upgrade',
      items: [{ priceId: 'credit-price', quantity: 2, priceType: 'feature' }],
    });
  });
});

describe('isAlipayCheckoutUrl', () => {
  it('accepts the Alipay browser checkout host', () => {
    expect(
      isAlipayCheckoutUrl('https://mclient.alipay.com/cashier?order=1')
    ).toBe(true);
  });

  it('rejects other hosts', () => {
    expect(isAlipayCheckoutUrl('https://example.com/alipay')).toBe(false);
    expect(isAlipayCheckoutUrl('http://mclient.alipay.com/cashier')).toBe(
      false
    );
  });
});
