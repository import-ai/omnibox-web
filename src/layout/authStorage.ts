import {
  WECHAT_OA_COMPLETE_PATH,
  wechatOaOnboardingRedirectTarget,
} from '@/page/user/wechatOaPaths';

const AUTH_STORAGE_KEYS = new Set(['uid', 'token']);
const REMINDER_DETAIL_PATH_PREFIX = '/user/reminder/';
const PUBLIC_AUTH_PATH_PREFIXES = [
  '/s/',
  '/user/login',
  '/user/sign-up',
  '/user/verify-otp',
  '/captcha',
  '/user/accept-invite',
  '/user/account/delete/confirm',
  '/user/auth/confirm',
  WECHAT_OA_COMPLETE_PATH,
  '/user/auth/miniprogram',
  REMINDER_DETAIL_PATH_PREFIX,
  '/oauth/authorize',
  '/invite/',
];

export function isMiniProgramAuthPath(pathname: string): boolean {
  return (
    pathname.replace(/\/+$/, '').toLowerCase() === '/user/auth/miniprogram'
  );
}

/**
 * Pages that own their own navigation during the WeChat 3306 onboarding
 * roundtrip. A global 401 redirect there would drop their completion redirect
 * and start the login <-> completion reload loop.
 */
export function isOnboardingAuthPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase();
  return (
    normalized === '/user/login' ||
    normalized === '/user/sign-up' ||
    normalized === '/user/verify-otp' ||
    normalized === WECHAT_OA_COMPLETE_PATH
  );
}

export function isAuthStorageKey(key: string | null): boolean {
  return Boolean(key && AUTH_STORAGE_KEYS.has(key));
}

export function shouldSyncUserOptions(
  uid: string | null,
  shareId?: string,
  pathname?: string,
  redirect?: string | null
): boolean {
  // The completion page clears a stale credential itself; syncing account
  // options there would 401 and schedule a bare login redirect.
  if (pathname?.startsWith(WECHAT_OA_COMPLETE_PATH)) return false;
  // The reminder detail page renders its own error for a stale credential and
  // must never navigate away from the shared card link.
  if (pathname?.startsWith(REMINDER_DETAIL_PATH_PREFIX)) return false;
  // The same applies to the login/sign-up/verify pages while they carry an
  // onboarding completion redirect: a stale bearer 401 there would replace
  // that redirect with a bare login before the page can honor it.
  if (wechatOaOnboardingRedirectTarget(redirect ?? null)) return false;
  return Boolean(uid && !shareId);
}

export function getAuthChangeRedirectPath(
  pathname: string,
  previousUid: string | null,
  nextUid: string | null
): string | undefined {
  if (PUBLIC_AUTH_PATH_PREFIXES.some(prefix => pathname.startsWith(prefix))) {
    return undefined;
  }
  return previousUid && !nextUid ? '/user/login' : undefined;
}
