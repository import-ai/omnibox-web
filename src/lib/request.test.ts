/** @jest-environment jsdom */
import { toast } from 'sonner';

import { removeGlobalCredential } from '@/page/user/util';

import { currentClickId, installButtonTracking } from './buttonInteraction';
import request, { http, type RequestConfig } from './request';

jest.mock('lodash-es', () => ({
  isUndefined: (value: unknown) => value === undefined,
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('i18next', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));
jest.mock('@/const', () => ({ API_BASE_URL: '/api/v1' }));
jest.mock('@/page/user/util', () => ({ removeGlobalCredential: jest.fn() }));
jest.mock('@/lib/detectLanguage', () => ({
  detectBrowserLanguage: () => 'en',
}));

const originalLocation = window.location;
const oauth =
  'https://test.omnibox.pro/oauth/authorize?client_id=omnibox-desktop&state=state&code_challenge=challenge';

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { pathname: '/oauth/authorize', href: oauth },
  });
});
afterEach(() => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: originalLocation,
  });
  jest.useRealTimers();
});

async function rejectRequest(
  url: string,
  status: number,
  code?: string,
  config: RequestConfig = {}
) {
  await expect(
    request.post(
      url,
      {},
      {
        ...config,
        adapter: async config =>
          Promise.reject({
            status,
            response: { status, data: { code, message: 'Rejected' } },
            config,
          }),
      }
    )
  ).rejects.toBeDefined();
}

it.each([
  ['/oauth/authorize/context', undefined],
  ['/oauth/authorize', undefined],
  ['/oauth/authorize/context', 'TOKEN_EXPIRED'],
  ['/oauth/authorize', 'INVALID_TOKEN'],
])(
  'preserves OAuth continuation after %s rejects authentication (%s)',
  async (url, code) => {
    await rejectRequest(url, 401, code);
    // The page may navigate before the interceptor's delayed redirect runs.
    window.location.href = '/user/login';
    jest.runAllTimers();
    const target = new URL(window.location.href, 'https://test.omnibox.pro');
    expect(target.pathname).toBe('/user/login');
    expect(target.searchParams.get('redirect')).toBe(oauth);
    expect(removeGlobalCredential).toHaveBeenCalled();
  }
);

it('leaves non-authentication errors on the authorization page', async () => {
  await rejectRequest('/oauth/authorize', 500);
  jest.runAllTimers();
  expect(window.location.href).toBe(oauth);
  expect(removeGlobalCredential).not.toHaveBeenCalled();
});

it('preserves existing ordinary-page invalid-token navigation', async () => {
  Object.assign(window.location, {
    pathname: '/space/chat',
    href: 'https://test.omnibox.pro/space/chat',
  });
  await rejectRequest('/namespaces', 401, 'INVALID_TOKEN');
  jest.runAllTimers();
  expect(window.location.href).toBe('/user/login');
});

it.each(['INVALID_TOKEN', 'TOKEN_EXPIRED'])(
  'keeps a newer login when the previous token returns %s',
  async code => {
    localStorage.setItem('token', 'previous');
    try {
      const result = http.put(
        '/feedback',
        {},
        {
          mute: true,
          adapter: async config => {
            localStorage.setItem('token', 'current');
            throw {
              config,
              status: 401,
              response: { status: 401, data: { code } },
            };
          },
        }
      );
      await expect(result).rejects.toMatchObject({ status: 401 });
      jest.runAllTimers();
      expect(removeGlobalCredential).not.toHaveBeenCalled();
      expect(window.location.href).toBe(oauth);

      await rejectRequest('/feedback', 401, code, { mute: true });
      expect(removeGlobalCredential).toHaveBeenCalled();
    } finally {
      localStorage.removeItem('token');
    }
  }
);

