/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { http } from '@/lib/request';

import ReminderDetailPage from './ReminderDetailPage';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { item?: string }) =>
      key === 'reminder_detail.bubble'
        ? `⏰「${options?.item ?? ''}」时间到啦！`
        : key,
  }),
}));
jest.mock('react-router-dom', () => ({
  useParams: () => ({ token: 'a'.repeat(32) }),
}));
jest.mock('@/lib/request', () => ({
  http: { get: jest.fn() },
}));
jest.mock('./WrapperPage', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@/components/ui/Spinner', () => ({ Spinner: () => null }));
jest.mock('@/assets/icons/CatHeadIcon', () => ({
  __esModule: true,
  default: () => null,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const get = jest.mocked(http.get);

function apiError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), {
    response: { status, data: {} },
  });
}

describe('ReminderDetailPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('renders one 小黑 bubble with the full item and occurrence time', async () => {
    get.mockResolvedValue({
      item: '取快递\n记得带身份证',
      occurrence_at: '2026-12-03T00:00:00Z',
      timezone: 'Asia/Shanghai',
      channel: 'card',
      sent_at: '2026-12-03T00:00:03Z',
    });

    await act(async () => root.render(<ReminderDetailPage />));

    expect(get).toHaveBeenCalledWith(
      `/wechat-oa/reminders/deliveries/${'a'.repeat(32)}`,
      { skipAuthRedirect: true, mute: true }
    );
    expect(container.textContent).toContain(
      '⏰「取快递\n记得带身份证」时间到啦！'
    );
    expect(container.textContent).toContain('2026-12-03 08:00:00');
  });

  it('shows the not-found copy when the viewer is not the recipient', async () => {
    get.mockRejectedValue(apiError(404));

    await act(async () => root.render(<ReminderDetailPage />));

    expect(container.textContent).toContain('reminder_detail.not_found');
    expect(container.textContent).not.toContain('时间到啦');
  });

  it('asks the user to reopen the link when auth or the request fails', async () => {
    get.mockRejectedValue(apiError(401));

    await act(async () => root.render(<ReminderDetailPage />));

    expect(container.textContent).toContain('reminder_detail.open_failed');
    expect(container.textContent).not.toContain('时间到啦');
  });
});
