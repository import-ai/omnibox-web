/** @jest-environment jsdom */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { usePricing } from './pricingContext';
import { PricingDialogBody } from './PricingDialog';
import { PricingProvider } from './PricingProvider';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { amount?: string }) =>
      values?.amount && key !== 'pricing.payment.auto_amount_label'
        ? `${values.amount} · pay`
        : key,
    i18n: { language: 'zh-CN' },
  }),
}));

jest.mock('@/components/omnibox/Dialog', () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? children : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h1>{children}</h1>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
}));

jest.mock('@/components/omnibox/BillingRulesDialog', () => ({
  BillingRulesDialog: () => <button type="button">billing-rules</button>,
}));

jest.mock('@/hooks/publicSiteContext', () => ({
  usePublicSiteOrigin: () => 'https://www.omnibox.pro',
}));
jest.mock('@/lib/request', () => ({
  http: {
    get: jest.fn(async (path: string) =>
      path.includes('auto-renewal/preview')
        ? { tier: 'premium', currency: 'CNY', renew_amount: 3500 }
        : path.startsWith('products?')
          ? [
              {
                id: 'p',
                type: 'upgrade_space',
                product_name: 'Pro',
                benefits: { namespace_tier: 'premium' },
                prices: [
                  {
                    id: 'year',
                    billing_period: 'yearly',
                    active: true,
                    amount: 36900,
                    currency: 'CNY',
                  },
                  {
                    id: 'month',
                    billing_period: 'monthly_auto',
                    active: true,
                    amount: 3500,
                    currency: 'CNY',
                    metadata: {
                      auto_renewal_agreement_url:
                        'https://www.omnibox.pro/s/y8pkn5o6Oj',
                    },
                  },
                ],
              },
              {
                id: 'add',
                type: 'upgrade_space',
                product_name: 'Add',
                customizable: true,
                features: [
                  {
                    data: [
                      {
                        pricing_key: 'credits',
                        pricing: { id: 'c', unit_price: 100, currency: 'CNY' },
                      },
                    ],
                  },
                ],
              },
            ]
          : []
    ),
    post: jest.fn(async () => {
      throw new Error('invalid');
    }),
  },
}));

jest.mock('@/hooks/useNamespaceInfo', () => ({
  useNamespaceInfo: () => ({
    namespace: {
      id: 'namespace-a',
      name: 'Namespace-ckO2Ff',
      tier: 'basic',
      expired: false,
    },
    loading: false,
    resolvedId: 'namespace-a',
  }),
}));

jest.mock('@/hooks/useQuota', () => ({
  __esModule: true,
  default: () => ({
    data: {
      agent_credits: {
        self: 0,
        other_users: 0,
        total: 1_280_000_000,
        subscription_total: 0,
        onetime_total: 0,
      },
    },
    loading: false,
  }),
}));

jest.mock('@/hooks/useApp', () => ({
  __esModule: true,
  default: () => ({ fire: jest.fn() }),
}));

