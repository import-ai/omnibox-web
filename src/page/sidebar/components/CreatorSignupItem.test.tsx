/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { CreatorSignupItem } from './CreatorSignupItem';

const mockGet = jest.fn();
jest.mock('@/lib/request', () => ({
  http: { get: (...args: unknown[]) => mockGet(...args) },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/components/ui/Sidebar', () => ({
  SidebarMenuItem: ({ children }: React.PropsWithChildren) => (
    <li>{children}</li>
  ),
  SidebarMenuButton: ({ children }: React.PropsWithChildren) => children,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const active = {
  enabled: true,
  url: 'https://example.feishu.cn/share/base/shrTest01',
  server_time: '2024-01-02T00:00:00.000+08:00',
  ends_at: '2024-01-02T00:02:00.000+08:00',
};

describe('CreatorSignupItem', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2030-03-03T00:00:00Z') });
    mockGet.mockReset().mockResolvedValue(active);
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const render = () => act(async () => root.render(<CreatorSignupItem />));
  const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

  it('opens the unchanged public form in a separate tab without a referrer', async () => {
    await render();
    expect(mockGet).toHaveBeenCalledWith(
      '/config/creator-signup',
      expect.objectContaining({ mute: true })
    );
    const link = container.querySelector('a');
    expect(link?.href).toBe(active.url);
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener noreferrer');
    expect(link?.textContent).toBe('sidebar.creator_signup');
    expect(link?.querySelector('svg.lucide-radar')).not.toBeNull();
  });

  it.each([
    { enabled: false },
    { enabled: false, retryable: 'yes' },
    { enabled: 'true' },
    { ends_at: active.server_time },
    { server_time: 'invalid' },
    { ends_at: undefined },
    { url: active.url + '?code=123' },
    { url: active.url + '#extra' },
    { url: active.url.replace('https:', 'http:') },
    { url: active.url.replace('feishu.cn', 'feishu.cn.example.org') },
    { url: active.url.replace('/shr', '/invalid') },
  ])('does not expose an invalid or closed entry for %j', async overrides => {
    mockGet.mockResolvedValue({ ...active, ...overrides });
    await render();
    await advance(60_000);
    expect(container.firstChild).toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it('keeps polling for long campaigns and arms the final deadline on refresh', async () => {
    const ends_at = '2027-02-16T00:00:00+08:00';
    mockGet
      .mockResolvedValueOnce({
        ...active,
        server_time: '2026-12-29T00:00:00+08:00',
        ends_at,
      })
      .mockResolvedValueOnce({
        ...active,
        server_time: '2027-02-15T23:59:59+08:00',
        ends_at,
      });
    await render();
    await advance(59_999);
    expect(container.querySelector('a')).not.toBeNull();
    expect(mockGet).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(container.querySelector('a')).not.toBeNull();
    await advance(1_000);
    expect(container.firstChild).toBeNull();
  });

  it('waits for the scheduled start and removes the link on early closure', async () => {
    mockGet.mockResolvedValueOnce({
      enabled: false,
      starts_at: active.server_time,
      server_time: '2024-01-01T23:59:59+08:00',
    });
    await render();
    await advance(999);
    expect(container.firstChild).toBeNull();
    await advance(1);
    expect(container.querySelector('a')).not.toBeNull();
    mockGet.mockResolvedValue({ enabled: false });
    await advance(60_000);
    expect(container.firstChild).toBeNull();
    await advance(60_000);
    expect(mockGet).toHaveBeenCalledTimes(3);
  });

  it.each(['network failure', 'retryable response'])(
    'hides on a %s, retries once after a minute and resumes polling',
    async failure => {
      mockGet.mockResolvedValue({
        ...active,
        ends_at: '2024-01-02T00:05:00+08:00',
      });
      await render();
      if (failure === 'network failure') {
        mockGet.mockRejectedValueOnce(new Error('Request timed out'));
      } else {
        mockGet.mockResolvedValueOnce({ enabled: false, retryable: true });
      }
      await advance(60_000);
      expect(container.firstChild).toBeNull();
      await advance(59_999);
      expect(mockGet).toHaveBeenCalledTimes(2);
      await advance(1);
      expect(container.querySelector('a')?.href).toBe(active.url);
      mockGet.mockResolvedValue({ enabled: false });
      await advance(60_000);
      expect(mockGet).toHaveBeenCalledTimes(4);
      expect(container.firstChild).toBeNull();
    }
  );

  it('does not keep retrying consecutive transient failures', async () => {
    mockGet.mockRejectedValueOnce(new Error('Offline'));
    mockGet.mockResolvedValue({ enabled: false, retryable: true });
    await render();
    await advance(60_000);
    await advance(120_000);
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(container.firstChild).toBeNull();
  });

  it('cancels a pending retry at the original deadline', async () => {
    mockGet.mockResolvedValueOnce({
      ...active,
      ends_at: '2024-01-02T00:01:30+08:00',
    });
    await render();
    mockGet.mockRejectedValueOnce(new Error('Offline'));
    await advance(60_000);
    await advance(60_000);
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(container.firstChild).toBeNull();
  });

  it.each(['hidden', 'unmounted'])(
    'cancels a pending retry when %s',
    async state => {
      mockGet.mockResolvedValueOnce({ enabled: false, retryable: true });
      await render();
      if (state === 'hidden') {
        jest
          .spyOn(document, 'visibilityState', 'get')
          .mockReturnValue('hidden');
        act(() => {
          document.dispatchEvent(new Event('visibilitychange'));
        });
      } else {
        act(() => root.render(null));
      }
      await advance(60_000);
      expect(mockGet).toHaveBeenCalledTimes(1);
    }
  );

  it('expires on server time even when the refresh is still pending', async () => {
    await render();
    mockGet.mockReturnValueOnce(new Promise(() => {}));
    await advance(119_999);
    expect(container.querySelector('a')).not.toBeNull();
    await advance(1);
    expect(container.firstChild).toBeNull();
    expect(mockGet.mock.calls[1][1].signal.aborted).toBe(true);
  });

  it('prevents late navigation before the timer gets a chance to run', async () => {
    await render();
    jest.spyOn(performance, 'now').mockReturnValue(120_000);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => {
      container.querySelector('a')?.dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(container.firstChild).toBeNull();
  });

  it('pauses while hidden and rechecks visibility and focus without applying stale results', async () => {
    const visibility = jest.spyOn(document, 'visibilityState', 'get');
    let resolve!: (value: unknown) => void;
    mockGet.mockReturnValueOnce(new Promise(done => (resolve = done)));
    await render();
    visibility.mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(mockGet.mock.calls[0][1].signal.aborted).toBe(true);
    await advance(60_000);
    expect(mockGet).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue('visible');
    await act(async () =>
      document.dispatchEvent(new Event('visibilitychange'))
    );
    expect(container.querySelector('a')).not.toBeNull();
    mockGet.mockRejectedValueOnce(new Error('Unavailable'));
    await act(async () => window.dispatchEvent(new Event('focus')));
    await act(async () => resolve(active));
    expect(container.firstChild).toBeNull();
  });
});
