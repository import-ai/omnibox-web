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

interface WechatJssdk {
  config: (options: Record<string, unknown>) => void;
  closeWindow: () => void;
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

export async function completeWechatOaOnboarding(
  token: string,
  mpProof?: string
): Promise<WechatOaCompleteResult> {
  return http.post(
    '/wechat-oa/onboarding/complete',
    { token, ...(mpProof ? { mp_proof: mpProof } : {}) },
    { skipAuthRedirect: true, mute: true }
  );
}

/** Rebinds the account's WeChat login and assistant to the current WeChat. */
export async function rebindWechatOaOnboarding(
  token: string,
  mpProof?: string
): Promise<WechatOaCompleteResult> {
  return http.post(
    '/wechat-oa/onboarding/rebind',
    { token, ...(mpProof ? { mp_proof: mpProof } : {}) },
    { skipAuthRedirect: true, mute: true }
  );
}

export interface WechatOaRestartResult {
  token: string;
  expires_at: string;
  mp_proof?: string;
}

/** Mints a fresh onboarding session so another account can complete it. */
export async function restartWechatOaOnboarding(
  token: string,
  mpProof?: string
): Promise<WechatOaRestartResult> {
  return http.post(
    '/wechat-oa/onboarding/restart',
    { token, ...(mpProof ? { mp_proof: mpProof } : {}) },
    { skipAuthRedirect: true, mute: true }
  );
}

/**
 * Clear the credential and reload the login page against the fresh session;
 * the user logs into another account and the completion runs for it.
 */
export function switchAccountToOnboarding(
  nextToken: string,
  mpProof?: string
): void {
  removeGlobalCredential();
  const language = new URLSearchParams(window.location.search).get('lng');
  const completion = `/user/auth/wechat-oa/complete?token=${encodeURIComponent(nextToken)}&mp=1${
    language ? `&lng=${encodeURIComponent(language)}` : ''
  }${mpProof ? `&mp_proof=${encodeURIComponent(mpProof)}` : ''}`;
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

function loadWechatJssdk(): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = WECHAT_JSSDK_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('WeChat JS-SDK failed to load'));
    document.head.appendChild(script);
  });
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
    const signature: WechatJssdkSignature = await http.get(
      '/wechat/js-sdk/signature',
      {
        params: { url: window.location.href.split('#')[0] },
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

/** Returns whether a JS-SDK was available to close the WebView. */
export function closeWechatWindow(): boolean {
  const wx = getWechatJssdk();
  if (!wx) return false;
  wx.closeWindow();
  return true;
}
