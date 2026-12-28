/** @jest-environment jsdom */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TextEncoder } from 'util';

import { invalidateNamespaceInfo } from '@/hooks/useNamespaceInfo';
import { http } from '@/lib/request';
import { track } from '@/lib/sendTrackEvent';

import { PaymentPanel } from './PaymentPanel';
import { usePricing } from './pricingContext';
import { PricingDialogBody } from './PricingDialog';
import { PricingProvider } from './PricingProvider';

Object.assign(globalThis, { TextEncoder });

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
      path.startsWith('products?')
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
    post: jest.fn(
      async (
        path: string,
        body: { items: { priceId: string }[]; promotionCode?: string }
      ) => {
        if (path !== 'orders/preview') throw new Error('Unexpected endpoint');
        if (body.promotionCode)
          throw Object.assign(new Error(), {
            response: { status: 400, data: { code: 'PROMOTION_EXPIRED' } },
          });
        const id = body.items[0].priceId;
        const amount = id === 'year' ? 41577 : id === 'month' ? 4000 : 150;
        return {
          currency: 'CNY',
          final_amount: amount,
          items: [
            {
              price_id: id,
              product_id: id === 'c' ? 'add' : 'p',
              quantity: 1,
              total: id === 'year' ? 36900 : amount,
            },
          ],
        };
      }
    ),
  },
}));

jest.mock('@/hooks/useNamespaceInfo', () => ({
  invalidateNamespaceInfo: jest.fn(),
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
    refresh: jest.fn(),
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

  it('keeps one regular session from the initial quote through rotation and late settlement', async () => {
    const previous = window.matchMedia;
    const media = Object.assign(new EventTarget(), { matches: true });
    window.matchMedia = jest.fn(() => media as MediaQueryList);
    jest.useFakeTimers();
    function Open() {
      const { showPricing } = usePricing();
      return (
        <button onClick={() => showPricing({ namespaceId: 'namespace-a' })}>
          open
        </button>
      );
    }
    const button = (key: string) =>
      Array.from(container.querySelectorAll('button')).find(b =>
        b.textContent?.includes(key)
      );
    const tick = async (ms: number) =>
      act(() => jest.advanceTimersByTimeAsync(ms));
    try {
      await act(async () =>
        root.render(
          <PricingProvider>
            <Open />
          </PricingProvider>
        )
      );
      await act(async () => button('open')?.click());
      expect(container.textContent).toContain('¥ 415.77');
      const expires_at = new Date(Date.now() + 1800000).toISOString();
      const post = jest.mocked(http.post);
      const get = jest.mocked(http.get);
      post.mockResolvedValueOnce({
        session_id: 'one',
        code: 'initial',
        expires_at,
      });
      get.mockResolvedValueOnce({ status: 'waiting' });
      await tick(150);
      const qr = () => container.querySelector('[data-pricing-qr-slot] svg');
      expect(qr()).not.toBeNull();
      const initialPath = qr()?.querySelector('path')?.getAttribute('d');
      get.mockResolvedValueOnce({ status: 'paying' });
      await tick(1500);
      expect(qr()).toBeNull();
      expect(container.textContent).toContain('pricing.payment.scanned');
      expect(
        container.querySelector('[role=tablist]')?.hasAttribute('inert')
      ).toBe(true);
      post.mockResolvedValueOnce({ code: 'new', expires_at });
      await act(async () => button('pricing.payment.refresh')?.click());
      expect(post).toHaveBeenLastCalledWith(
        'payments/sessions/one/code',
        undefined,
        expect.anything()
      );
      expect(qr()).not.toBeNull();
      expect(qr()?.querySelector('path')?.getAttribute('d')).not.toEqual(
        initialPath
      );
      expect(
        container.querySelector('[role=tablist]')?.hasAttribute('inert')
      ).toBe(false);
      get.mockResolvedValueOnce({
        paid: true,
        status: 'success',
        order_id: 'older',
      });
      await tick(1500);
      expect(container.textContent).toContain('pricing.success.title');
      expect(container.querySelector('[role=tablist]')).toBeNull();
      expect(invalidateNamespaceInfo).toHaveBeenCalledWith('namespace-a');
      await act(async () => button('pricing.success.view')?.click());
      expect(track).toHaveBeenCalledWith('pricing_success_close', {
        namespace_id: 'namespace-a',
        reason: 'usage',
      });
    } finally {
      window.matchMedia = previous;
      jest.useRealTimers();
    }
  });

  it('shows the placeholder behind unavailable monthly signup and keeps retry active', async () => {
    const onRetry = jest.fn();
    const panel = (issue?: string) => (
      <PaymentPanel
        autoRenewal
        amount={40}
        phase="idle"
        issue={issue}
        url="https://example.org/checkout"
        onRetry={onRetry}
      />
    );
    await act(async () => root.render(panel('pricing.payment.qr_unavailable')));
    const slot = () =>
      container.querySelector<HTMLElement>('[data-pricing-qr-slot]')!;
    expect(slot().style.backgroundImage).toContain('url(');
    expect(slot().textContent).toContain('pricing.payment.qr_unavailable');
    expect(slot().querySelector('svg')).toBeNull();
    await act(async () => slot().querySelector('button')?.click());
    expect(onRetry).toHaveBeenCalledTimes(1);

    await act(async () => root.render(panel()));
    expect(slot().style.backgroundImage).toBe('');
    expect(slot().querySelector('svg')).not.toBeNull();
    expect(slot().querySelector('button')).toBeNull();
  });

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
    expect(container.textContent).toContain('¥ 415.77');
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
    expect(container.textContent).toContain('¥ 415.77');
    expect(http.post).toHaveBeenLastCalledWith(
      'orders/preview',
      {
        namespaceId: 'namespace-a',
        items: [{ priceId: 'year', priceType: 'standard', quantity: 1 }],
        promotionCode: 'SAVE',
      },
      expect.anything()
    );
    await enterCode('SAVE2');
    expect(container.textContent).not.toContain('pricing.promo.invalid');
    expect(container.textContent).toContain('pricing.promo.redeem');
    jest.mocked(http.post).mockResolvedValueOnce({
      currency: 'CNY',
      final_amount: 31477,
      items: [{ price_id: 'year', product_id: 'p', quantity: 1, total: 36900 }],
    });
    await act(async () => redeem?.click());
    expect(container.textContent).toContain('¥ 314.77');
    await enterCode('other');
    expect(container.textContent).toContain('¥ 415.77');
    expect(container.textContent).not.toContain('¥ 314.77');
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
    expect(container.textContent).toContain('¥ 40');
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
    expect(checkout?.disabled).toBe(true);
    expect(checkout?.textContent).not.toContain('¥ 0');
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 200));
    });
    expect(container.textContent).toContain('¥ 1.5');
    expect(container.textContent).toContain('¥1.5');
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
