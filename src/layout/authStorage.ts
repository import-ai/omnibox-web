import { WECHAT_OA_COMPLETE_PATH } from '@/page/user/wechatOaPaths';

const AUTH_STORAGE_KEYS = new Set(['uid', 'token']);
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
  '/oauth/authorize',
  '/invite/',
];

export function isAuthStorageKey(key: string | null): boolean {
  return Boolean(key && AUTH_STORAGE_KEYS.has(key));
}

export function shouldSyncUserOptions(
  uid: string | null,
  shareId?: string,
  pathname?: string
): boolean {
  // The completion page clears a stale credential itself; syncing account
  // options there would 401 and schedule a bare login redirect.
  if (pathname?.startsWith(WECHAT_OA_COMPLETE_PATH)) return false;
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
