/** @jest-environment jsdom */

import { resolveRootDestination } from '@/layout/rootRedirect';
import { captureRegistration } from '@/lib/businessEvents';
import { http } from '@/lib/request';

import { completeAuthRedirect } from './completeAuth';
import {
  consumeInviteReferralLanding,
  hasInvitePhoneBinding,
  retryPendingInviteRegistration,
  setStoredInviteRegistration,
} from './registration';

jest.mock('@/lib/request', () => ({
  http: { get: jest.fn(), post: jest.fn() },
}));
jest.mock('@/lib/businessEvents', () => ({ captureRegistration: jest.fn() }));
jest.mock('@/page/user/util', () => ({
  setGlobalCredential: (id: string, token: string) => {
    localStorage.setItem('uid', id);
    localStorage.setItem('token', token);
  },
}));

const user = { id: 'a', access_token: 'test', is_new_user: true };
const h5 = {
  ...user,
  invite: { code: '', source: 'manual' as const, result: null },
};
const future = new Date(Date.now() + 86400000).toISOString();
const gift = { is_invited_new_user: false, task_expires_at: future };
const tasks = {
  audience: 'activation',
  campaign_version: 2,
  expires_at: future,
  items: [{ status: 'pending' }],
};
const get = jest.mocked(http.get);
const post = jest.mocked(http.post);
const destination = () =>
  resolveRootDestination([{ id: 'ns' }], {
    inviteLanding: consumeInviteReferralLanding(),
    lastNamespaceId: null,
  });

beforeEach(() => {
  jest.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  get.mockResolvedValue({ commercial: true });
  post.mockResolvedValue(gift);
});

it.each([false, true])(
  'lands once after a gift signup (invalid code: %s)',
  async invalid => {
    if (invalid) {
      setStoredInviteRegistration({ code: '123456', source: 'link' });
      post.mockRejectedValueOnce({
        response: { data: { code: 'INVITE_CODE_INVALID' } },
      });
    }
    sessionStorage.setItem('omnibox.inviteReferral.phoneBinding', '1');
    await completeAuthRedirect(user, null, 'email');
    expect(destination()).toBe('/ns/invite-referral?entry=activation');
    expect(hasInvitePhoneBinding()).toBe(false);
    expect(destination()).toBe('/ns/chat');
    expect(get).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(invalid ? 2 : 1);
  }
);

it.each([
  null,
  '',
  { ...gift, task_expires_at: '2000-01-01' },
  { ...gift, is_invited_new_user: true },
])(
  'does not redirect on an inactive or unexpected response: %j',
  async value => {
    post.mockResolvedValueOnce(value);
    await completeAuthRedirect(user);
    expect(destination()).toBe('/ns/chat');
    expect(get).toHaveBeenCalledTimes(1);
  }
);

it('does not interrupt the page when a timed-out signup recovers', async () => {
  post.mockRejectedValueOnce({ code: 'ECONNABORTED' });
  await completeAuthRedirect(user);
  expect(destination()).toBe('/ns/chat');
  await expect(retryPendingInviteRegistration(user.id)).resolves.toBeNull();
  expect(post).toHaveBeenCalledTimes(2);
  expect(destination()).toBe('/ns/chat');
});

it('discards an unconsumed gift when the active account changes', async () => {
  await completeAuthRedirect(user);
  localStorage.setItem('uid', 'b');
  expect(destination()).toBe('/ns/chat');
  localStorage.setItem('uid', 'a');
  expect(destination()).toBe('/ns/chat');
});

it('drops an unconsumed gift on the next login, even for the same user', async () => {
  await completeAuthRedirect(user);
  await completeAuthRedirect({ ...user, is_new_user: false });
  expect(destination()).toBe('/ns/chat');
  expect(post).toHaveBeenCalledTimes(1);
});

it('submits only when H5 has not already confirmed enrollment', async () => {
  await completeAuthRedirect(
    { ...user, invite: { code: '', source: 'link' } },
    null,
    'wechat'
  );
  expect(destination()).toBe('/ns/invite-referral?entry=activation');
  expect(post).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(1);
});

it.each([
  '/oauth/authorize?client_id=test',
  '/invite/team/id',
  '/user/auth/wechat-oa/complete?mp=1',
  '/s/shared',
  '/user/accept-invite?token=test',
])('keeps the dedicated target %s without a deferred landing', async target => {
  window.history.replaceState({}, '', target);
  await completeAuthRedirect(user, target);
  expect(destination()).toBe('/ns/chat');
});

it('skips a reported WeChat event but still retries a pending referral', async () => {
  const response = {
    ...user,
    registration_reported: true,
    invite: { code: '123456', source: 'link' as const },
  };
  await completeAuthRedirect(response, null, 'wechat');
  expect(captureRegistration).not.toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(1);
});

it('reports a WeChat registration when the server did not handle it', async () => {
  await completeAuthRedirect(h5, null, 'wechat');
  expect(captureRegistration).toHaveBeenCalledWith(h5, 'wechat');
  expect(post).not.toHaveBeenCalled();
});

it('keeps a confirmed invite on the binding flow', async () => {
  await completeAuthRedirect({
    ...user,
    invite: { ...h5.invite, result: { requires_phone_binding: true } },
  });
  expect(destination()).toBe('/ns/invite-referral');
  expect(hasInvitePhoneBinding()).toBe(true);
  expect(get).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});

it('checks a server-processed H5 signup once without another enrollment', async () => {
  get.mockResolvedValueOnce({ newcomer_tasks: tasks });
  await completeAuthRedirect(h5, null, 'wechat');
  expect(get).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledWith(
    '/invite-referral/overview',
    expect.objectContaining({
      skipAuthRedirect: true,
      mute: true,
      timeout: 2500,
      headers: { 'X-Invite-Tasks-Version': '2' },
    })
  );
  expect(post).not.toHaveBeenCalled();
  expect(destination()).toBe('/ns/invite-referral?entry=activation');
  expect(destination()).toBe('/ns/chat');
});

it.each([
  null,
  { ...tasks, audience: 'invitee' },
  { ...tasks, code_type: 'channel' },
  { ...tasks, campaign_version: 1 },
  { ...tasks, items: [] },
  { ...tasks, expires_at: '2000-01-01' },
])('ignores unavailable or unrelated H5 tasks: %j', async value => {
  get.mockResolvedValueOnce({ newcomer_tasks: value });
  await completeAuthRedirect(h5, null, 'wechat');
  expect(destination()).toBe('/ns/chat');
  expect(post).not.toHaveBeenCalled();
});

it('tolerates H5 lookup failure, account changes and ordinary sign-in', async () => {
  get.mockRejectedValueOnce({ response: { status: 401 } });
  await completeAuthRedirect(h5, null, 'wechat');
  expect(destination()).toBe('/ns/chat');
  get.mockImplementationOnce(async () => {
    localStorage.setItem('uid', 'b');
    return { newcomer_tasks: tasks };
  });
  await completeAuthRedirect(h5, null, 'wechat');
  expect(consumeInviteReferralLanding()).toBeNull();
  await completeAuthRedirect({ ...h5, is_new_user: false }, null, 'wechat');
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).not.toHaveBeenCalled();
  expect(destination()).toBe('/ns/chat');
});
