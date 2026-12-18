import { http } from '@/lib/request';

import { removeGlobalCredential } from './util';
export {
  WECHAT_OA_COMPLETE_PATH,
  wechatOaOnboardingRedirectTarget,
} from './wechatOaPaths';
export const WECHAT_JSSDK_URL =
  'https://res.wx.qq.com/open/js/jweixin-1.6.0.js';

export type WechatOaCompleteError =
  'expired' | 'not_wechat' | 'oauth_failed' | 'identity_mismatch';

const WECHAT_OA_COMPLETE_ERRORS: WechatOaCompleteError[] = [
  'expired',
  'not_wechat',
  'oauth_failed',
  'identity_mismatch',
];

/** Failures of the completion POST itself, mapped from its status/code. */
export type WechatOaCompletionFailure =
  | 'expired'
  | 'unverified'
  | 'account_changed'
  | 'unavailable'
  | 'identity_mismatch';

export interface WechatOaCompleteResult {
  wechat: {
    status: 'linked' | 'conflict_wechat' | 'conflict_account' | 'unverified';
  };
  assistant: {
    status: 'bound' | 'select' | 'create' | 'blocked' | 'paused';
    namespace_name?: string;
    reason?: 'openid_bound_elsewhere' | null;
  };
  created_personal_space?: boolean;
  expires_at?: string;
}

export interface WechatOaRedeemResult {
  token: string;
  expires_at: string;
}

export interface WechatOaRestartResult {
  token: string;
  expires_at: string;
  handoff: string;
}

const HANDOFF_STORAGE_PREFIX = 'wechat_oa_handoff:';
const HANDOFF_REDEEMED_PREFIX = 'wechat_oa_handoff_redeemed:';

export const MINI_PROGRAM_RETURN_PAGE_PATH = '/pages/return/index';

interface WechatJssdk {
  config: (options: Record<string, unknown>) => void;
  closeWindow: () => void;
  miniProgram?: {
    redirectTo?: (options: { url: string }) => void;
  };
}

interface WechatJssdkSignature {
  app_id?: string;
  appId?: string;
  nonce_str?: string;
  nonceStr?: string;
  signature: string;
  timestamp: number;
}

export function completePageError(
  value: string | null
): WechatOaCompleteError | null {
  return WECHAT_OA_COMPLETE_ERRORS.includes(value as WechatOaCompleteError)
    ? (value as WechatOaCompleteError)
    : null;
}

export function hasStoredCredential(): boolean {
  return Boolean(localStorage.getItem('token'));
}

