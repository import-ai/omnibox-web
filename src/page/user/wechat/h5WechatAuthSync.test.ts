/** @jest-environment jsdom */

import posthog from 'posthog-js';

import { http } from '@/lib/request';

import { prepareH5WechatOAuthState } from './h5WechatAuthSync';

jest.mock('posthog-js', () => ({
  __loaded: true,
  has_opted_out_capturing: jest.fn(),
}));
jest.mock('@/const', () => ({ BIND_CHECK_INTERVAL: 1000 }));
jest.mock('@/lib/request', () => ({ http: { get: jest.fn() } }));
jest.mock('@/page/inviteReferral/completeAuth', () => ({}));
jest.mock('@/page/inviteReferral/registration', () => ({
  getStoredInviteRegistration: () => ({ code: '123456', source: 'link' }),
}));
jest.mock('./launchMiniProgram', () => ({}));

it.each([
  [true, false, true],
  [true, true, false],
  [false, false, false],
])(
  'delegates reporting only when enabled (loaded %s, opted out %s)',
  async (loaded, optedOut, delegate) => {
    posthog.__loaded = loaded;
    jest.mocked(posthog.has_opted_out_capturing).mockReturnValue(optedOut);
    const get = jest.mocked(http.get);
    get.mockResolvedValueOnce('https://example.org/?state=s');
    await prepareH5WechatOAuthState();
    const params = get.mock.calls.at(-1)?.[1]?.params;
    expect(params).toMatchObject({
      invite_code: '123456',
      invite_source: 'link',
    });
    expect(params.report_registration).toBe(delegate ? 'server' : undefined);
  }
);
