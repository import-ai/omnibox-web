/** @jest-environment jsdom */

import { http } from '@/lib/request';
import { removeGlobalCredential } from '@/page/user/util';

import {
  clearCredentialAndRequireLogin,
  closeWechatWindow,
  completePageError,
  completeWechatOaOnboarding,
  completionFailure,
  dropHandoffParam,
  hasStoredCredential,
  isHandoffRedeemed,
  isMiniProgramEnvironment,
  isUnauthorized,
  markHandoffRedeemed,
  MINI_PROGRAM_RETURN_PAGE_PATH,
  prepareMiniProgramReturn,
  prepareWechatCloseWindow,
  readCurrentHandoff,
  readHandoffFromHistory,
  readHandoffToken,
  readRecoverableHandoff,
  rebindWechatOaOnboarding,
  redeemWechatOaHandoff,
  redirectToLogin,
  rememberCurrentHandoff,
  restartWechatOaOnboarding,
  returnToWechatChat,
  storeHandoffToken,
  switchAccountToOnboarding,
  WECHAT_JSSDK_URL,
  wechatOaOnboardingRedirectTarget,
} from './wechatOaComplete';

jest.mock('@/lib/request', () => ({
  http: { get: jest.fn(), post: jest.fn() },
}));
jest.mock('@/page/user/util', () => ({
  removeGlobalCredential: jest.fn(),
}));

const get = jest.mocked(http.get);
const post = jest.mocked(http.post);
const originalLocation = window.location;

function setLocation(pathname: string, search = '') {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      pathname,
      search,
      href: `https://omnibox.pro${pathname}${search}`,
      origin: 'https://omnibox.pro',
      replace: jest.fn(),
    },
  });
}

