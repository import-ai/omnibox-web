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

/**
 * Carries the personal namespace a sign-up created onto the onboarding
 * completion redirect, so the completion binds exactly that space.
 */
export function withSignupNamespace(
  redirect: string | null,
  namespaceId: string | null | undefined
): string | null {
  if (!redirect || !namespaceId) return redirect;
  const target = wechatOaOnboardingRedirectTarget(redirect);
  if (!target) return redirect;
  const url = new URL(target, 'http://localhost');
  url.searchParams.set('signup_namespace', namespaceId);
  return `${url.pathname}${url.search}`;
}
