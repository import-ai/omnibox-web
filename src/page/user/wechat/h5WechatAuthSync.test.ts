/** @jest-environment jsdom */

import posthog from 'posthog-js';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { capturePageView, leaveProductForCaptcha } from '@/lib/pageViews';
import { http } from '@/lib/request';
import { completeAuthRedirect } from '@/page/inviteReferral/completeAuth';

import {
  prepareH5WechatOAuthState,
  useH5WechatAuthPoll,
} from './h5WechatAuthSync';

jest.mock('posthog-js', () => ({
  capture: jest.fn(),
  has_opted_out_capturing: jest.fn(),
}));
jest.mock('@/const', () => ({ BIND_CHECK_INTERVAL: 1000 }));
jest.mock('@/lib/request', () => ({ http: { get: jest.fn() } }));
jest.mock('@/page/inviteReferral/completeAuth', () => ({
  completeAuthRedirect: jest.fn(),
}));
jest.mock('@/page/inviteReferral/registration', () => ({
  getStoredInviteRegistration: () => ({ code: '123456', source: 'link' }),
}));
jest.mock('./launchMiniProgram', () => ({
  isExternalMobileBrowser: () => true,
}));

const legacyKey = 'h5_wechat_oauth_poll';
const delegatedKey = 'h5_wechat_oauth_poll_v2';
const get = jest.mocked(http.get);
const user = { id: 'u1', access_token: 'token', is_new_user: true };
let root: Root | undefined;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function Poller() {
  useH5WechatAuthPoll();
  return null;
}

async function mountPoller() {
  root = createRoot(document.createElement('div'));
  await act(async () => root?.render(createElement(Poller)));
}

function storeSession(key: string, state: string, storage = localStorage) {
  storage.setItem(
    key,
    JSON.stringify({
      state,
      deviceToken: 'd1',
      startedAt: Date.now(),
      redirect: '/',
    })
  );
}

beforeEach(() => {
  posthog.__loaded = true;
  jest.mocked(posthog.has_opted_out_capturing).mockReturnValue(false);
  jest.mocked(posthog.capture).mockReturnValue({
    event: '$pageview',
    properties: {},
    uuid: 'view-id',
  });
  history.replaceState({}, '', '/user/login');
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  localStorage.clear();
  sessionStorage.clear();
  leaveProductForCaptcha();
  jest.resetAllMocks();
});

it.each([
  [true, false, true],
  [true, true, false],
  [false, false, false],
])(
  'delegates reporting only when enabled (loaded %s, opted out %s)',
  async (loaded, optedOut, delegate) => {
    capturePageView('login_page', {}, location.pathname);
    posthog.__loaded = loaded;
    jest.mocked(posthog.has_opted_out_capturing).mockReturnValue(optedOut);
    get.mockResolvedValueOnce('https://example.org/?state=s');
    const session = await prepareH5WechatOAuthState();
    const params = get.mock.calls[0][1]?.params;
    expect(params).toMatchObject({
      invite_code: '123456',
      invite_source: 'link',
    });
    expect(params.report_registration).toBe(delegate ? 'server' : undefined);
    expect(params.page_id).toBe(delegate ? 'login_page' : undefined);
    expect(
      JSON.parse(localStorage.getItem(delegate ? delegatedKey : legacyKey)!)
    ).toEqual(session);
    expect(
      localStorage.getItem(delegate ? legacyKey : delegatedKey)
    ).toBeNull();
    expect(sessionStorage.getItem(legacyKey)).toBeNull();
  }
);

it('passes only the captured initiating registration page', async () => {
  history.replaceState({}, '', '/user/sign-up');
  capturePageView('register_page', {}, location.pathname);
  get.mockResolvedValue('https://example.org/?state=s');
  await prepareH5WechatOAuthState();
  expect(get.mock.calls[0][1]?.params.page_id).toBe('register_page');
  history.replaceState({}, '', '/user/login');
  await prepareH5WechatOAuthState();
  expect(get.mock.calls[1][1]?.params).not.toHaveProperty('page_id');
});

it('omits an active page whose view was not captured', async () => {
  jest.mocked(posthog.capture).mockReturnValueOnce(undefined);
  capturePageView('login_page', {}, location.pathname);
  get.mockResolvedValueOnce('https://example.org/?state=s');
  await prepareH5WechatOAuthState();
  expect(get.mock.calls[0][1]?.params).not.toHaveProperty('page_id');
});

it.each(['localStorage', 'sessionStorage'] as const)(
  'recovers a legacy poll from %s',
  async source => {
    storeSession(legacyKey, 'old', window[source]);
    get.mockResolvedValueOnce({ status: 'success', user });
    await mountPoller();
    expect(completeAuthRedirect).toHaveBeenCalledWith(user, '/', 'wechat');
    expect(window[source].getItem(legacyKey)).toBeNull();
  }
);

it('prefers the delegated poll and forwards its acknowledgement', async () => {
  storeSession(legacyKey, 'old');
  storeSession(delegatedKey, 'new');
  const reported = { ...user, registration_reported: true };
  get.mockResolvedValueOnce({ status: 'success', user: reported });
  await mountPoller();
  expect(get).toHaveBeenCalledWith('/wechat/check', {
    params: { state: 'new', device_token: 'd1' },
    mute: true,
  });
  expect(completeAuthRedirect).toHaveBeenCalledWith(reported, '/', 'wechat');
  expect(localStorage.getItem(delegatedKey)).toBeNull();
  expect(localStorage.getItem(legacyKey)).not.toBeNull();
});

it.each([
  [legacyKey, 'success'],
  [delegatedKey, 'success'],
  [delegatedKey, 'expired'],
])('ignores a late %s response (%s) after a new login', async (key, status) => {
  storeSession(key, 'old');
  let resolve!: (response: unknown) => void;
  get.mockReturnValueOnce(
    new Promise(r => {
      resolve = r;
    })
  );
  await mountPoller();
  expect(get).toHaveBeenCalledTimes(1);
  get.mockResolvedValueOnce('https://example.org/?state=new');
  const session = await prepareH5WechatOAuthState();
  await act(async () => resolve({ status, user }));
  expect(completeAuthRedirect).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem(delegatedKey)!)).toEqual(session);
  expect(localStorage.getItem(legacyKey)).toBeNull();
});

it('keeps an in-flight success valid when another poll sees an expired state first', async () => {
  storeSession(delegatedKey, 'shared');
  let resolve!: (response: unknown) => void;
  get.mockReturnValueOnce(
    new Promise(r => {
      resolve = r;
    })
  );
  get.mockResolvedValueOnce({ status: 'expired' });
  const secondTab = createRoot(document.createElement('div'));
  try {
    await mountPoller();
    await act(async () => secondTab.render(createElement(Poller)));
    window.dispatchEvent(new Event('focus'));
    expect(get).toHaveBeenCalledTimes(2);
    await act(async () => resolve({ status: 'success', user }));
    expect(completeAuthRedirect).toHaveBeenCalledWith(user, '/', 'wechat');
    expect(localStorage.getItem(delegatedKey)).toBeNull();
  } finally {
    act(() => secondTab.unmount());
  }
});