describe('wechatOaComplete helpers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    delete (window as unknown as { wx?: unknown }).wx;
    setLocation('/user/auth/wechat-oa/complete', '?handoff=code-1&mp=1');
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
    delete (window as unknown as { wx?: unknown }).wx;
    delete (window as unknown as { __wxjs_environment?: string })
      .__wxjs_environment;
  });

  it('maps only the known error codes', () => {
    expect(completePageError('expired')).toBe('expired');
    expect(completePageError('not_wechat')).toBe('not_wechat');
    expect(completePageError('oauth_failed')).toBe('oauth_failed');
    expect(completePageError('identity_mismatch')).toBe('identity_mismatch');
    expect(completePageError('other')).toBeNull();
    expect(completePageError(null)).toBeNull();
  });

  it('treats only a stored token as a usable credential', () => {
    expect(hasStoredCredential()).toBe(false);
    localStorage.setItem('uid', 'user-1');
    expect(hasStoredCredential()).toBe(false);
    localStorage.setItem('token', 'token-1');
    expect(hasStoredCredential()).toBe(true);
  });

  it('redirects to login with the current page URL preserved', () => {
    setLocation(
      '/user/auth/wechat-oa/complete',
      '?handoff=code-1&mp=1&lng=zh-CN'
    );
    redirectToLogin();
    expect(window.location.replace).toHaveBeenCalledWith(
      `/user/login?redirect=${encodeURIComponent(
        '/user/auth/wechat-oa/complete?handoff=code-1&mp=1&lng=zh-CN'
      )}`
    );
  });

  it('clears the stale credential before redirecting to login', () => {
    clearCredentialAndRequireLogin();
    expect(removeGlobalCredential).toHaveBeenCalledTimes(1);
    expect(window.location.replace).toHaveBeenCalled();
  });

  it('posts the completion with the page owning auth failures', async () => {
    const result = {
      wechat: { status: 'linked' },
      assistant: { status: 'bound' },
    };
    post.mockResolvedValue(result);

    await expect(completeWechatOaOnboarding('token-1')).resolves.toEqual(
      result
    );

    expect(post).toHaveBeenCalledWith(
      '/wechat-oa/onboarding/complete',
      { token: 'token-1' },
      { skipAuthRedirect: true, mute: true }
    );
  });

  it('posts the rebind with only the session token', async () => {
    post.mockResolvedValue({ wechat: { status: 'linked' } });

    await rebindWechatOaOnboarding('token-1');

    expect(post).toHaveBeenCalledWith(
      '/wechat-oa/onboarding/rebind',
      { token: 'token-1' },
      { skipAuthRedirect: true, mute: true }
    );
  });

  it('redeems a handoff code for the session token', async () => {
    const result = {
      token: 'token-1',
      expires_at: '2026-12-02T01:00:00.000Z',
    };
    post.mockResolvedValue(result);

    await expect(redeemWechatOaHandoff('code-1')).resolves.toEqual(result);

    expect(post).toHaveBeenCalledWith(
      '/wechat-oa/onboarding/handoff/redeem',
      { code: 'code-1' },
      { skipAuthRedirect: true, mute: true }
    );
  });

  it('remembers the session token under its handoff code', () => {
    expect(readHandoffToken('code-1')).toBeNull();
    expect(isHandoffRedeemed('code-1')).toBe(false);

    storeHandoffToken('code-1', 'token-1');
    markHandoffRedeemed('code-1');

    expect(readHandoffToken('code-1')).toBe('token-1');
    expect(readHandoffToken('code-2')).toBeNull();
    expect(isHandoffRedeemed('code-1')).toBe(true);
    expect(isHandoffRedeemed('code-2')).toBe(false);
  });

  it.each([
    [400, 'wechat_oa_onboarding_invalid', 'expired'],
    [403, 'wechat_oa_onboarding_unverified', 'unverified'],
    [409, 'wechat_oa_onboarding_account_changed', 'account_changed'],
    [500, 'SOMETHING_ELSE', 'unavailable'],
    [undefined, undefined, 'unavailable'],
  ])('maps status %s / code %s to %s', (status, code, expected) => {
    const error = status
      ? { response: { status, data: code ? { code } : {} } }
      : new Error('network');
    expect(completionFailure(error)).toBe(expected);
  });

  it('recognizes a 401', () => {
    expect(isUnauthorized({ response: { status: 401 } })).toBe(true);
    expect(isUnauthorized({ response: { status: 403 } })).toBe(false);
    expect(isUnauthorized(new Error('network'))).toBe(false);
  });

  it.each([
    [
      '/user/auth/wechat-oa/complete?handoff=code-1',
      '/user/auth/wechat-oa/complete?handoff=code-1',
    ],
    [
      'https://omnibox.pro/user/auth/wechat-oa/complete?handoff=code-1',
      '/user/auth/wechat-oa/complete?handoff=code-1',
    ],
  ])('honors the onboarding completion redirect %s', (redirect, expected) => {
    expect(wechatOaOnboardingRedirectTarget(redirect)).toBe(expected);
  });

  it.each([
    null,
    '',
    '/',
    '/user/login',
    '//evil.test/user/auth/wechat-oa/complete',
    'https://evil.test/user/auth/wechat-oa/complete',
    '/user/auth/wechat-oa/complete/extra',
  ])('rejects a non-onboarding redirect %s', redirect => {
    expect(wechatOaOnboardingRedirectTarget(redirect)).toBeNull();
  });

  it('configures the JS-SDK with the signature', async () => {
    const wx = { config: jest.fn(), closeWindow: jest.fn() };
    (window as unknown as { wx: typeof wx }).wx = wx;
    get.mockResolvedValue({
      app_id: 'wx-app',
      nonce_str: 'nonce-1',
      signature: 'hash',
      timestamp: 123,
    });

    await expect(prepareWechatCloseWindow()).resolves.toBe(true);

    expect(get).toHaveBeenCalledWith('/wechat/js-sdk/signature', {
      params: {
        url: 'https://omnibox.pro/user/auth/wechat-oa/complete?mp=1',
      },
      mute: true,
    });
    expect(wx.config).toHaveBeenCalledWith({
      debug: false,
      appId: 'wx-app',
      timestamp: 123,
      nonceStr: 'nonce-1',
      signature: 'hash',
      jsApiList: ['closeWindow'],
    });
  });

  it('falls back to the manual hint when the signature fails', async () => {
    const wx = { config: jest.fn(), closeWindow: jest.fn() };
    (window as unknown as { wx: typeof wx }).wx = wx;
    get.mockRejectedValue(new Error('signature unavailable'));

    await expect(prepareWechatCloseWindow()).resolves.toBe(false);
    expect(wx.config).not.toHaveBeenCalled();
  });

  it('closes the WebView when the JS-SDK is ready', () => {
    const wx = { config: jest.fn(), closeWindow: jest.fn() };
    (window as unknown as { wx: typeof wx }).wx = wx;

    expect(closeWechatWindow()).toBe(true);
    expect(wx.closeWindow).toHaveBeenCalledTimes(1);
    delete (window as unknown as { wx?: unknown }).wx;
    expect(closeWechatWindow()).toBe(false);
  });

  it('prepares the mini program bridge without requesting a signature', async () => {
    const redirectTo = jest.fn();
    (window as unknown as { wx: unknown }).wx = {
      config: jest.fn(),
      closeWindow: jest.fn(),
      miniProgram: { redirectTo },
    };

    await expect(prepareMiniProgramReturn()).resolves.toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  it('reports no mini program bridge when redirectTo is missing', async () => {
    (window as unknown as { wx: unknown }).wx = {
      config: jest.fn(),
      closeWindow: jest.fn(),
    };

    await expect(prepareMiniProgramReturn()).resolves.toBe(false);
  });

  it('redirects the mini program to the native return page', async () => {
    const wx = {
      config: jest.fn(),
      closeWindow: jest.fn(),
      miniProgram: { redirectTo: jest.fn() },
    };
    (window as unknown as { wx: typeof wx }).wx = wx;

    await expect(returnToWechatChat()).resolves.toBe(true);
    expect(wx.miniProgram.redirectTo).toHaveBeenCalledWith({
      url: MINI_PROGRAM_RETURN_PAGE_PATH,
    });
    expect(wx.miniProgram.redirectTo).toHaveBeenCalledWith({
      url: '/pages/return/index',
    });
    expect(wx.closeWindow).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('returns false without closing when the mini program bridge is missing', async () => {
    const wx = { config: jest.fn(), closeWindow: jest.fn() };
    (window as unknown as { wx: typeof wx }).wx = wx;

    await expect(returnToWechatChat()).resolves.toBe(false);
    expect(wx.closeWindow).not.toHaveBeenCalled();
  });

  it('returns false without closing when the redirect throws', async () => {
    const wx = {
      config: jest.fn(),
      closeWindow: jest.fn(),
      miniProgram: {
        redirectTo: jest.fn(() => {
          throw new Error('page missing');
        }),
      },
    };
    (window as unknown as { wx: typeof wx }).wx = wx;

    await expect(returnToWechatChat()).resolves.toBe(false);
    expect(wx.closeWindow).not.toHaveBeenCalled();
  });

  it('resolves false when the jweixin script fails to load', async () => {
    const appendSpy = jest.spyOn(document.head, 'appendChild');
    const pending = prepareMiniProgramReturn();
    const script = appendSpy.mock.calls[
      appendSpy.mock.calls.length - 1
    ][0] as HTMLScriptElement;
    expect(script.src).toBe(WECHAT_JSSDK_URL);
    script.onerror?.(new Event('error'));
    await expect(pending).resolves.toBe(false);
    script.remove();
    appendSpy.mockRestore();
  });

  it('returns false when jweixin cannot be loaded for the return redirect', async () => {
    const appendSpy = jest.spyOn(document.head, 'appendChild');
    const pending = returnToWechatChat();
    const script = appendSpy.mock.calls[
      appendSpy.mock.calls.length - 1
    ][0] as HTMLScriptElement;
    script.onerror?.(new Event('error'));
    await expect(pending).resolves.toBe(false);
    script.remove();
    appendSpy.mockRestore();
  });

  it('clears the cached jweixin load promise after a failure so a retry reloads', async () => {
    const appendSpy = jest.spyOn(document.head, 'appendChild');
    const first = prepareMiniProgramReturn();
    const firstScript = appendSpy.mock.calls[
      appendSpy.mock.calls.length - 1
    ][0] as HTMLScriptElement;
    firstScript.onerror?.(new Event('error'));
    await expect(first).resolves.toBe(false);

    const second = prepareMiniProgramReturn();
    const secondScript = appendSpy.mock.calls[
      appendSpy.mock.calls.length - 1
    ][0] as HTMLScriptElement;
    expect(secondScript).not.toBe(firstScript);
    secondScript.onerror?.(new Event('error'));
    await expect(second).resolves.toBe(false);

    firstScript.remove();
    secondScript.remove();
    appendSpy.mockRestore();
  });
});

describe('handoff URL cleanup', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('drops only the handoff parameter and keeps the code in history state', () => {
    window.history.replaceState(
      { usr: { path: '/user/auth/wechat-oa/complete' }, key: 'key-1', idx: 2 },
      '',
      '/user/auth/wechat-oa/complete?handoff=code-1&mp=1&lng=zh-CN'
    );

    dropHandoffParam('code-1');

    expect(window.location.pathname).toBe('/user/auth/wechat-oa/complete');
    const params = new URLSearchParams(window.location.search);
    expect(params.get('handoff')).toBeNull();
    expect(params.get('mp')).toBe('1');
    expect(params.get('lng')).toBe('zh-CN');
    expect(window.history.state).toEqual({
      usr: { path: '/user/auth/wechat-oa/complete' },
      key: 'key-1',
      idx: 2,
      wechatOaHandoff: 'code-1',
    });
    expect(readHandoffFromHistory()).toBe('code-1');
  });

  it('leaves a URL without a handoff parameter alone', () => {
    window.history.replaceState(
      { wechatOaHandoff: 'code-1' },
      '',
      '/user/auth/wechat-oa/complete?mp=1&lng=zh-CN'
    );

    dropHandoffParam('code-1');

    expect(window.location.search).toBe('?mp=1&lng=zh-CN');
    expect(readHandoffFromHistory()).toBe('code-1');
  });

  it('only reads a plausible handoff code from the history state', () => {
    expect(readHandoffFromHistory()).toBeNull();

    window.history.replaceState({ wechatOaHandoff: 42 }, '', '/');
    expect(readHandoffFromHistory()).toBeNull();

    window.history.replaceState({ wechatOaHandoff: '' }, '', '/');
    expect(readHandoffFromHistory()).toBeNull();

    window.history.replaceState({ wechatOaHandoff: 'x'.repeat(129) }, '', '/');
    expect(readHandoffFromHistory()).toBeNull();

    window.history.replaceState({ wechatOaHandoff: 'x'.repeat(128) }, '', '/');
    expect(readHandoffFromHistory()).toBe('x'.repeat(128));
  });
});

describe('current handoff pointer', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('round-trips the current code with the shared length validation', () => {
    expect(readCurrentHandoff()).toBeNull();

    rememberCurrentHandoff('code-1');
    expect(readCurrentHandoff()).toBe('code-1');
    rememberCurrentHandoff('code-2');
    expect(readCurrentHandoff()).toBe('code-2');

    sessionStorage.setItem('wechat_oa_handoff_current', '');
    expect(readCurrentHandoff()).toBeNull();

    sessionStorage.setItem('wechat_oa_handoff_current', 'x'.repeat(129));
    expect(readCurrentHandoff()).toBeNull();

    sessionStorage.setItem('wechat_oa_handoff_current', 'x'.repeat(128));
    expect(readCurrentHandoff()).toBe('x'.repeat(128));
  });

  it('recovers only a code whose session token is cached', () => {
    rememberCurrentHandoff('code-1');
    expect(readRecoverableHandoff()).toBeNull();

    // A consumed code without its token is not redeemed again just to fail.
    markHandoffRedeemed('code-1');
    expect(readRecoverableHandoff()).toBeNull();

    storeHandoffToken('code-1', 'token-1');
    expect(readRecoverableHandoff()).toBe('code-1');

    sessionStorage.removeItem('wechat_oa_handoff:code-1');
    expect(readRecoverableHandoff()).toBeNull();
    expect(readCurrentHandoff()).toBe('code-1');
  });
});

