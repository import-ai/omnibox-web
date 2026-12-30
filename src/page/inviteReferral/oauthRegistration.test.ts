/** @jest-environment jsdom */

import posthog from 'posthog-js';

import { currentCapturedProductPage } from '@/lib/pageViews';
import { http } from '@/lib/request';
import { setGlobalCredential } from '@/page/user/util';

import { beginOAuthRegistration as begin } from './oauthRegistration';
import { setStoredInviteRegistration } from './registration';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(() => ({})),
}));
jest.mock('@/lib/pageViews', () => ({
  currentCapturedProductPage: jest.fn(),
  currentProductPage: () => 'login_page',
  pageNames: {
    login_page: '登录页',
    register_page: '注册页',
    google_auth_callback_page: 'Google 授权回调页',
  },
}));
jest.mock('@/lib/request', () => ({
  http: { get: jest.fn(), post: jest.fn() },
}));
jest.mock('@/page/user/util', () => ({
  setGlobalCredential: jest.fn((id: string) => localStorage.setItem('uid', id)),
}));

const user = { id: 'account', access_token: 'token', is_new_user: false };
const recover = (id: string) => ({ ...user, registration_recovery_id: id });
const manual = { code: '123456', source: 'manual' } as const;
const link = { code: '654321', source: 'link' } as const;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  jest.mocked(http.get).mockResolvedValue({ commercial: true });
  jest.mocked(http.post).mockResolvedValue(null);
});

describe.each(['google', 'apple'] as const)('%s signup', provider => {
  it.each([manual, link, { code: '', source: 'manual' as const }])(
    'uses the original invite once after a lost callback ($source, $code)',
    async invite => {
      const page =
        provider === 'apple' ? 'register_page' : 'google_auth_callback_page';
      jest.mocked(currentCapturedProductPage).mockReturnValueOnce(page);
      setStoredInviteRegistration(invite);
      const original = begin(provider);
      sessionStorage.clear();
      setStoredInviteRegistration({ code: '777777', source: 'manual' });
      const retry = begin(provider);
      expect(retry.id).not.toEqual(original.id);
      const login = recover(original.id);
      await retry.complete(login);
      expect(login.is_new_user).toBe(false);
      await expect(
        original.complete({ ...user, is_new_user: true, access_token: 'stale' })
      ).resolves.toBe('already-recovered');
      expect(setGlobalCredential).toHaveBeenCalledTimes(1);
      await begin(provider).complete(login);
      expect(posthog.capture).toHaveBeenCalledTimes(1);
      expect(posthog.capture).toHaveBeenCalledWith(
        'registration_completed',
        expect.objectContaining({
          distinct_id: user.id,
          signup_method: provider,
          page_id: page,
          page_name: provider === 'apple' ? '注册页' : 'Google 授权回调页',
        }),
        expect.anything()
      );
      expect(http.post).toHaveBeenCalledTimes(1);
      expect(http.post).toHaveBeenCalledWith(
        invite.code ? '/invite-referral/register' : '/invite-referral/activate',
        invite.code
          ? { invite_code: invite.code, source: invite.source }
          : { user_id: user.id },
        expect.anything()
      );
    }
  );

  it('does not repeat a successful signup on reauthorization', async () => {
    setStoredInviteRegistration(link);
    const attempt = begin(provider);
    await attempt.complete({ ...user, is_new_user: true });
    await begin(provider).complete(recover(attempt.id));
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(posthog.capture).toHaveBeenCalledTimes(1);
    expect(setGlobalCredential).toHaveBeenCalledTimes(2);
  });
});

it('keeps pending attribution isolated across accounts, providers and binding', async () => {
  setStoredInviteRegistration(link);
  const lost = begin('apple');
  await begin('apple').complete({ ...user, id: 'other' });
  await begin('google').complete(recover(lost.id));
  await begin('apple').complete({ ...recover(lost.id), isBinding: true });
  const current = begin('apple');
  await current.complete(recover(current.id));
  expect(http.post).not.toHaveBeenCalled();
  expect(posthog.capture).not.toHaveBeenCalled();
  await begin('apple').complete(recover(lost.id));
  expect(http.post).toHaveBeenCalledTimes(1);
  expect(posthog.capture).toHaveBeenCalledTimes(1);
});

it('ignores missing and expired attempts', async () => {
  const expired = begin('google');
  const now = jest
    .spyOn(Date, 'now')
    .mockReturnValue(Date.now() + 15 * 60 * 1000);
  try {
    await begin('google').complete(recover(expired.id));
    await begin('google').complete(recover('unknown'));
    expect(http.post).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(setGlobalCredential).toHaveBeenCalledTimes(2);
  } finally {
    now.mockRestore();
  }
});

it('keeps login functional without space to persist a new attempt', async () => {
  setStoredInviteRegistration(manual);
  const write = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementationOnce(() => {
      throw Error('quota');
    });
  const attempt = begin('apple');
  write.mockRestore();
  await attempt.complete({ ...user, is_new_user: true });
  expect(http.post).toHaveBeenCalledWith(
    '/invite-referral/register',
    { invite_code: manual.code, source: 'manual' },
    expect.anything()
  );
  expect(posthog.capture).toHaveBeenCalledTimes(1);
});

it('claims a lost signup once across competing retries without attributing the retry page', async () => {
  setStoredInviteRegistration(manual);
  const login = recover(begin('apple').id);
  await Promise.all([
    begin('apple').complete(login),
    begin('apple').complete(login),
  ]);
  expect(http.post).toHaveBeenCalledTimes(1);
  expect(posthog.capture).toHaveBeenCalledTimes(1);
  expect(
    jest.mocked(posthog.capture).mock.calls[0][1]?.page_id
  ).toBeUndefined();
});

it('does not recover malformed browser state', async () => {
  const lost = begin('apple');
  const key = Object.keys(localStorage).find(name => name.endsWith(lost.id))!;
  localStorage.setItem(key, '{');
  await begin('apple').complete(recover(lost.id));
  expect(http.post).not.toHaveBeenCalled();
  expect(posthog.capture).not.toHaveBeenCalled();
  expect(setGlobalCredential).toHaveBeenCalledTimes(1);
});