function currentPagePath(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/** Hard navigation: the page owns it, so the global 401 handler is disabled. */
export function redirectToLogin(): void {
  window.location.replace(
    `/user/login?redirect=${encodeURIComponent(currentPagePath())}`
  );
}

/**
 * A stale `uid` alone makes the login page bounce back, so clear both the
 * uid and the token (and the token cookie) before sending the user to login.
 */
export function clearCredentialAndRequireLogin(): void {
  removeGlobalCredential();
  redirectToLogin();
}

/**
 * The one-time handoff code in the completion URL maps to a session token.
 * The token is remembered per code so a reload, or the return from the login
 * page, never has to redeem (and consume) the code a second time.
 */
export function readHandoffToken(code: string): string | null {
  try {
    return sessionStorage.getItem(`${HANDOFF_STORAGE_PREFIX}${code}`);
  } catch {
    return null;
  }
}

export function storeHandoffToken(code: string, token: string): void {
  try {
    sessionStorage.setItem(`${HANDOFF_STORAGE_PREFIX}${code}`, token);
  } catch {
    // Restricted web-views can block sessionStorage; the in-memory token
    // still carries this page load.
  }
}

/**
 * A code is redeemed once even when its token was cached beforehand (the
 * switch-account flow stores the fresh session token before the login
 * redirect). Skipping the redeem would leave the code live for the session
 * TTL after it has left the address bar.
 */
export function markHandoffRedeemed(code: string): void {
  try {
    sessionStorage.setItem(`${HANDOFF_REDEEMED_PREFIX}${code}`, '1');
  } catch {
    // Without the mark the page redeems again on the next load; the server
    // rejects the consumed code, and the cached-token fallback still runs.
  }
}

export function isHandoffRedeemed(code: string): boolean {
  try {
    return sessionStorage.getItem(`${HANDOFF_REDEEMED_PREFIX}${code}`) === '1';
  } catch {
    return false;
  }
}

/** The handoff code's DTO cap on the server. */
export const MAX_HANDOFF_LENGTH = 128;
const HISTORY_HANDOFF_KEY = 'wechatOaHandoff';
const HANDOFF_CURRENT_KEY = 'wechat_oa_handoff_current';

/**
 * The code the page dropped from the address bar, kept in this tab's history
 * state so a refresh can still find the session token it cached.
 */
export function readHandoffFromHistory(): string | null {
  const value = (
    window.history.state as { [HISTORY_HANDOFF_KEY]?: unknown } | null
  )?.[HISTORY_HANDOFF_KEY];
  if (typeof value !== 'string' || value.length === 0) return null;
  return value.length <= MAX_HANDOFF_LENGTH ? value : null;
}

/**
 * The code this tab's completion page is working on. The login round-trip
 * replaces the history entry and the completion URL may have dropped the code
 * already, so this per-tab pointer is the only place it survives; the next
 * code overwrites it and it is never cleared while the tab lives.
 */
export function rememberCurrentHandoff(code: string): void {
  try {
    sessionStorage.setItem(HANDOFF_CURRENT_KEY, code);
  } catch {
    // Restricted web-views can block sessionStorage; the URL and the history
    // state still carry the code for this load.
  }
}

/** The per-tab pointer, validated like the history-state reader. */
export function readCurrentHandoff(): string | null {
  try {
    const value = sessionStorage.getItem(HANDOFF_CURRENT_KEY);
    if (!value || value.length > MAX_HANDOFF_LENGTH) return null;
    return value;
  } catch {
    return null;
  }
}

/**
 * The pointer only recovers a code whose session token is cached. An
 * abandoned, never-redeemed code from an earlier load is therefore never
 * consumed by accident, and a consumed code whose token is gone is not
 * redeemed again just to show the expired copy.
 */
export function readRecoverableHandoff(): string | null {
  const code = readCurrentHandoff();
  if (!code) return null;
  return readHandoffToken(code) ? code : null;
}

/**
 * Drops the used one-time code from the address bar. The code stays in this
 * tab's history state (not the URL, so logs and Referers never see it) so a
 * refresh resolves the cached session token instead of showing the expired
 * copy.
 */
export function dropHandoffParam(handoff: string): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('handoff')) return;
  url.searchParams.delete('handoff');
  window.history.replaceState(
    { ...(window.history.state ?? {}), [HISTORY_HANDOFF_KEY]: handoff },
    '',
    `${url.pathname}${url.search}${url.hash}`
  );
}

/** Exchanges the handoff code for the onboarding session token. */
export async function redeemWechatOaHandoff(
  code: string
): Promise<WechatOaRedeemResult> {
  return http.post(
    '/wechat-oa/onboarding/handoff/redeem',
    { code },
    { skipAuthRedirect: true, mute: true }
  );
}

export async function completeWechatOaOnboarding(
  token: string
): Promise<WechatOaCompleteResult> {
  return http.post(
    '/wechat-oa/onboarding/complete',
    { token },
    { skipAuthRedirect: true, mute: true }
  );
}

/** Rebinds the account's WeChat login and assistant to the current WeChat. */
export async function rebindWechatOaOnboarding(
  token: string
): Promise<WechatOaCompleteResult> {
  return http.post(
    '/wechat-oa/onboarding/rebind',
    { token },
    { skipAuthRedirect: true, mute: true }
  );
}

/** Mints a fresh onboarding session so another account can complete it. */
export async function restartWechatOaOnboarding(
  token: string
): Promise<WechatOaRestartResult> {
  return http.post(
    '/wechat-oa/onboarding/restart',
    { token },
    { skipAuthRedirect: true, mute: true }
  );
}

/**
 * Clear the credential and reload the login page against the fresh session;
 * the user logs into another account and the completion runs for it. The
 * session token is kept under the new handoff code so the returning page
 * needs no second redemption.
 */
export function switchAccountToOnboarding(
  nextToken: string,
  handoff: string
): void {
  storeHandoffToken(handoff, nextToken);
  rememberCurrentHandoff(handoff);
  removeGlobalCredential();
  const params = new URLSearchParams(window.location.search);
  const language = params.get('lng');
  const miniProgram = params.get('mp') === '1' || isMiniProgramEnvironment();
  const completion = `/user/auth/wechat-oa/complete?handoff=${encodeURIComponent(handoff)}${
    miniProgram ? '&mp=1' : ''
  }${language ? `&lng=${encodeURIComponent(language)}` : ''}`;
  window.location.href = `/user/login?redirect=${encodeURIComponent(completion)}`;
}

