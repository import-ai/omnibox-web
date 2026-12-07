/** @jest-environment jsdom */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { usePricing } from './pricingContext';
import { PricingDialogBody } from './PricingDialog';
import { PricingProvider } from './PricingProvider';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { amount?: string }) =>
      values?.amount ? `${values.amount} · pay` : key,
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

  it('reveals redeem after input and shows the invalid promo copy', async () => {
    await renderDialog();
    const input = container.querySelector('input');
    expect(input).toBeTruthy();
    expect(container.textContent).not.toContain('pricing.promo.redeem');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set;
      setter?.call(input, 'SAVE');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
      input?.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const redeem = [...container.querySelectorAll('button')].find(button =>
      button.textContent?.includes('pricing.promo.redeem')
    );
    expect(redeem).toBeTruthy();
    await act(async () => redeem?.click());
    expect(container.textContent).toContain('pricing.promo.invalid');
  });

  it('selects one kibble pack when its card is clicked', async () => {
    await renderDialog();
    const addon = [...container.querySelectorAll('[role="tab"]')].find(tab =>
      tab.textContent?.includes('pricing.tabs.addon')
    );
    await act(async () =>
      addon?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    );

    const card = [...container.querySelectorAll('[role="button"]')].find(item =>
      item.textContent?.includes('pricing.addon.credits_title')
    );
    await act(async () =>
      card?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    );

    expect(container.textContent).toContain('pricing.addon.summary_title');
    expect(container.textContent).toContain('¥ 1');
  });
});
