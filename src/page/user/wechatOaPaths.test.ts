/** @jest-environment jsdom */

import {
  isMiniProgramOnboardingRedirect,
  wechatOaOnboardingRedirectTarget,
} from './wechatOaPaths';

describe('wechatOaPaths', () => {
  it('keeps the same-origin completion target with its query', () => {
    expect(
      wechatOaOnboardingRedirectTarget(
        '/user/auth/wechat-oa/complete?token=t&mp=1'
      )
    ).toBe('/user/auth/wechat-oa/complete?token=t&mp=1');
    expect(
      wechatOaOnboardingRedirectTarget(
        'https://evil.example/user/auth/wechat-oa/complete?token=t'
      )
    ).toBeNull();
  });

  it('detects the mini program completion redirect', () => {
    expect(
      isMiniProgramOnboardingRedirect(
        '/user/auth/wechat-oa/complete?token=t&mp=1'
      )
    ).toBe(true);
    expect(
      isMiniProgramOnboardingRedirect('/user/auth/wechat-oa/complete?token=t')
    ).toBe(false);
    expect(isMiniProgramOnboardingRedirect('/user/login')).toBe(false);
    expect(isMiniProgramOnboardingRedirect(null)).toBe(false);
  });
});
