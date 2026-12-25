/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { restoreProductAnalyticsUser } from '@/lib/productAnalytics';
import { clearConversationCache } from '@/page/chat/conversation/conversationCache';
import {
  markNewcomerGiftLanding,
  retryPendingInviteRegistration,
} from '@/page/inviteReferral/registration';
import OAuthAuthorizePage from '@/page/oauth/OAuthAuthorizePage';
import { removeGlobalCredential } from '@/page/user/util';

import Layout from './index';

let mockOutlet: ReactNode = null;
const mockNavigate = jest.fn();
const mockHttpGet = jest.fn();
const mockHttpPost = jest.fn().mockResolvedValue(undefined);
const mockToggleTheme = jest.fn();
const mockClearChatContext = jest.fn();
const mockClearCopilot = jest.fn();
const mockClearSidebar = jest.fn();
const mockResetResourcePreviews = jest.fn();
const mockEstablishServerSession = jest.fn();
const mockReadSessionUser = jest.fn();
const defaultLocation = { pathname: '/namespace-a/chat', search: '' };
let mockLocation = defaultLocation;
let mockParams: { namespace_id?: string; share_id?: string } = {
  namespace_id: 'namespace-a',
};

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    CancelToken: { source: () => ({ cancel: jest.fn(), token: {} }) },
  },
}));

jest.mock('react-dnd', () => ({
  DndProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-dnd-html5-backend', () => ({ HTML5Backend: {} }));
jest.mock('react-dnd-touch-backend', () => ({ TouchBackend: {} }));

const mockI18n = { changeLanguage: jest.fn(), language: 'zh-CN' };
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ i18n: mockI18n, t: (key: string) => key }),
}));

jest.mock('react-router-dom', () => ({
  Outlet: () => mockOutlet ?? <div data-testid="route-outlet" />,
  useSearchParams: () => [new URLSearchParams(mockLocation.search)],
  Navigate: () => null,
  useLocation: () => mockLocation,
  useNavigate: () => mockNavigate,
  useParams: () => mockParams,
}));

jest.mock('@/page/user/WrapperPage', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}));

jest.mock('@/components/ui/Toaster', () => ({ Toaster: () => null }));
jest.mock('@/hooks/useMobile', () => ({ useIsMobile: () => false }));
jest.mock('@/hooks/useTheme', () => ({
  __esModule: true,
  default: () => ({
    app: { getTheme: () => ({ skin: 'light' }) },
    onToggleTheme: mockToggleTheme,
  }),
}));
jest.mock('@/lib/request', () => ({
  http: {
    get: (...args: unknown[]) => mockHttpGet(...args),
    post: (...args: unknown[]) => mockHttpPost(...args),
  },
}));
jest.mock('@/lib/sendTrackEvent', () => ({ track: jest.fn() }));
jest.mock('@/lib/productAnalytics', () => ({
  reconcileProductAnalyticsUser: jest.fn(),
  restoreProductAnalyticsUser: jest.fn(),
}));
jest.mock('@/page/chat/chatStore', () => ({
  useChatStore: {
    getState: () => ({ clearContext: mockClearChatContext }),
  },
}));
jest.mock('@/page/chat/conversation/conversationCache', () => ({
  clearConversationCache: jest.fn(),
}));
jest.mock('@/page/copilot/copilotStore', () => ({
  useCopilotStore: {
    getState: () => ({ clearAll: mockClearCopilot }),
  },
}));
jest.mock('@/page/resource/resourceStore', () => ({
  useResourceStore: {
    getState: () => ({ resetFeaturePreviews: mockResetResourcePreviews }),
  },
}));
jest.mock('@/page/sidebar/store', () => ({
  useSidebarStore: {
    getState: () => ({ clear: mockClearSidebar }),
  },
}));
jest.mock('@/page/inviteReferral/registration', () => ({
  ...jest.requireActual('@/page/inviteReferral/registration'),
  retryPendingInviteRegistration: jest.fn().mockResolvedValue(null),
}));

