/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import en from '@/i18n/locales/en.json';
import zh from '@/i18n/locales/zh.json';
import { http } from '@/lib/request';

import ReminderDetailPage from './ReminderDetailPage';

const mockI18n: { language: 'zh' | 'en'; t: (key: string) => string } = {
  language: 'zh',
  t: () => (mockI18n.language === 'zh' ? '小黑' : 'OmniBox'),
};

const translations: Record<
  'zh' | 'en',
  { reminder_detail: Record<string, string> }
> = { zh, en };

function mockTranslate(key: string, options?: { item?: string }) {
  if (key.startsWith('chat.')) return key;
  const value =
    translations[mockI18n.language].reminder_detail[key.split('.')[1]] ?? key;
  return value.replace('{{item}}', options?.item ?? '');
}

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: mockTranslate,
    i18n: mockI18n,
  }),
}));
jest.mock('react-router-dom', () => ({
  useParams: () => ({ token: 'a'.repeat(32) }),
}));
jest.mock('@/lib/request', () => ({
  http: { get: jest.fn() },
}));
jest.mock('@/lib/utils', () => ({
  setDocumentTitle: (title: string) => {
    document.title = title;
  },
}));
jest.mock('./WrapperPage', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('@/components/loading', () => ({
  __esModule: true,
  default: () => <span data-testid="loading" />,
}));
jest.mock('@/assets/logo.svg', () => 'logo.svg');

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
  let mounted: boolean;

  beforeEach(() => {
    jest.clearAllMocks();
    mockI18n.language = 'zh';
    document.title = '小黑';
    container = document.createElement('div');
    root = createRoot(container);
    mounted = true;
  });

  afterEach(async () => {
    if (mounted) await act(async () => root.unmount());
  });

  function render() {
    return act(async () => root.render(<ReminderDetailPage />));
  }

  function unmount() {
    mounted = false;
    return act(async () => root.unmount());
  }

  it('renders the time pill, reminder bubble and fixed reply hint bubble', async () => {
    get.mockResolvedValue({
      item: '取快递\n记得带身份证',
      occurrence_at: '2026-12-03T00:00:00Z',
      timezone: 'Asia/Shanghai',
    });

    await render();

    expect(get).toHaveBeenCalledWith(
      `/wechat-oa/reminders/deliveries/${'a'.repeat(32)}`,
      { skipAuthRedirect: true, mute: true }
    );
    expect(container.textContent).toContain(
      '⏰「取快递\n记得带身份证」时间到啦！'
    );
    expect(container.textContent).toContain('回复小黑一句，咪才能发对话消息！');
    const time = container.querySelector('time');
    expect(time?.textContent).toBe('2026年12月3日 08:00');
    expect(time?.getAttribute('dateTime')).toBe('2026-12-03T00:00:00Z');

    const avatars = Array.from(container.querySelectorAll('img'));
    expect(avatars).toHaveLength(2);
    expect(avatars.every(img => img.className.includes('size-9'))).toBe(true);
    const bubbles = Array.from(container.querySelectorAll('img + div'));
    expect(bubbles).toHaveLength(2);
    expect(
      bubbles.every(
        bubble =>
          bubble.className.includes('before:top-[18px]') &&
          !bubble.className.includes('before:top-1/2')
      )
    ).toBe(true);
    expect(avatars[0].getAttribute('alt')).toBe('OmniBox Logo');
    expect(avatars[1].getAttribute('alt')).toBe('');
    expect(avatars[1].getAttribute('aria-hidden')).toBe('true');

    expect(document.title).toBe('详情');
  });

  it('renders English copy and title when the language is English', async () => {
    mockI18n.language = 'en';
    get.mockResolvedValue({
      item: 'Drink water',
      occurrence_at: '2026-08-24T09:38:00Z',
      timezone: 'Asia/Shanghai',
    });

    await render();

    expect(container.textContent).toContain("⏰「Drink water」Time's up!");
    expect(container.textContent).toContain(
      'Reply to OmniBox so I can send you chat messages!'
    );
    expect(container.querySelector('time')?.textContent).toBe(
      'Aug 24, 2026 17:38'
    );
    expect(document.title).toBe('Details');
  });

  it('shows loading without bubbles until the snapshot resolves', async () => {
    let resolve!: (value: unknown) => void;
    get.mockReturnValue(new Promise(r => (resolve = r)));

    await render();

    expect(container.querySelector('[data-testid="loading"]')).not.toBeNull();
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(container.querySelector('time')).toBeNull();

    await act(async () => {
      resolve({
        item: '取快递',
        occurrence_at: '2026-12-03T00:00:00Z',
        timezone: 'Asia/Shanghai',
      });
    });

    expect(container.querySelector('[data-testid="loading"]')).toBeNull();
    expect(container.querySelectorAll('img')).toHaveLength(2);
  });

  it('shows the not-found copy when the viewer is not the recipient', async () => {
    get.mockRejectedValue(apiError(404));

    await render();

    expect(container.textContent).toContain('提醒不存在或无权查看');
    expect(container.textContent).not.toContain('时间到啦');
    expect(container.textContent).not.toContain('回复小黑一句');
    expect(container.querySelectorAll('img')).toHaveLength(0);
  });

  it('asks the user to reopen the link when auth or the request fails', async () => {
    get.mockRejectedValue(apiError(401));

    await render();

    expect(container.textContent).toContain(
      '请回到公众号「小黑 OmniBox」重新打开链接'
    );
    expect(container.textContent).not.toContain('时间到啦');
    expect(container.textContent).not.toContain('回复小黑一句');
    expect(container.querySelectorAll('img')).toHaveLength(0);
  });

  it('restores the entry title on unmount when the language did not change', async () => {
    document.title = '小黑';
    get.mockResolvedValue({
      item: '取快递',
      occurrence_at: '2026-12-03T00:00:00Z',
      timezone: 'Asia/Shanghai',
    });

    await render();
    expect(document.title).toBe('详情');

    await unmount();
    expect(document.title).toBe('小黑');
  });

  it('updates the title on language change and restores the current language app name', async () => {
    document.title = '小黑';
    get.mockResolvedValue({
      item: '取快递',
      occurrence_at: '2026-12-03T00:00:00Z',
      timezone: 'Asia/Shanghai',
    });

    await render();
    expect(document.title).toBe('详情');

    mockI18n.language = 'en';
    await render();
    expect(document.title).toBe('Details');

    await unmount();
    expect(document.title).toBe('OmniBox');
  });

  it('keeps the reminder_detail locale keys aligned across languages', () => {
    expect(zh.reminder_detail.title).toBe('详情');
    expect(en.reminder_detail.title).toBe('Details');
    expect(zh.reminder_detail.reply_hint).toBe(
      '回复小黑一句，咪才能发对话消息！'
    );
    expect(en.reminder_detail.reply_hint).toBe(
      'Reply to OmniBox so I can send you chat messages!'
    );
    expect(Object.keys(zh.reminder_detail)).toEqual(
      Object.keys(en.reminder_detail)
    );
  });
});
