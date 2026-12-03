/** @jest-environment jsdom */

import { TextDecoder } from 'node:util';

import posthog from 'posthog-js';

import { http } from '@/lib/request';
import {
  notifyAuthenticationCompleted,
  removeGlobalCredential,
  setGlobalCredential,
} from '@/page/user/util';

import {
  captureHomeViewed,
  initProductAnalytics,
  syncProductAnalyticsUsername,
} from './productAnalytics';

jest.mock('posthog-js', () => ({
  init: jest.fn(),
  capture: jest.fn(),
  identify: jest.fn(),
  get_property: jest.fn(),
  reset: jest.fn(),
  setPersonProperties: jest.fn(),
}));
jest.mock('@/lib/request', () => ({ http: { get: jest.fn() } }));
jest.mock('@/page/chat/conversation/conversationCache', () => ({
  clearConversationCache: jest.fn(),
}));

const traceId = 'f12d2622366c90868b93cc99e97d78a9';
const userId = 'user-123';
const claims = Buffer.from(
  JSON.stringify({ sub: userId, username: '小黑' })
).toString('base64url');
const token = `header.${claims}.signature`;

beforeAll(() => {
  Object.assign(globalThis, { TextDecoder });
  initProductAnalytics('test-project', 'https://posthog.example.test', false);
});

afterEach(() => {
  localStorage.clear();
  jest.resetAllMocks();
});

it('identifies once on authentication and keeps the trace ID on each homepage visit', () => {
  window.history.replaceState(null, '', '/X44WqF/chat?private_param=hidden');

  setGlobalCredential(userId, token);
  captureHomeViewed(userId, traceId);
  captureHomeViewed(userId, traceId);

  expect(posthog.identify).toHaveBeenCalledTimes(1);
  expect(posthog.identify).toHaveBeenCalledWith(userId, { username: '小黑' });
  expect(posthog.capture).toHaveBeenCalledTimes(2);
  expect(posthog.capture).toHaveBeenCalledWith('$pageview', {
    $current_url: window.location.origin + '/X44WqF/chat',
    $pathname: '/X44WqF/chat',
    trace_id: traceId,
    user_id: userId,
  });
});

it('leaves a pre-existing session unbound when it visits the homepage', () => {
  localStorage.setItem('uid', userId);
  localStorage.setItem('token', token);
  window.dispatchEvent(new StorageEvent('storage', { key: 'uid' }));

  captureHomeViewed(userId, traceId);

  expect(posthog.identify).not.toHaveBeenCalled();
  expect(http.get).not.toHaveBeenCalled();
  expect(posthog.capture).toHaveBeenCalledWith(
    '$pageview',
    expect.objectContaining({ trace_id: traceId })
  );
});

it('waits for authentication to be confirmed and resets on logout', () => {
  setGlobalCredential(userId, token, { pendingVerification: true });
  expect(posthog.identify).not.toHaveBeenCalled();

  notifyAuthenticationCompleted();
  expect(posthog.identify).toHaveBeenCalledWith(userId, { username: '小黑' });

  jest.mocked(posthog.get_property).mockReturnValue(userId);
  removeGlobalCredential();
  expect(posthog.reset).toHaveBeenCalledTimes(1);
});

it('sets the saved username without re-identifying the user', async () => {
  localStorage.setItem('uid', userId);
  jest.mocked(posthog.get_property).mockReturnValue(userId);
  jest.mocked(http.get).mockResolvedValue({ id: userId, username: 'Updated' });

  await syncProductAnalyticsUsername(userId);

  expect(posthog.setPersonProperties).toHaveBeenCalledWith({
    username: 'Updated',
  });
  expect(posthog.identify).not.toHaveBeenCalled();
});

it('ignores a username response that finishes after the account has changed', async () => {
  localStorage.setItem('uid', userId);
  jest.mocked(posthog.get_property).mockReturnValue(userId);
  jest.mocked(http.get).mockResolvedValue({ id: userId, username: 'Updated' });

  const rename = syncProductAnalyticsUsername(userId);
  localStorage.setItem('uid', 'another-user');
  await rename;

  expect(posthog.setPersonProperties).not.toHaveBeenCalled();
});