it('lets the caller handle an auth error on a public page', async () => {
  Object.assign(window.location, {
    pathname: '/s/share-1',
    href: 'https://test.omnibox.pro/s/share-1',
  });

  await rejectRequest('/auth/session', 401, 'INVALID_TOKEN', {
    mute: true,
    skipAuthRedirect: true,
  });
  jest.runAllTimers();

  expect(window.location.href).toBe('https://test.omnibox.pro/s/share-1');
  expect(removeGlobalCredential).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

it('leaves the mini-program handoff in control when an old request returns 401', async () => {
  const handoff = 'https://test.omnibox.pro/user/auth/miniprogram';
  Object.assign(window.location, {
    pathname: '/user/auth/miniprogram',
    href: handoff,
  });
  await rejectRequest('/user/option/list', 401, 'TOKEN_EXPIRED');
  jest.runAllTimers();
  expect(window.location.href).toBe(handoff);
  expect(removeGlobalCredential).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

it('does not run a scheduled login redirect after entering the mini-program handoff', async () => {
  const handoff = 'https://test.omnibox.pro/user/auth/miniprogram';
  Object.assign(window.location, {
    pathname: '/space/chat',
    href: 'https://test.omnibox.pro/space/chat',
  });
  await rejectRequest('/user/option/list', 401);
  Object.assign(window.location, {
    pathname: '/user/auth/miniprogram',
    href: handoff,
  });
  jest.runAllTimers();
  expect(window.location.href).toBe(handoff);
});

describe('muteWhen', () => {
  beforeEach(() => {
    Object.assign(window.location, {
      pathname: '/user/login',
      href: 'https://test.omnibox.pro/user/login',
    });
  });

  it('skips the toast when the predicate matches the error', async () => {
    const muteWhen = jest.fn().mockReturnValue(true);
    await rejectRequest('/auth/send-otp', 403, undefined, { muteWhen });
    expect(muteWhen).toHaveBeenCalledWith(
      expect.objectContaining({ status: 403 })
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('still toasts when the predicate does not match', async () => {
    await rejectRequest('/auth/send-otp', 429, 'too_many_requests', {
      muteWhen: () => false,
    });
    expect(toast.error).toHaveBeenCalledWith('Rejected', expect.anything());
  });

  it('keeps handling expired tokens when the toast is muted', async () => {
    await rejectRequest('/auth/send-otp', 401, 'TOKEN_EXPIRED', {
      muteWhen: () => true,
    });
    jest.runAllTimers();
    expect(toast.error).not.toHaveBeenCalled();
    expect(removeGlobalCredential).toHaveBeenCalled();
    // The login page owns its navigation; the interceptor must not reload it.
    expect(window.location.href).toBe('https://test.omnibox.pro/user/login');
  });
});

it.each([
  ['ECONNABORTED', undefined, 'request.timeout'],
  ['ETIMEDOUT', undefined, 'request.timeout'],
  ['ERR_NETWORK', undefined, 'request.network_error'],
  ['ERR_BAD_RESPONSE', 502, 'request.unknown_error'],
  ['ERR_BAD_RESPONSE', 500, 'request.internal_server_error'],
])('explains a %s failure (status %s) with %s', async (code, status, text) => {
  await expect(
    request.post(
      '/namespaces',
      {},
      {
        adapter: async config =>
          Promise.reject({
            code,
            status,
            response: status ? { status, data: '' } : undefined,
            config,
          }),
      }
    )
  ).rejects.toBeDefined();
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith(text, { position: 'bottom-right' });
});

describe('onboarding auth paths', () => {
  it.each([
    '/user/login',
    '/user/sign-up',
    '/user/verify-otp',
    '/user/auth/wechat-oa/complete',
  ])(
    'clears the credential but leaves %s in control of its own navigation',
    async pathname => {
      const href = `https://test.omnibox.pro${pathname}?lng=zh-CN&from=wechat-mp`;
      Object.assign(window.location, { pathname, href });
      await rejectRequest('/user/option/list', 401, 'INVALID_TOKEN');
      jest.runAllTimers();
      expect(removeGlobalCredential).toHaveBeenCalled();
      expect(window.location.href).toBe(href);
    }
  );
});

it('keeps the original click on a delayed request without tagging unrelated traffic', async () => {
  const capture = jest
    .fn()
    .mockReturnValueOnce('first')
    .mockReturnValueOnce('second');
  installButtonTracking(() => ({ button_id: 'send' }), capture);
  const adapter: RequestConfig['adapter'] = async config => ({
    config,
    status: 200,
    statusText: 'OK',
    headers: {},
    data: config.headers.get('x-posthog-event-id') ?? null,
  });
  const requests: Promise<unknown>[] = [];
  const button = document.createElement('button');
  button.dataset.productButton = 'send';
  document.body.append(button);
  let first: string | undefined;
  try {
    button.onclick = () => {
      first = currentClickId();
      requests.push(
        http.get('/first', { adapter }),
        http.post('/first', {}, { adapter })
      );
    };
    button.click();
    await Promise.resolve();
    button.onclick = () => {
      requests.push(
        http.get('/second', { adapter }),
        http.post('/retry', {}, { adapter, posthogEventId: first }),
        http.post(
          '/retry-without-id',
          {},
          { adapter, posthogEventId: undefined }
        ),
        http.get('/next', { adapter, posthogEventId: 'scroll' }),
        http.get('/external', {
          baseURL: 'https://outside.example',
          headers: { 'X-PostHog-Event-Id': 'private' },
          adapter,
        }),
        http.get('/trace', { adapter }),
        http.get('https://outside.example/test', {
          adapter,
          posthogEventId: first,
        })
      );
    };
    button.click();
    requests.push(http.get('/poll', { adapter }));
    jest.runOnlyPendingTimers();
    await expect(Promise.all(requests)).resolves.toEqual([
      'first',
      'first',
      'second',
      'first',
      null,
      'scroll',
      null,
      null,
      null,
      null,
    ]);
    expect(capture).toHaveBeenCalledTimes(2);
  } finally {
    button.remove();
  }
});