jest.mock('@/lib/sendTrackEvent', () => ({
  track: jest.fn().mockResolvedValue(undefined),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Harness() {
  const { showPricing } = usePricing();
  return (
    <>
      <button
        type="button"
        onClick={() =>
          showPricing({ namespaceId: 'namespace-a', entry: 'test' })
        }
      >
        open
      </button>
      <PricingDialogBody
        request={{
          id: 1,
          namespaceId: 'namespace-a',
          tab: 'upgrade',
          entry: 'test',
        }}
        onClose={() => undefined}
      />
    </>
  );
}

describe('PricingDialog', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderDialog() {
    await act(async () =>
      root.render(
        <PricingProvider>
          <Harness />
        </PricingProvider>
      )
    );
  }

  it('opens on the yearly premium plan with the live space balance', async () => {
    await renderDialog();

    expect(container.textContent).toContain('Namespace-ckO2Ff');
    expect(container.textContent).toContain('1,280');
    expect(container.textContent).toContain('pricing.plans.yearly_price');
    const yearly = container.querySelector<HTMLButtonElement>(
      '[data-plan-card][aria-pressed="true"]'
    );
    expect(yearly?.textContent).toContain('pricing.plans.yearly_price');
    expect(container.querySelector('[data-pricing-qr-slot]')).toBeTruthy();
    expect(container.textContent).toContain('¥ 369');
  });

  it('clears the invalid promo message as soon as the code changes', async () => {
    await renderDialog();
    const input = container.querySelector('input');
    expect(input).toBeTruthy();
    expect(container.textContent).not.toContain('pricing.promo.redeem');

    const enterCode = (value: string) =>
      act(async () => {
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value'
        )?.set;
        setter?.call(input, value);
        input?.dispatchEvent(new Event('input', { bubbles: true }));
        input?.dispatchEvent(new Event('change', { bubbles: true }));
      });

    await enterCode('SAVE');
    const redeem = [...container.querySelectorAll('button')].find(button =>
      button.textContent?.includes('pricing.promo.redeem')
    );
    expect(redeem).toBeTruthy();
    await act(async () => redeem?.click());
    expect(container.textContent).toContain('pricing.promo.invalid');
    await enterCode('SAVE2');
    expect(container.textContent).not.toContain('pricing.promo.invalid');
    expect(container.textContent).toContain('pricing.promo.redeem');
  });

  it('shows the desktop renewal agreement only for continuous monthly billing', async () => {
    await renderDialog();
    const agreement = () =>
      container.querySelector('a[href="https://www.omnibox.pro/s/y8pkn5o6Oj"]');
    const card = (key: string) =>
      [
        ...container.querySelectorAll<HTMLButtonElement>('[data-plan-card]'),
      ].find(button => button.textContent?.includes(key));

    const scroller = card('pricing.plans.auto_price')?.parentElement;
    expect(scroller).not.toBeNull();
    if (scroller) scroller.scrollTo = jest.fn();

    expect(agreement()).toBeNull();
    await act(async () => card('pricing.plans.auto_price')?.click());
    expect(container.textContent).toContain('pricing.payment.wechat_sign');
    expect(container.textContent).not.toContain('pricing.payment.alipay');
    expect(container.textContent).toContain('pricing.payment.amount_label');
    expect(agreement()?.textContent).toBe('pricing.payment.auto_agreement');
    await act(async () => card('pricing.plans.yearly_price')?.click());
    expect(agreement()).toBeNull();
    expect(container.textContent).not.toContain('pricing.payment.wechat_sign');
  });

  it('dismisses the mobile checkout when switching to desktop', async () => {
    const previous = window.matchMedia;
    const media = Object.assign(new EventTarget(), { matches: false });
    window.matchMedia = jest.fn(() => media as MediaQueryList);
    try {
      await renderDialog();
      await act(async () =>
        container
          .querySelector('footer button')
          ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      );
      const sheet = () => container.querySelector('[role="radiogroup"]');
      expect(sheet()).not.toBeNull();
      await act(async () => {
        media.matches = true;
        media.dispatchEvent(new Event('change'));
      });
      expect(sheet()).toBeNull();
      await act(async () => {
        media.matches = false;
        media.dispatchEvent(new Event('change'));
      });
      expect(sheet()).toBeNull();
    } finally {
      window.matchMedia = previous;
    }
  });

  it('selects one kibble pack when its card is clicked', async () => {
    await renderDialog();
    const addon = [...container.querySelectorAll('[role="tab"]')].find(tab =>
      tab.textContent?.includes('pricing.tabs.addon')
    );
    await act(async () =>
      addon?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    );

    const footer = container.querySelector('footer');
    const checkout = footer?.querySelector('button');
    expect(checkout?.disabled).toBe(true);
    expect(checkout?.textContent).toBe('pricing.payment.choose_addon');
    expect(footer?.querySelector('a')?.textContent).toBe(
      'pricing.payment.agreement'
    );
    await act(async () => checkout?.click());
    expect(container.querySelector('[data-pricing-pay-method]')).toBeNull();

    const card = [...container.querySelectorAll('[role="button"]')].find(item =>
      item.textContent?.includes('pricing.addon.credits_title')
    );
    await act(async () =>
      card?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    );

    expect(container.textContent).toContain('pricing.addon.summary_title');
    expect(container.textContent).toContain('¥ 1');
    expect(container.textContent).toContain('¥1');
    expect(checkout?.disabled).toBe(false);
    expect(footer?.querySelector('a')).not.toBeNull();

    const decrease = card?.querySelector<HTMLButtonElement>(
      '[aria-label="pricing.addon.decrease"]'
    );
    expect(decrease).not.toBeNull();
    await act(async () => decrease?.click());
    expect(checkout?.disabled).toBe(true);
    expect(footer?.querySelector('a')?.textContent).toBe(
      'pricing.payment.agreement'
    );
  });
});
