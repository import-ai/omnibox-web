import {
  getAuthChangeRedirectPath,
  isOnboardingAuthPath,
  shouldSyncUserOptions,
} from './authStorage';

describe('isOnboardingAuthPath', () => {
  it.each([
    '/user/login',
    '/user/sign-up',
    '/user/verify-otp',
    '/user/auth/wechat-oa/complete',
  ])('treats %s as an onboarding auth path', pathname => {
    expect(isOnboardingAuthPath(pathname)).toBe(true);
  });

  it.each(['/user/login/', '/USER/LOGIN', '/User/Auth/WeChat-OA/Complete/'])(
    'normalizes trailing slashes and case for %s',
    pathname => {
      expect(isOnboardingAuthPath(pathname)).toBe(true);
    }
  );

  it.each([
    '/user/loginX',
    '/user/login/foo',
    '/oauth/authorize',
    '/s/share-1',
    '/user/auth/miniprogram',
  ])('does not treat %s as an onboarding auth path', pathname => {
    expect(isOnboardingAuthPath(pathname)).toBe(false);
  });
});

describe('shouldSyncUserOptions', () => {
  it('syncs options for an authenticated app route', () => {
    expect(shouldSyncUserOptions('user-1')).toBe(true);
  });

  it('skips options for an anonymous app route', () => {
    expect(shouldSyncUserOptions(null)).toBe(false);
  });

  it('skips options for a share route with stored credentials', () => {
    expect(shouldSyncUserOptions('user-1', 'share-1')).toBe(false);
  });

  it('skips options on the onboarding completion page', () => {
    expect(
      shouldSyncUserOptions(
        'user-1',
        undefined,
        '/user/auth/wechat-oa/complete'
      )
    ).toBe(false);
    expect(
      shouldSyncUserOptions(
        'user-1',
        undefined,
        '/user/auth/wechat-oa/complete?token=token-1'
      )
    ).toBe(false);
  });

  it('skips options on the reminder detail page', () => {
    expect(
      shouldSyncUserOptions(
        'user-1',
        undefined,
        '/user/reminder/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
      )
    ).toBe(false);
  });

  it.each(['/user/sign-up', '/user/verify-otp', '/user/login'])(
    'skips options on %s while an onboarding completion redirect is pending',
    pathname => {
      expect(
        shouldSyncUserOptions(
          'user-1',
          undefined,
          pathname,
          '/user/auth/wechat-oa/complete?token=token-1'
        )
      ).toBe(false);
    }
  );

  it('still syncs with an unrelated redirect', () => {
    expect(
      shouldSyncUserOptions(
        'user-1',
        undefined,
        '/user/sign-up',
        '/namespace-a'
      )
    ).toBe(true);
  });
});

describe('getAuthChangeRedirectPath', () => {
  it('does not redirect the onboarding completion page to a bare login', () => {
    expect(
      getAuthChangeRedirectPath('/user/auth/wechat-oa/complete', 'user-1', null)
    ).toBeUndefined();
  });

  it('does not redirect the reminder detail page to a bare login', () => {
    expect(
      getAuthChangeRedirectPath(
        '/user/reminder/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'user-1',
        null
      )
    ).toBeUndefined();
  });

  it('still redirects an ordinary page whose credential was cleared', () => {
    expect(getAuthChangeRedirectPath('/namespace-a/chat', 'user-1', null)).toBe(
      '/user/login'
    );
  });
});
