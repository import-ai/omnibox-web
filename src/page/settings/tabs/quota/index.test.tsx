/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import useQuota, { UsageData } from '@/hooks/useQuota';

import { RemainQuota } from './index';
import type { StorageSectionProps } from './StorageSection';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('i18next', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

jest.mock('@/hooks/useQuota', () => ({
  __esModule: true,
  default: jest.fn(),
}));

const renderedSections: StorageSectionProps[] = [];

jest.mock('./CreditActivity', () => ({ CreditActivity: () => null }));
jest.mock('@/components/omnibox/BillingRulesDialog', () => ({
  BillingRulesDialog: () => null,
}));
jest.mock('./ExpandButton', () => ({ ExpandButton: () => null }));
jest.mock('./StorageSection', () => ({
  StorageSection: (props: StorageSectionProps) => {
    renderedSections.push(props);
    return null;
  },
}));

const usage = (overrides: Partial<UsageData> = {}): UsageData => ({
  storage_bytes: {
    upload: 0,
    file: 0,
    other_users: 0,
    total: 0,
    subscription_total: 0,
    onetime_total: 0,
  },
  video_audio_parse: {
    video: 0,
    audio: 0,
    other_users: 0,
    total: 0,
    subscription_total: 0,
    onetime_total: 0,
  },
  doc_parse: {
    pdf: 0,
    image: 0,
    other_users: 0,
    total: 0,
    subscription_total: 0,
    onetime_total: 0,
  },
  agent_credits: {
    self: 0,
    other_users: 0,
    total: 0,
    subscription_total: 0,
    onetime_total: 0,
  },
  basic: { expired: false, expire_date: null },
  show_members_usage: false,
  ...overrides,
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('RemainQuota', () => {
  let container: HTMLDivElement;
  let root: Root;
  const mockUseQuota = useQuota as jest.MockedFunction<typeof useQuota>;

  beforeEach(() => {
    jest.clearAllMocks();
    renderedSections.length = 0;
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('shows loading without rendering a placeholder plan', async () => {
    mockUseQuota.mockReturnValue({
      data: null,
      loading: true,
      refresh: jest.fn(),
    });

    await act(async () =>
      root.render(<RemainQuota namespaceId="namespace-a" />)
    );

    expect(container.querySelector('[role="status"]')).not.toBeNull();
    expect(container.textContent).not.toContain('quota.basic_plan');
    expect(container.textContent).not.toContain('quota.forever');
  });

  it('renders no quota details when loading fails', async () => {
    mockUseQuota.mockReturnValue({
      data: null,
      loading: false,
      refresh: jest.fn(),
    });

    await act(async () =>
      root.render(<RemainQuota namespaceId="namespace-a" />)
    );

    expect(container.innerHTML).toBe('');
  });

  it('renders unified credits before storage', async () => {
    mockUseQuota.mockReturnValue({
      data: usage({
        agent_credits: {
          self: 1_200_000,
          other_users: 0,
          total: 6_800_000_000,
          subscription_total: 6_000_000_000,
          onetime_total: 800_000_000,
        },
      }),
      loading: false,
      refresh: jest.fn(),
    });

    await act(async () =>
      root.render(<RemainQuota namespaceId="namespace-a" />)
    );

    expect(renderedSections.map(s => s.title)).toEqual([
      'quota.credits_title',
      'quota.storage_usage',
    ]);

    const credits = renderedSections[0];
    expect(credits.current).toBe('1.20 / 6,800.00 quota.credit_unit');
    expect(credits.currentTooltip).not.toBeUndefined();
    expect(credits.segments).toEqual([
      {
        label: 'quota.my_usage',
        color: 'bg-blue-500',
        percentage: (1_200_000 / 6_800_000_000) * 100,
        tooltip: 'quota.tooltip_format',
      },
    ]);
  });

  it('adds the other members segment only when member usage is shown', async () => {
    mockUseQuota.mockReturnValue({
      data: usage({
        agent_credits: {
          self: 1_200_000,
          other_users: 800_000,
          total: 6_800_000_000,
          subscription_total: 6_800_000_000,
          onetime_total: 0,
        },
        show_members_usage: true,
      }),
      loading: false,
      refresh: jest.fn(),
    });

    await act(async () =>
      root.render(<RemainQuota namespaceId="namespace-a" />)
    );

    const credits = renderedSections[0];
    expect(credits.current).toBe('2.00 / 6,800.00 quota.credit_unit');
    expect(credits.segments.map(s => s.color)).toEqual([
      'bg-blue-500',
      'bg-muted-foreground/40',
    ]);
    expect(credits.items.map(i => i.label)).toEqual([
      'quota.my_usage',
      'quota.other_users',
    ]);
  });

  it.each(['basic', 'credits'] as const)(
    'scrolls to the %s section after usage data loads',
    async focusSection => {
      jest.useFakeTimers();
      const getElementById = jest.spyOn(document, 'getElementById');
      const scrollIntoView = jest.fn();
      document.body.append(container);
      try {
        mockUseQuota.mockReturnValue({
          data: null,
          loading: true,
          refresh: jest.fn(),
        });
        const renderQuota = () =>
          act(async () =>
            root.render(
              <RemainQuota
                namespaceId="gift-space"
                focusSection={focusSection}
              />
            )
          );
        await renderQuota();
        jest.runOnlyPendingTimers();
        expect(getElementById).not.toHaveBeenCalled();

        mockUseQuota.mockReturnValue({
          data: usage(),
          loading: false,
          refresh: jest.fn(),
        });
        await renderQuota();
        const anchor = container.querySelector<HTMLElement>(
          '#usage-gift-' + focusSection
        )!;
        anchor.scrollIntoView = scrollIntoView;
        jest.runOnlyPendingTimers();

        expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
      } finally {
        getElementById.mockRestore();
        jest.useRealTimers();
        container.remove();
      }
    }
  );
});