describe('account switching', () => {
  it('posts the restart request with the session token', async () => {
    post.mockResolvedValue({
      token: 'next',
      expires_at: '2026-12-02T01:00:00.000Z',
      handoff: 'code-2',
    });

    await expect(restartWechatOaOnboarding('token-1')).resolves.toEqual({
      token: 'next',
      expires_at: '2026-12-02T01:00:00.000Z',
      handoff: 'code-2',
    });
    expect(post).toHaveBeenCalledWith(
      '/wechat-oa/onboarding/restart',
      { token: 'token-1' },
      { skipAuthRedirect: true, mute: true }
    );
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
    delete (window as unknown as { __wxjs_environment?: string })
      .__wxjs_environment;
  });

  it('clears the credential and redirects the switch with the new handoff', () => {
    setLocation(
      '/user/auth/wechat-oa/complete',
      '?handoff=old-code&mp=1&lng=zh-CN'
    );
    sessionStorage.clear();

    switchAccountToOnboarding('new-token', 'new-code');

    expect(removeGlobalCredential).toHaveBeenCalled();
    expect(readHandoffToken('new-code')).toBe('new-token');
    expect(readCurrentHandoff()).toBe('new-code');
    expect(window.location.href).toBe(
      `/user/login?redirect=${encodeURIComponent(
        '/user/auth/wechat-oa/complete?handoff=new-code&mp=1&lng=zh-CN'
      )}`
    );
  });

  it('keeps mp=1 in the mini program web-view environment', () => {
    (window as unknown as { __wxjs_environment?: string }).__wxjs_environment =
      'miniprogram';
    setLocation('/user/auth/wechat-oa/complete', '?handoff=old-code');
    sessionStorage.clear();

    switchAccountToOnboarding('new-token', 'new-code');

    expect(window.location.href).toBe(
      `/user/login?redirect=${encodeURIComponent(
        '/user/auth/wechat-oa/complete?handoff=new-code&mp=1'
      )}`
    );
  });

  it('omits mp=1 when the completion page is not in a mini program', () => {
    setLocation('/user/auth/wechat-oa/complete', '?handoff=old-code&lng=zh-CN');
    sessionStorage.clear();

    switchAccountToOnboarding('new-token', 'new-code');

    expect(window.location.href).toBe(
      `/user/login?redirect=${encodeURIComponent(
        '/user/auth/wechat-oa/complete?handoff=new-code&lng=zh-CN'
      )}`
    );
  });
});

describe('isMiniProgramEnvironment', () => {
  const userAgent = navigator.userAgent;

  afterEach(() => {
    delete (window as unknown as { __wxjs_environment?: string })
      .__wxjs_environment;
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: userAgent,
    });
  });

  it('detects the mini program web-view from the JS environment', () => {
    (window as unknown as { __wxjs_environment?: string }).__wxjs_environment =
      'miniprogram';

    expect(isMiniProgramEnvironment()).toBe(true);
  });

  it('detects the mini program web-view from the user agent', () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 MicroMessenger/8.0 miniProgram',
    });

    expect(isMiniProgramEnvironment()).toBe(true);
  });

  it('is false in a normal WeChat browser', () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 MicroMessenger/8.0',
    });

    expect(isMiniProgramEnvironment()).toBe(false);
  });
});
