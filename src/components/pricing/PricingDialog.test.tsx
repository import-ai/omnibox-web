/**
 * @jest-environment jsdom
 * @jest-environment-options {"url":"https://app.example.org/"}
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { toast } from 'sonner';
import { TextEncoder } from 'util';

import { invalidateNamespaceInfo } from '@/hooks/useNamespaceInfo';
import { http } from '@/lib/request';
import { track } from '@/lib/sendTrackEvent';

import { PaymentPanel } from './PaymentPanel';
import { usePricing } from './pricingContext';
import { PricingDialogBody } from './PricingDialog';
import { PricingProvider } from './PricingProvider';
import * as wechatH5 from './wechatH5';

Object.assign(globalThis, { TextEncoder });

jest.mock('sonner', () => ({
  toast: { info: jest.fn(), error: jest.fn() },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { amount?: string }) =>
      values?.amount &&
      !key.startsWith('pricing.payment.h5.') &&
      key !== 'pricing.payment.auto_amount_label'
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
    get: jest.fn(async (path: string) => {
      if (path === 'namespaces/namespace-a/me')
        return { namespace_id: 'namespace-a', user_id: 'buyer', role: 'owner' };
      return path.startsWith('products?')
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
        : [];
    }),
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
    localStorage.setItem('uid', 'buyer');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.removeItem('uid');
  });

  describe('purchase access', () => {
    const owner = {
      namespace_id: 'namespace-a',
      user_id: 'buyer',
      role: 'owner',
    };
    const get = jest.mocked(http.get);
    function Entries() {
      const { showPricing } = usePricing();
      return (
        <>
          <button
            onClick={() =>
              showPricing({ namespaceId: 'namespace-a', tab: 'upgrade' })
            }
          >
            upgrade
          </button>
          <button
            onClick={() =>
              showPricing({ namespaceId: 'namespace-b', tab: 'addon' })
            }
          >
            addon
          </button>
        </>
      );
    }
    beforeEach(async () => {
      jest.clearAllMocks();
      await act(async () =>
        root.render(
          <PricingProvider>
            <Entries />
          </PricingProvider>
        )
      );
    });

    function expectBlocked() {
      expect(container.textContent).toBe('upgradeaddon');
      expect(get.mock.calls.every(([path]) => path.endsWith('/me'))).toBe(true);
      expect(http.post).not.toHaveBeenCalled();
      expect(track).not.toHaveBeenCalled();
    }

    it.each(['member', 'admin'])(
      'only shows one notice for repeated %s clicks',
      async role => {
        get.mockResolvedValueOnce({ ...owner, role });
        const button = container.querySelector('button')!;
        await act(async () => {
          button.click();
          button.click();
        });
        expect(get).toHaveBeenCalledTimes(1);
        expect(toast.info).toHaveBeenCalledTimes(1);
        expect(toast.info).toHaveBeenCalledWith('pricing.contact_owner', {
          id: 'pricing-access',
          position: 'bottom-right',
          duration: 3000,
        });
        expectBlocked();
      }
    );

    it('does not open on a late owner response after selecting another namespace', async () => {
      let resolve!: (value: typeof owner) => void;
      get.mockImplementationOnce(
        () =>
          new Promise(done => {
            resolve = done;
          })
      );
      const [upgrade, addon] = container.querySelectorAll('button');
      await act(async () => upgrade.click());
      expectBlocked();
      get.mockResolvedValueOnce({
        ...owner,
        namespace_id: 'namespace-b',
        role: 'member',
      });
      await act(async () => addon.click());
      await act(async () => resolve(owner));
      expect(toast.info).toHaveBeenCalledTimes(1);
      expectBlocked();
    });

    it('ignores an owner response after switching accounts', async () => {
      get.mockResolvedValueOnce(owner);
      await act(async () => {
        container.querySelector('button')!.click();
        localStorage.setItem('uid', 'another-user');
      });
      expect(toast.info).not.toHaveBeenCalled();
      expectBlocked();
    });

    it('fails closed on unknown permissions and checks again on retry', async () => {
      const button = container.querySelector('button')!;
      get.mockRejectedValueOnce(new Error('offline'));
      await act(async () => button.click());
      expect(toast.error).toHaveBeenCalledWith(
        'pricing.permission_failed',
        expect.objectContaining({ position: 'bottom-right' })
      );
      get.mockResolvedValueOnce({ ...owner, namespace_id: 'wrong' });
      await act(async () => button.click());
      expect(toast.error).toHaveBeenCalledTimes(2);
      expectBlocked();
      await act(async () => button.click());
      expect(container.textContent).toContain('¥ 415.77');
    });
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

  describe('mobile browser subscription checkout', () => {
    const pap = 'payments/wechat/pap';
    const transaction = {
      order_id: 'one',
      auto_renewal_id: 'contract',
      mweb_url: 'https://wx.tenpay.com/checkout?prepay_id=one',
    };
    const order = {
      id: 'one',
      namespace_id: 'namespace-a',
      currency: 'CNY',
      amount: 4000,
      status: 'pending',
    };
    const paid = { ...order, status: 'paid', processing_status: 'processed' };
    const get = jest.mocked(http.get);
    const post = jest.mocked(http.post);
    const pay = () =>
      container.querySelector<HTMLButtonElement>(
        '[data-pricing-pay-method="wechat"]'
      )!;
    const byText = (value: string) =>
      Array.from(container.querySelectorAll('button')).find(
        btn => btn.textContent === value
      )!;
    const confirm = () => byText('pricing.payment.h5.confirm');
    const resume = () => byText('pricing.payment.h5.resume');
    function OpenSubscription() {
      const { showPricing } = usePricing();
      return (
        <button
          onClick={() =>
            showPricing({
              namespaceId: 'namespace-a',
              initialPlan: 'monthly_auto',
            })
          }
        >
          open
        </button>
      );
    }
    async function open() {
      await act(async () =>
        root.render(
          <PricingProvider>
            <OpenSubscription />
          </PricingProvider>
        )
      );
      await act(async () => byText('open').click());
      await act(async () =>
        container.querySelector<HTMLButtonElement>('footer button')!.click()
      );
    }
    async function launch() {
      await open();
      post.mockResolvedValueOnce(transaction);
      get.mockResolvedValueOnce(order);
      await act(async () => pay().click());
    }
    beforeEach(() => {
      jest.clearAllMocks();
      localStorage.setItem('uid', 'buyer');
      localStorage.setItem('token', 'local-test-only');
      jest.spyOn(wechatH5, 'openWechatLink').mockReturnValue(true);
    });
    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
      localStorage.clear();
      window.history.replaceState(null, '', '/');
    });

    it.each(['iPhone Safari', 'Android Chrome'])(
      'launches the signed-up H5 order only once on %s',
      async ua => {
        jest.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
        await open();
        expect(pay().disabled).toBe(false);
        expect(
          container.querySelectorAll<HTMLButtonElement>('[role="radio"]')[1]
            .disabled
        ).toBe(true);
        let resolve!: (value: typeof transaction) => void;
        post.mockImplementationOnce(
          () =>
            new Promise(done => {
              resolve = done;
            })
        );
        get.mockResolvedValueOnce(order);
        const submit = pay();
        await act(async () => {
          submit.click();
          submit.click();
        });
        expect(submit.disabled).toBe(true);
        expect(submit.textContent).toContain('pricing.payment.h5.opening');
        expect(
          post.mock.calls.filter(([url]) => url === pap + '/transactions/h5')
        ).toHaveLength(1);
        await act(async () => resolve(transaction));
        expect(wechatH5.openWechatLink).toHaveBeenCalledTimes(1);
        expect(wechatH5.openWechatLink).toHaveBeenCalledWith(
          expect.objectContaining({
            order: expect.objectContaining({
              orderId: 'one',
              renewalId: 'contract',
              amount: 4000,
            }),
            link: expect.objectContaining({
              href: expect.stringContaining('https://wx.tenpay.com/'),
            }),
          })
        );
        expect(confirm()).toBeTruthy();
        expect(
          get.mock.calls.filter(([url]) => url.includes('/query/'))
        ).toHaveLength(0);
      }
    );

    it('does not launch MWEB inside the WeChat browser', async () => {
      jest
        .spyOn(navigator, 'userAgent', 'get')
        .mockReturnValue('MicroMessenger/8.0');
      await open();
      expect(pay()).toBeNull();
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        'pricing.payment.h5.unavailable'
      );
      expect(wechatH5.openWechatLink).not.toHaveBeenCalled();
    });

    it('displays a failed launch instead of silently discarding a rejected request', async () => {
      await open();
      post.mockRejectedValueOnce(new Error('Timed out'));
      const submit = pay();
      await act(async () => submit.click());
      expect(submit.disabled).toBe(true);
      await act(async () => {
        container.querySelector<HTMLButtonElement>('[role="radio"]')!.click();
        submit.click();
      });
      expect(submit.disabled).toBe(true);
      expect(
        post.mock.calls.filter(([url]) => url === pap + '/transactions/h5')
      ).toHaveLength(1);
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        'pricing.payment.h5.unknown'
      );
      expect(wechatH5.openWechatLink).not.toHaveBeenCalled();
    });

    it('restores an order without querying the gateway on redirect, and resumes only the original order', async () => {
      await launch();
      await act(async () => root.render(null));
      window.history.replaceState(
        null,
        '',
        '/namespace-a/chat?wechat_h5_order=one'
      );
      get.mockClear();
      await act(async () =>
        root.render(<PricingProvider>app</PricingProvider>)
      );
      expect(confirm()).toBeTruthy();
      expect(get).not.toHaveBeenCalled();
      get.mockResolvedValueOnce(order);
      await act(async () => confirm().click());
      expect(get).toHaveBeenCalledWith(pap + '/query/one', expect.anything());
      expect(container.textContent).toContain('pricing.payment.h5.pending');
      get.mockResolvedValueOnce(order);
      post.mockResolvedValueOnce(transaction);
      await act(async () => resume().click());
      expect(post).toHaveBeenLastCalledWith(
        pap + '/transactions/h5/one',
        {},
        expect.anything()
      );
      expect(wechatH5.openWechatLink).toHaveBeenCalledTimes(2);
      expect(
        post.mock.calls.filter(([url]) => url === pap + '/transactions/h5')
      ).toHaveLength(1);
    });

    it('does not charge again when the order settles before a second launch, and waits for its own agreement', async () => {
      jest.useFakeTimers();
      await launch();
      get.mockResolvedValueOnce({ ...paid, processing_status: 'pending' });
      await act(async () => resume().click());
      expect(container.textContent).toContain('pricing.payment.h5.processing');
      expect(resume()).toBeUndefined();
      expect(wechatH5.openWechatLink).toHaveBeenCalledTimes(1);
      get
        .mockResolvedValueOnce(paid)
        .mockResolvedValueOnce({ id: 'other', status: 'active' });
      await act(async () => jest.advanceTimersByTimeAsync(1500));
      expect(container.textContent).toContain('pricing.payment.h5.signing');
      get
        .mockResolvedValueOnce(paid)
        .mockResolvedValueOnce({ id: 'contract', status: 'active' });
      await act(async () => jest.advanceTimersByTimeAsync(1500));
      expect(container.textContent).toContain('pricing.success.title');
      expect(invalidateNamespaceInfo).toHaveBeenCalledWith('namespace-a');
      expect(
        jest
          .mocked(track)
          .mock.calls.filter(([event]) => event === 'pricing_success_view')
      ).toHaveLength(1);
      expect(
        get.mock.calls.filter(([url]) => url.includes('/query/'))
      ).toHaveLength(1);
    });

    it('keeps a paid order out of the retry flow when the renewal fails', async () => {
      await launch();
      get
        .mockResolvedValueOnce(paid)
        .mockResolvedValueOnce({ id: 'contract', status: 'failed' });
      await act(async () => confirm().click());
      expect(container.textContent).toContain('pricing.payment.h5.unsigned');
      expect(resume()).toBeUndefined();
      expect(container.textContent).not.toContain('pricing.success.title');
    });

    it('does not launch a different charge without an explicit second confirmation', async () => {
      await open();
      post.mockResolvedValueOnce(transaction);
      get.mockResolvedValueOnce({ ...order, amount: 4100 });
      await act(async () => pay().click());
      expect(container.textContent).toContain('pricing.payment.h5.changed');
      expect(wechatH5.openWechatLink).not.toHaveBeenCalled();
      get.mockResolvedValueOnce({ ...order, amount: 4200 });
      await act(async () => resume().click());
      expect(wechatH5.openWechatLink).not.toHaveBeenCalled();
      get.mockResolvedValueOnce({ ...order, amount: 4200 });
      post.mockResolvedValueOnce(transaction);
      await act(async () => resume().click());
      expect(post).toHaveBeenLastCalledWith(
        pap + '/transactions/h5/one',
        {},
        expect.anything()
      );
      expect(wechatH5.openWechatLink).toHaveBeenCalledTimes(1);
    });

    it('does not act on a pending payment after an account change', async () => {
      await launch();
      let resolve!: (value: typeof order) => void;
      get.mockImplementationOnce(
        () =>
          new Promise(done => {
            resolve = done;
          })
      );
      await act(async () => resume().click());
      await act(async () => {
        localStorage.setItem('uid', 'other-user');
        window.dispatchEvent(new StorageEvent('storage', { key: 'uid' }));
      });
      await act(async () => resolve(order));
      expect(wechatH5.openWechatLink).toHaveBeenCalledTimes(1);
      expect(confirm()).toBeUndefined();
    });

    it('stops background order reads and leaves manual status confirmation available', async () => {
      jest.useFakeTimers();
      await launch();
      for (let i = 0; i <= 20; i++) get.mockResolvedValueOnce(order);
      await act(async () => confirm().click());
      await act(async () => jest.advanceTimersByTimeAsync(32000));
      const count = get.mock.calls.length;
      await act(async () => jest.advanceTimersByTimeAsync(60000));
      expect(get).toHaveBeenCalledTimes(count);
      expect(
        get.mock.calls.filter(([url]) => url === pap + '/query/one')
      ).toHaveLength(1);
      expect(confirm().disabled).toBe(false);
    });

    it('offers a fresh checkout only after closure and returns to monthly auto', async () => {
      await launch();
      get.mockResolvedValueOnce({ ...order, status: 'closed' });
      await act(async () => confirm().click());
      expect(container.textContent).toContain('pricing.payment.failed');
      await act(async () => byText('pricing.payment.retry').click());
      expect(container.querySelector('footer button')?.textContent).toContain(
        '¥ 40'
      );
      expect(
        post.mock.calls.filter(([url]) => url === pap + '/transactions/h5')
      ).toHaveLength(1);
    });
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
