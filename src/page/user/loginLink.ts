export const PRICING_PATH = '/zh-cn/pricing';
export const OAUTH_STATE_KEY = 'wechat_oa_login_state';
export const OAUTH_DELIVERY_KEY = 'wechat_oa_login_delivery';
export const LOGIN_REDIRECT_KEY = 'wechat_oa_login_redirect';

/** The one post-login target that may survive the WeChat OAuth roundtrip. */
export const REMINDER_REDIRECT_PATTERN =
  /^\/user\/reminder\/[A-Za-z0-9_-]{32}$/;

export function isReminderRedirect(value: unknown): value is string {
  return typeof value === 'string' && REMINDER_REDIRECT_PATTERN.test(value);
}

/**
 * Save the link page's whitelisted `redirect` query before leaving for
 * WeChat; the OAuth callback returns without it.
 */
export function saveLoginRedirect() {
  let target: string | null = null;
  try {
    const value = new URLSearchParams(window.location.search).get('redirect');
    if (isReminderRedirect(value)) target = value;
  } catch {
    target = null;
  }
  try {
    if (target) window.sessionStorage.setItem(LOGIN_REDIRECT_KEY, target);
    else window.sessionStorage.removeItem(LOGIN_REDIRECT_KEY);
  } catch {
    // Without storage the login falls back to the backend's safe redirect.
  }
}

/** The saved target, consumed once so a later login does not reuse it. */
export function takeLoginRedirect(): string | null {
  try {
    const saved = window.sessionStorage.getItem(LOGIN_REDIRECT_KEY);
    window.sessionStorage.removeItem(LOGIN_REDIRECT_KEY);
    return isReminderRedirect(saved) ? saved : null;
  } catch {
    return null;
  }
}

export type LoginLinkFailure =
  'not_wechat' | 'not_bound' | 'not_owner' | 'too_frequent' | 'failed';

export interface OAuthCallback {
  code: string;
  state: string;
  /** Whether `state` is the one this tab saved before leaving for WeChat. */
  valid: boolean;
}

/** Only a same-origin path, never another host. */
export function safeRedirect(redirect: unknown): string {
  return typeof redirect === 'string' &&
    redirect.startsWith('/') &&
    !redirect.startsWith('//')
    ? redirect
    : PRICING_PATH;
}

/** WeChat itself; WeCom also says MicroMessenger but cannot run the OAuth. */
export function isWechatBrowser(userAgent: string): boolean {
  return /MicroMessenger/i.test(userAgent) && !/wxwork/i.test(userAgent);
}

export function saveOAuthState(state: string) {
  try {
    window.sessionStorage.setItem(OAUTH_STATE_KEY, state);
  } catch {
    // Without storage the callback cannot match and shows the failure.
  }
}

/**
 * Reads an optional signed expiry-card `delivery` token from the first-open
 * URL, strips it from the address bar, and stores it across the WeChat OAuth
 * round-trip (clearing any stale value when absent).
 */
export function captureDeliveryTokenFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const delivery = params.get('delivery')?.trim() ?? '';
  if (params.has('delivery')) {
    params.delete('delivery');
    const search = params.toString();
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${search ? `?${search}` : ''}`
    );
  }
  try {
    if (delivery) {
      window.sessionStorage.setItem(OAUTH_DELIVERY_KEY, delivery);
    } else {
      window.sessionStorage.removeItem(OAUTH_DELIVERY_KEY);
    }
  } catch {
    // Attribution is optional; login must continue without sessionStorage.
  }
}

export function takeSavedDeliveryToken(): string | null {
  try {
    const saved = window.sessionStorage.getItem(OAUTH_DELIVERY_KEY);
    window.sessionStorage.removeItem(OAUTH_DELIVERY_KEY);
    return saved?.trim() || null;
  } catch {
    return null;
  }
}

function takeSavedOAuthState(): string | null {
  try {
    const saved = window.sessionStorage.getItem(OAUTH_STATE_KEY);
    window.sessionStorage.removeItem(OAUTH_STATE_KEY);
    return saved;
  } catch {
    return null;
  }
}

/**
 * Reads the `?code=&state=` WeChat redirects back with, removes them from the
 * address bar and drops the saved state, so a callback is handled once.
 * Returns null on a first open, which still has to go to WeChat.
 */
export function takeOAuthCallback(): OAuthCallback | null {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('code') && !params.has('state')) return null;
  const code = params.get('code') ?? '';
  const state = params.get('state') ?? '';
  params.delete('code');
  params.delete('state');
  const search = params.toString();
  window.history.replaceState(
    window.history.state,
    '',
    `${window.location.pathname}${search ? `?${search}` : ''}`
  );
  const saved = takeSavedOAuthState();
  return { code, state, valid: !!code && !!state && saved === state };
}

export function failureKind(error: unknown): LoginLinkFailure {
  const response = (
    error as { response?: { status?: unknown; data?: { code?: unknown } } }
  )?.response;
  if (response?.status === 429) return 'too_frequent';
  const code = response?.data?.code;
  switch (typeof code === 'string' ? code.toLowerCase() : '') {
    case 'wechat_oa_not_bound':
      return 'not_bound';
    case 'wechat_oa_not_owner':
      return 'not_owner';
    default:
      return 'failed';
  }
}

export function leaveTo(url: string) {
  window.location.replace(url);
}