jest.mock('@/page/user/session', () => ({
  establishServerSession: (signal?: AbortSignal) =>
    mockEstablishServerSession(signal),
  readSessionUser: (signal: AbortSignal) => mockReadSessionUser(signal),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('Layout authentication storage changes', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.cookie
      .split(';')
      .map(cookie => cookie.split('=')[0].trim())
      .filter(Boolean)
      .forEach(name => {
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
      });
    localStorage.setItem('uid', 'user-a');
    mockOutlet = null;
    mockLocation = defaultLocation;
    mockParams = { namespace_id: 'namespace-a' };
    mockNavigate.mockClear();
    mockHttpGet.mockReset();
    mockHttpPost.mockClear();
    jest.mocked(retryPendingInviteRegistration).mockClear();
    mockHttpGet.mockResolvedValue([]);
    mockToggleTheme.mockClear();
    jest.mocked(clearConversationCache).mockClear();
    mockClearChatContext.mockClear();
    mockClearCopilot.mockClear();
    mockClearSidebar.mockClear();
    mockResetResourcePreviews.mockClear();
    mockEstablishServerSession.mockReset();
    jest.mocked(restoreProductAnalyticsUser).mockClear();
    mockEstablishServerSession.mockResolvedValue('user-a');
    mockReadSessionUser.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it.each([
    ['', false],
    ['123456', false],
    ['123456', true],
  ] as const)(
    'recovers after two 503s (code: %s, reconnect: %s)',
    async (code, reconnect) => {
      jest.useFakeTimers();
      const registration = jest.requireActual<
        typeof import('@/page/inviteReferral/registration')
      >('@/page/inviteReferral/registration');
      const retry = jest.mocked(retryPendingInviteRegistration);
      retry.mockImplementation(registration.retryPendingInviteRegistration);
      mockHttpGet.mockImplementation(async url =>
        url === '/config' ? { commercial: true } : []
      );
      const endpoint = code
        ? '/invite-referral/register'
        : '/invite-referral/activate';
      const requests = () =>
        mockHttpPost.mock.calls.filter(([url]) => url === endpoint);
      const failure = { response: { status: 503 } };
      mockHttpPost
        .mockRejectedValueOnce(failure)
        .mockRejectedValueOnce(failure)
        .mockResolvedValueOnce(code ? { requires_phone_binding: true } : null);
      try {
        registration.setStoredInviteRegistration({ code, source: 'link' });
        await registration.registerInviteAfterLogin(true, 'user-a');
        await act(async () => root.render(<Layout />));
        expect(requests()).toHaveLength(2);
        await act(async () => {
          await jest.advanceTimersByTimeAsync(4999);
        });
        expect(requests()).toHaveLength(2);
        await act(async () => {
          if (reconnect) window.dispatchEvent(new Event('online'));
          else await jest.advanceTimersByTimeAsync(1);
        });
        expect(requests()).toHaveLength(3);
        await act(async () => {
          await jest.advanceTimersByTimeAsync(60000);
        });
        expect(registration.consumeInviteReferralLanding()).toBeNull();
        expect(retry).toHaveBeenCalledTimes(2);
        expect(requests()).toHaveLength(3);
      } finally {
        retry.mockResolvedValue(null);
        jest.useRealTimers();
      }
    }
  );

  it.each([true, false])(
    'bounds retries and stops on account changes (switch: %s)',
    async switchAccount => {
      jest.useFakeTimers();
      const retry = jest
        .mocked(retryPendingInviteRegistration)
        .mockResolvedValue('retry');
      try {
        await act(async () => root.render(<Layout />));
        if (switchAccount) localStorage.setItem('uid', 'user-b');
        await act(async () => {
          await jest.advanceTimersByTimeAsync(900000);
        });
        expect(retry).toHaveBeenCalledTimes(switchAccount ? 1 : 6);
      } finally {
        retry.mockResolvedValue(null);
        jest.useRealTimers();
      }
    }
  );

  it('does not identify a cached user when session verification fails', async () => {
    mockEstablishServerSession.mockRejectedValue(new Error('unauthorized'));
    await act(async () => root.render(<Layout />));

    expect(mockEstablishServerSession).toHaveBeenCalledTimes(1);
    expect(restoreProductAnalyticsUser).not.toHaveBeenCalled();
  });

  it('keeps older account initialization out of the mini-program handoff', async () => {
    mockLocation = { pathname: '/user/auth/miniprogram', search: '' };
    mockParams = {};
    localStorage.setItem('token', 'expired-token-a');
    await act(async () => root.render(<Layout />));
    expect(mockEstablishServerSession).not.toHaveBeenCalled();
    expect(retryPendingInviteRegistration).not.toHaveBeenCalled();
    expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);
    expect(localStorage.getItem('token')).toBe('expired-token-a');
  });

  it('leaves a cookie-only onboarding completion to its own auth exchange', async () => {
    mockLocation = {
      pathname: '/user/auth/wechat-oa/complete',
      search: '?handoff=code-1&mp=1',
    };
    mockParams = {};

    await act(async () => root.render(<Layout />));

    expect(mockEstablishServerSession).not.toHaveBeenCalled();
    expect(retryPendingInviteRegistration).not.toHaveBeenCalled();
    expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);
  });

  it('leaves the onboarding completion exchange to its page even with a local bearer', async () => {
    mockLocation = {
      pathname: '/user/auth/wechat-oa/complete',
      search: '?handoff=code-1&mp=1',
    };
    mockParams = {};
    localStorage.setItem('token', 'token-a');

    await act(async () => root.render(<Layout />));

    expect(mockEstablishServerSession).not.toHaveBeenCalled();
    expect(retryPendingInviteRegistration).not.toHaveBeenCalled();
    expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(localStorage.getItem('token')).toBe('token-a');
  });

  it('resumes account initialization after leaving the onboarding completion', async () => {
    mockLocation = {
      pathname: '/user/auth/wechat-oa/complete',
      search: '?handoff=code-1&mp=1',
    };
    mockParams = {};
    localStorage.setItem('token', 'token-a');
    await act(async () => root.render(<Layout />));
    expect(mockEstablishServerSession).not.toHaveBeenCalled();

    mockLocation = defaultLocation;
    mockParams = { namespace_id: 'namespace-a' };
    await act(async () => root.render(<Layout />));

    expect(mockEstablishServerSession).toHaveBeenCalledTimes(1);
    expect(mockHttpGet).toHaveBeenCalledWith(
      '/user/option/list',
      expect.any(Object)
    );
    expect(retryPendingInviteRegistration).toHaveBeenCalledWith('user-a');
  });

  it('skips docs appearance writes on the onboarding completion path', async () => {
    mockLocation = {
      pathname: '/user/auth/wechat-oa/complete',
      search: '?handoff=code-1',
    };
    mockParams = {};
    localStorage.setItem('token', 'token-a');
    localStorage.setItem(
      'omnibox-docs-appearance',
      JSON.stringify({ user_id: 'user-a', mode: 'dark' })
    );
    mockI18n.changeLanguage.mockResolvedValue(undefined);

    await act(async () => root.render(<Layout />));
    mockHttpPost.mockClear();
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'theme',
          newValue: JSON.stringify({ skin: 'dark' }),
        })
      );
    });

    expect(mockHttpPost).not.toHaveBeenCalled();
    expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);
  });

  it.each(['flarum-test', 'omnibox-desktop'])(
    'keeps %s OAuth free of unrelated authenticated initialization',
    async clientId => {
      mockLocation = {
        pathname: '/oauth/authorize',
        search: `?client_id=${clientId}&lang=en`,
      };
      mockParams = {};
      localStorage.setItem(
        'omnibox-docs-appearance',
        JSON.stringify({ user_id: 'user-a', mode: 'dark' })
      );
      mockI18n.changeLanguage.mockResolvedValue(undefined);
      await act(async () => root.render(<Layout />));
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: 'theme',
            newValue: JSON.stringify({ skin: 'dark' }),
          })
        );
      });
      expect(mockEstablishServerSession).not.toHaveBeenCalled();
      expect(retryPendingInviteRegistration).not.toHaveBeenCalled();
      expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);
      expect(mockHttpPost).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(localStorage.getItem('uid')).toBe('user-a');
    }
  );

  it('lets the embedded OAuth page authorize while its scoped session has no root credential', async () => {
    mockLocation = {
      pathname: '/oauth/authorize',
      search: '?client_id=flarum-test&state=forum-state',
    };
    mockParams = {};
    mockOutlet = <OAuthAuthorizePage />;
    mockHttpGet.mockImplementation((url: string) => {
      if (url === '/config') return Promise.resolve({ commercial: true });
      if (url === '/oauth/authorize') return new Promise(() => undefined);
      return Promise.reject(
        new Error(`Unexpected unauthenticated call: ${url}`)
      );
    });
    await act(async () => root.render(<Layout />));
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(mockHttpGet.mock.calls.map(([url]) => url).sort()).toEqual([
      '/config',
      '/oauth/authorize',
    ]);
    expect(mockHttpGet).toHaveBeenCalledWith('/oauth/authorize', {
      params: { client_id: 'flarum-test', state: 'forum-state' },
    });
    expect(mockEstablishServerSession).not.toHaveBeenCalled();
    expect(mockHttpPost).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(localStorage.getItem('uid')).toBe('user-a');
  });

  it('resumes account initialization after leaving OAuth', async () => {
    mockLocation = { pathname: '/oauth/authorize', search: '' };
    mockParams = {};
    await act(async () => root.render(<Layout />));
    expect(mockEstablishServerSession).not.toHaveBeenCalled();
    mockLocation = defaultLocation;
    mockParams = { namespace_id: 'namespace-a' };
    await act(async () => root.render(<Layout />));
    expect(mockEstablishServerSession).toHaveBeenCalledTimes(1);
    expect(mockHttpGet).toHaveBeenCalledWith(
      '/user/option/list',
      expect.any(Object)
    );
    expect(retryPendingInviteRegistration).toHaveBeenCalledWith('user-a');
  });

  it('cancels session hydration when entering OAuth on the same layout', async () => {
    let sessionSignal: AbortSignal | undefined;
    mockEstablishServerSession.mockImplementation((signal?: AbortSignal) => {
      sessionSignal = signal;
      return new Promise<string>(() => undefined);
    });
    await act(async () => root.render(<Layout />));
    mockHttpGet.mockClear();
    mockLocation = { pathname: '/oauth/authorize', search: '' };
    mockParams = {};
    await act(async () => root.render(<Layout />));
    expect(sessionSignal?.aborted).toBe(true);
    expect(mockEstablishServerSession).toHaveBeenCalledTimes(1);
    expect(mockHttpGet).not.toHaveBeenCalled();
  });

  it('skips account option sync on the onboarding completion page', async () => {
    mockLocation = {
      pathname: '/user/auth/wechat-oa/complete',
      search: '?token=token-1',
    };
    mockParams = {};

    await act(async () => root.render(<Layout />));

    expect(mockHttpGet.mock.calls.map(([url]) => url)).not.toContain(
      '/user/option/list'
    );
  });

  it.each(['/user/sign-up', '/user/verify-otp'])(
    'does not bare-redirect a stale credential on %s with an onboarding redirect',
    async pathname => {
      // The option sync's 401 would replace this redirect with a bare login.
      mockLocation = {
        pathname,
        search: `?redirect=${encodeURIComponent(
          '/user/auth/wechat-oa/complete?token=token-1'
        )}`,
      };
      mockParams = {};

      await act(async () => root.render(<Layout />));

      expect(mockHttpGet.mock.calls.map(([url]) => url)).not.toContain(
        '/user/option/list'
      );
      expect(mockNavigate).not.toHaveBeenCalledWith('/user/login', {
        replace: true,
      });
    }
  );

  it('restores the account color theme together with appearance', async () => {
    mockHttpGet.mockResolvedValue([
      { name: 'theme', value: 'dark' },
      { name: 'color_theme', value: 'zinc' },
      { name: 'font', value: 'geist' },
    ]);
    await act(async () => root.render(<Layout />));
    expect(mockToggleTheme).toHaveBeenLastCalledWith('dark', 'zinc', 'geist');
  });

  it('syncs color themes from another tab and ignores malformed storage', async () => {
    await act(async () => root.render(<Layout />));
    mockToggleTheme.mockClear();
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'theme',
          newValue: JSON.stringify({
            skin: 'light',
            colorTheme: 'stone',
            font: 'roboto',
          }),
        })
      );
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'theme',
          newValue: '{invalid',
        })
      );
    });
    expect(mockToggleTheme).toHaveBeenCalledTimes(1);
    expect(mockToggleTheme).toHaveBeenCalledWith('light', 'stone', 'roboto');
  });

  it('accepts all docs appearance modes and ignores invalid modes', async () => {
    await act(async () => root.render(<Layout />));
    mockToggleTheme.mockClear();
    await act(async () => {
      for (const skin of ['dark', 'light', 'system', 'invalid']) {
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: 'theme',
            newValue: JSON.stringify({
              skin,
              colorTheme: 'stone',
              font: 'inter',
            }),
          })
        );
      }
    });
    expect(mockToggleTheme.mock.calls).toEqual([
      ['dark', 'stone', 'inter'],
      ['light', 'stone', 'inter'],
      ['system', 'stone', 'inter'],
    ]);
  });

  it('persists a docs choice and keeps it during account hydration', async () => {
    const pending = { user_id: 'user-a', mode: 'dark', updated_at: 1 };
    localStorage.setItem('omnibox-docs-appearance', JSON.stringify(pending));
    mockHttpPost.mockClear();
    mockHttpGet.mockResolvedValue([{ name: 'theme', value: 'light' }]);
    await act(async () => root.render(<Layout />));
    expect(mockToggleTheme).toHaveBeenLastCalledWith(
      'dark',
      'omnibox',
      'system'
    );
    expect(mockHttpPost).toHaveBeenCalledWith('/user/option', {
      name: 'theme',
      value: 'dark',
    });
    expect(localStorage.getItem('omnibox-docs-appearance')).toBeNull();
  });

  it('clears conversation and workspace state when another tab changes uid', async () => {
    await act(async () => root.render(<Layout />));
    localStorage.setItem('uid', 'user-b');

    await act(async () => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'uid',
          oldValue: 'user-a',
          newValue: 'user-b',
        })
      );
    });

    expect(clearConversationCache).toHaveBeenCalledTimes(1);
    expect(mockClearChatContext).toHaveBeenCalledTimes(1);
    expect(mockClearCopilot).toHaveBeenCalledTimes(1);
    expect(mockClearSidebar).toHaveBeenCalledTimes(1);
    expect(mockResetResourcePreviews).toHaveBeenCalledTimes(1);
  });

  it('does not use the login page itself as the return URL during logout', async () => {
    const previousUrl = window.location.href;
    try {
      mockLocation = { pathname: '/namespace-a/invite-referral', search: '' };
      window.history.replaceState(null, '', mockLocation.pathname);
      await act(async () => root.render(<Layout />));

      // Browser history changes before the router commits the new location.
      mockNavigate.mockImplementationOnce((path: string) => {
        window.history.replaceState(null, '', path);
      });
      await act(async () => removeGlobalCredential());

      expect(mockNavigate).toHaveBeenCalledWith('/user/login', {
        replace: true,
      });
      expect(mockNavigate).toHaveBeenCalledTimes(1);
    } finally {
      window.history.replaceState(null, '', previousUrl);
    }
  });

  it('preserves the return URL for a signed-out visit to a protected page', async () => {
    const previousUrl = window.location.href;
    try {
      localStorage.removeItem('uid');
      mockEstablishServerSession.mockResolvedValue(null);
      window.history.replaceState(
        null,
        '',
        mockLocation.pathname + '?from=link'
      );
      await act(async () => root.render(<Layout />));

      expect(mockNavigate).toHaveBeenCalledWith(
        `/user/login?redirect=${encodeURIComponent(window.location.href)}`,
        { replace: true }
      );
    } finally {
      window.history.replaceState(null, '', previousUrl);
    }
  });

  describe('invite signup', () => {
    beforeEach(() => {
      mockLocation = {
        pathname: '/user/sign-up',
        search: '?invite_code=012345',
      };
      mockParams = {};
      mockReadSessionUser.mockResolvedValue(null);
    });

    it('keeps a visitor on signup and OTP without changing stale credentials', async () => {
      localStorage.setItem('token', 'stale-token');
      await act(async () => root.render(<Layout />));

      expect(mockReadSessionUser).toHaveBeenCalledTimes(1);
      expect(mockEstablishServerSession).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);
      expect(
        container.querySelector('[data-testid="route-outlet"]')
      ).not.toBeNull();
      expect(localStorage.getItem('uid')).toBe('user-a');
      expect(localStorage.getItem('token')).toBe('stale-token');

      mockLocation = { ...mockLocation, pathname: '/user/verify-otp' };
      await act(async () => root.render(<Layout />));

      expect(mockEstablishServerSession).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);

      mockLocation = { ...mockLocation, pathname: '/user/login' };
      await act(async () => root.render(<Layout />));

      expect(mockReadSessionUser).toHaveBeenCalledTimes(1);
      expect(mockEstablishServerSession).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);
    });

    it('opens the app with the verified account without refreshing the stale bearer', async () => {
      localStorage.setItem('token', 'stale-token');
      mockReadSessionUser.mockResolvedValue('user-b');
      await act(async () => root.render(<Layout />));

      expect(mockNavigate).toHaveBeenCalledWith('/', { replace: true });
      expect(localStorage.getItem('uid')).toBe('user-b');
      expect(
        container.querySelector('[data-testid="route-outlet"]')
      ).toBeNull();
      expect(localStorage.getItem('token')).toBeNull();
      expect(clearConversationCache).toHaveBeenCalledTimes(1);

      mockLocation = { pathname: '/', search: '' };
      await act(async () => root.render(<Layout />));

      expect(mockEstablishServerSession).not.toHaveBeenCalled();
    });

    it('preserves the post-login destination and cached credentials that agree with the server', async () => {
      mockLocation = {
        pathname: '/user/login',
        search: '?invite_code=012345&redirect=%2Fs%2Fshared-resource',
      };
      mockReadSessionUser.mockResolvedValue('user-a');
      localStorage.setItem('token', 'stored-token');
      await act(async () => root.render(<Layout />));

      expect(mockNavigate).toHaveBeenCalledWith('/s/shared-resource', {
        replace: true,
      });
      expect(localStorage.getItem('token')).toBe('stored-token');
    });

    it('keeps the form available on verification failure without changing credentials', async () => {
      localStorage.setItem('token', 'stored-token');
      mockReadSessionUser.mockRejectedValue(new Error('offline'));
      await act(async () => root.render(<Layout />));

      expect(mockNavigate).not.toHaveBeenCalled();
      expect(mockEstablishServerSession).not.toHaveBeenCalled();
      expect(
        container.querySelector('[data-testid="route-outlet"]')
      ).not.toBeNull();
      expect(localStorage.getItem('uid')).toBe('user-a');
      expect(localStorage.getItem('token')).toBe('stored-token');
    });

    it('ignores verification after the visitor leaves the invite flow', async () => {
      let resolveSession: (uid: string) => void = () => undefined;
      mockReadSessionUser.mockImplementation(
        () =>
          new Promise(resolve => {
            resolveSession = resolve;
          })
      );
      await act(async () => root.render(<Layout />));
      const signal = mockReadSessionUser.mock.calls[0][0] as AbortSignal;
      expect(
        container.querySelector('[data-testid="route-outlet"]')
      ).toBeNull();

      mockLocation = { pathname: '/user/login', search: '' };
      await act(async () => root.render(<Layout />));
      await act(async () => resolveSession('user-b'));

      expect(signal.aborted).toBe(true);
      expect(localStorage.getItem('uid')).toBe('user-a');
      expect(mockNavigate).not.toHaveBeenCalled();
    });

    it('opens the invite form when another tab changes credentials during verification', async () => {
      let resolveSession: (uid: string) => void = () => undefined;
      mockReadSessionUser.mockImplementation(
        () =>
          new Promise(resolve => {
            resolveSession = resolve;
          })
      );
      await act(async () => root.render(<Layout />));
      const signal = mockReadSessionUser.mock.calls[0][0] as AbortSignal;
      const outlet = () =>
        container.querySelector('[data-testid="route-outlet"]');
      expect(outlet()).toBeNull();

      await act(async () => {
        localStorage.setItem('uid', 'user-b');
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: 'uid',
            oldValue: 'user-a',
            newValue: 'user-b',
          })
        );
      });
      expect(signal.aborted).toBe(true);
      expect(outlet()).not.toBeNull();

      await act(async () => resolveSession('user-a'));
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(localStorage.getItem('uid')).toBe('user-b');
    });

    it('opens the invite form after three seconds and ignores a late session', async () => {
      jest.useFakeTimers();
      try {
        let resolveSession: (uid: string) => void = () => undefined;
        mockReadSessionUser.mockImplementation(
          () =>
            new Promise(resolve => {
              resolveSession = resolve;
            })
        );
        await act(async () => root.render(<Layout />));
        const signal = mockReadSessionUser.mock.calls[0][0] as AbortSignal;
        const outlet = () =>
          container.querySelector('[data-testid="route-outlet"]');
        await act(async () => jest.advanceTimersByTime(2_999));
        expect(outlet()).toBeNull();
        await act(async () => jest.advanceTimersByTime(1));
        expect(signal.aborted).toBe(true);
        expect(outlet()).not.toBeNull();

        await act(async () => resolveSession('user-b'));
        expect(mockNavigate).not.toHaveBeenCalled();
        expect(localStorage.getItem('uid')).toBe('user-a');
      } finally {
        jest.useRealTimers();
      }
    });

    it('leaves a link invite callback to complete its own authentication', async () => {
      mockLocation = {
        pathname: '/user/auth/confirm/google',
        search: '?code=oauth-code',
      };
      sessionStorage.setItem('omnibox.inviteReferral.code', '012345');
      sessionStorage.setItem('omnibox.inviteReferral.source', 'link');
      await act(async () => root.render(<Layout />));

      expect(
        container.querySelector('[data-testid="route-outlet"]')
      ).not.toBeNull();
      expect(mockEstablishServerSession).not.toHaveBeenCalled();
      expect(mockReadSessionUser).not.toHaveBeenCalled();
      expect(mockHttpGet.mock.calls.map(([url]) => url)).toEqual(['/config']);
    });
  });

  describe('root redirect', () => {
    beforeEach(() => {
      mockLocation = { pathname: '/', search: '' };
      mockParams = {};
    });

    function namespaceResponse() {
      return [{ id: 'namespace-a' }, { id: 'namespace-b' }];
    }

    it('lands on the last visited namespace', async () => {
      localStorage.setItem('last_namespace_id', 'namespace-b');
      mockHttpGet.mockImplementation((url: string) => {
        if (url === '/config') return Promise.resolve({ commercial: false });
        if (url === 'namespaces') return Promise.resolve(namespaceResponse());
        return Promise.resolve([]);
      });

      await act(async () => root.render(<Layout />));

      expect(mockNavigate).toHaveBeenCalledWith('/namespace-b/chat', {
        replace: true,
      });
    });

    it('replaces the root with the gift page once for a new commercial user', async () => {
      markNewcomerGiftLanding('user-a');
      mockHttpGet.mockImplementation(async url =>
        url === '/config' ? { commercial: true } : namespaceResponse()
      );
      await act(async () => root.render(<Layout />));
      expect(mockNavigate).toHaveBeenCalledWith(
        '/namespace-a/invite-referral?entry=activation',
        { replace: true }
      );
      await act(async () => root.render(<Layout key="reopen" />));
      expect(mockNavigate).toHaveBeenCalledTimes(2);
      expect(mockNavigate).toHaveBeenLastCalledWith('/namespace-a/chat', {
        replace: true,
      });
    });

    it('keeps a pending invite referral entry', async () => {
      sessionStorage.setItem('omnibox.inviteReferral.landing', 'invite');
      mockHttpGet.mockImplementation((url: string) => {
        if (url === '/config') return Promise.resolve({ commercial: false });
        if (url === 'namespaces') return Promise.resolve(namespaceResponse());
        return Promise.resolve([]);
      });

      await act(async () => root.render(<Layout />));

      expect(mockNavigate).toHaveBeenCalledWith(
        '/namespace-a/invite-referral',
        { replace: true }
      );
    });

    it('uses the commercial namespace endpoint when configured', async () => {
      mockHttpGet.mockImplementation((url: string) => {
        if (url === '/config') return Promise.resolve({ commercial: true });
        if (url === 'pro-namespaces')
          return Promise.resolve(namespaceResponse());
        return Promise.resolve([]);
      });

      await act(async () => root.render(<Layout />));

      expect(mockHttpGet).toHaveBeenCalledWith('pro-namespaces');
      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith('/namespace-a/chat', {
        replace: true,
      });
    });

    it('falls back to welcome when namespaces cannot be loaded', async () => {
      mockHttpGet.mockImplementation((url: string) => {
        if (url === '/config') return Promise.resolve({ commercial: false });
        if (url === 'namespaces') return Promise.reject(new Error('offline'));
        return Promise.resolve([]);
      });

      await act(async () => root.render(<Layout />));

      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith('/welcome', { replace: true });
    });

    it('restores the signed-in user from the session cookie', async () => {
      localStorage.removeItem('uid');
      mockEstablishServerSession.mockResolvedValue('user-a');
      mockHttpGet.mockImplementation((url: string) => {
        if (url === '/config') return Promise.resolve({ commercial: false });
        if (url === 'namespaces') return Promise.resolve(namespaceResponse());
        return Promise.resolve([]);
      });

      await act(async () => root.render(<Layout />));

      expect(localStorage.getItem('uid')).toBe('user-a');
      expect(restoreProductAnalyticsUser).toHaveBeenCalledWith('user-a');
      expect(mockNavigate).toHaveBeenCalledWith('/namespace-a/chat', {
        replace: true,
      });
    });

    it('asks for login when the session cannot be restored', async () => {
      localStorage.removeItem('uid');
      mockEstablishServerSession.mockRejectedValue(new Error('unauthorized'));

      await act(async () => root.render(<Layout />));

      expect(mockNavigate).toHaveBeenCalledTimes(1);
      expect(mockNavigate.mock.calls[0][0]).toMatch(
        /^\/user\/login\?redirect=/
      );
    });

    it('ignores a session response that arrives after the account changed', async () => {
      localStorage.removeItem('uid');
      let resolveSession: (uid: string) => void = () => undefined;
      mockEstablishServerSession.mockReturnValue(
        new Promise<string>(resolve => {
          resolveSession = resolve;
        })
      );

      await act(async () => root.render(<Layout />));

      localStorage.setItem('uid', 'user-b');
      localStorage.setItem('token', 'token-b');
      await act(async () => {
        resolveSession('user-a');
      });

      expect(localStorage.getItem('uid')).toBe('user-b');
      expect(localStorage.getItem('token')).toBe('token-b');
      expect(restoreProductAnalyticsUser).not.toHaveBeenCalled();
    });

    it('ignores a session response after an auth storage change', async () => {
      localStorage.removeItem('uid');
      let resolveSession: (uid: string) => void = () => undefined;
      mockEstablishServerSession.mockReturnValue(
        new Promise<string>(resolve => {
          resolveSession = resolve;
        })
      );

      await act(async () => root.render(<Layout />));

      await act(async () => {
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: 'uid',
            oldValue: 'user-a',
            newValue: null,
          })
        );
      });
      await act(async () => {
        resolveSession('user-a');
      });

      expect(localStorage.getItem('uid')).toBeNull();
    });

    it('cancels the in-flight session refresh when this tab signs out', async () => {
      localStorage.removeItem('uid');
      localStorage.removeItem('token');
      let sessionSignal: AbortSignal | undefined;
      mockEstablishServerSession.mockImplementation((signal?: AbortSignal) => {
        sessionSignal = signal;
        return new Promise<string>(() => undefined);
      });

      await act(async () => root.render(<Layout />));
      expect(sessionSignal?.aborted).toBe(false);

      await act(async () => {
        removeGlobalCredential();
      });

      expect(sessionSignal?.aborted).toBe(true);
      expect(localStorage.getItem('uid')).toBeNull();
    });

    it('keeps the cookie cleared when a cancelled refresh resolves late', async () => {
      localStorage.removeItem('uid');
      localStorage.removeItem('token');
      document.cookie = 'token=stale; path=/';
      let deliverResponse: () => void = () => undefined;
      mockEstablishServerSession.mockImplementation((signal?: AbortSignal) => {
        return new Promise<string>((resolve, reject) => {
          deliverResponse = () => {
            // A browser drops the whole response, including its Set-Cookie
            // header, once the request has been aborted.
            if (signal?.aborted) {
              reject(new Error('canceled'));
              return;
            }
            document.cookie = 'token=refreshed; path=/';
            resolve('user-a');
          };
        });
      });

      await act(async () => root.render(<Layout />));
      await act(async () => {
        removeGlobalCredential();
      });
      await act(async () => {
        deliverResponse();
      });

      expect(document.cookie).not.toMatch(/token=(stale|refreshed)/);
      expect(localStorage.getItem('uid')).toBeNull();
    });
  });
});
