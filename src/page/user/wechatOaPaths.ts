/** The onboarding completion page path, shared without importing the page. */
export const WECHAT_OA_COMPLETE_PATH = '/user/auth/wechat-oa/complete';

/**
 * The completion page from a `redirect` query value, same-origin only.
 * Lives here (no request/page imports) so leaf auth pages and the Layout can
 * use it without pulling the axios client into their module graphs.
 */
export function wechatOaOnboardingRedirectTarget(
  redirect: string | null
): string | null {
  if (!redirect) return null;
  try {
    const origin =
      typeof window === 'undefined'
        ? 'http://localhost'
        : window.location.origin;
    const url = new URL(redirect, origin);
    if (url.origin !== origin) return null;
    if (url.pathname !== WECHAT_OA_COMPLETE_PATH) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

/** True when the onboarding redirect is the mini program completion page. */
export function isMiniProgramOnboardingRedirect(
  redirect: string | null
): boolean {
  const target = wechatOaOnboardingRedirectTarget(redirect);
  if (!target) return false;
  try {
    return new URL(target, 'http://localhost').searchParams.get('mp') === '1';
  } catch {
    return false;
  }
}