export function completionFailure(error: unknown): WechatOaCompletionFailure {
  const response = (
    error as {
      response?: { status?: unknown; data?: { code?: unknown } };
    }
  )?.response;
  const status = response?.status;
  // AppException lowercases the code on the wire.
  const code =
    typeof response?.data?.code === 'string'
      ? response.data.code.toLowerCase()
      : '';
  if (code === 'wechat_oa_onboarding_invalid' || status === 400) {
    return 'expired';
  }
  if (code === 'wechat_oa_onboarding_identity_mismatch') {
    return 'identity_mismatch';
  }
  if (code === 'wechat_oa_onboarding_unverified' || status === 403) {
    return 'unverified';
  }
  if (code === 'wechat_oa_onboarding_account_changed' || status === 409) {
    return 'account_changed';
  }
  return 'unavailable';
}

export function isUnauthorized(error: unknown): boolean {
  return (
    (error as { response?: { status?: unknown } })?.response?.status === 401
  );
}

export function getWechatJssdk(): WechatJssdk | undefined {
  return (window as unknown as { wx?: WechatJssdk }).wx;
}

/** WeChat's mini program web-view, where wx.closeWindow is not available. */
export function isMiniProgramEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const environment = (window as unknown as { __wxjs_environment?: unknown })
    .__wxjs_environment;
  if (environment === 'miniprogram') return true;
  return /miniProgram/i.test(navigator.userAgent);
}

let wechatJssdkPromise: Promise<void> | null = null;

function loadWechatJssdk(): Promise<void> {
  if (getWechatJssdk()) return Promise.resolve();
  if (wechatJssdkPromise) return wechatJssdkPromise;
  const loaded = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = WECHAT_JSSDK_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('WeChat JS-SDK failed to load'));
    document.head.appendChild(script);
  });
  wechatJssdkPromise = loaded.catch(error => {
    wechatJssdkPromise = null;
    throw error;
  });
  return wechatJssdkPromise;
}

/**
 * Preload the JS-SDK signature and configure `closeWindow`. Best effort: a
 * failure leaves the manual-return hint as the fallback.
 */
export async function prepareWechatCloseWindow(): Promise<boolean> {
  try {
    if (!getWechatJssdk()) await loadWechatJssdk();
    const wx = getWechatJssdk();
    if (!wx) return false;
    // The signature URL is built from the page URL and lands in the server's
    // application log; never send the live handoff code with it.
    const signatureUrl = new URL(window.location.href);
    signatureUrl.searchParams.delete('handoff');
    signatureUrl.hash = '';
    const signature: WechatJssdkSignature = await http.get(
      '/wechat/js-sdk/signature',
      {
        params: { url: signatureUrl.href },
        mute: true,
      }
    );
    wx.config({
      debug: false,
      appId: signature.app_id ?? signature.appId,
      timestamp: signature.timestamp,
      nonceStr: signature.nonce_str ?? signature.nonceStr,
      signature: signature.signature,
      jsApiList: ['closeWindow'],
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the web-view JSSDK (no signature or wx.config is needed for
 * wx.miniProgram) and reports whether the native return page can be opened.
 */
export async function prepareMiniProgramReturn(): Promise<boolean> {
  try {
    if (!getWechatJssdk()) await loadWechatJssdk();
    const wx = getWechatJssdk();
    return typeof wx?.miniProgram?.redirectTo === 'function';
  } catch {
    return false;
  }
}

/**
 * Asks the mini program to replace the completion web-view with the native
 * return page. Returns whether the redirect call was invoked.
 */
export async function returnToWechatChat(): Promise<boolean> {
  if (!(await prepareMiniProgramReturn())) return false;
  const miniProgram = getWechatJssdk()?.miniProgram;
  if (!miniProgram || typeof miniProgram.redirectTo !== 'function')
    return false;
  try {
    miniProgram.redirectTo({ url: MINI_PROGRAM_RETURN_PAGE_PATH });
    return true;
  } catch {
    return false;
  }
}

/** Returns whether a JS-SDK was available to close the WebView. */
export function closeWechatWindow(): boolean {
  const wx = getWechatJssdk();
  if (!wx) return false;
  wx.closeWindow();
  return true;
}
