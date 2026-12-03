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
  captureProductException,
  initProductAnalytics,
  syncProductAnalyticsUsername,
} from './productAnalytics';

jest.mock('posthog-js', () => ({
  init: jest.fn(),
  capture: jest.fn(),
  captureException: jest.fn(),
  identify: jest.fn(),
  get_property: jest.fn(),
  reset: jest.fn(),
  setPersonProperties: jest.fn(),
}));
jest.mock('@/lib/request', () => ({ http: { get: jest.fn() } }));
jest.mock('@/page/chat/conversation/conversationCache', () => ({
  clearConversationCache: jest.fn(),
}));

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

it('uses SDK route pageviews and removes OAuth data from pageview URLs', () => {
  const options = jest.mocked(posthog.init).mock.calls[0][1];
  expect(options?.capture_pageview).toBe('history_change');
  expect(typeof options?.before_send).toBe('function');

  localStorage.setItem('uid', userId);
  const event = {
    uuid: 'pageview-1',
    event: '$pageview',
    properties: {
      $current_url:
        'https://example.test/user/auth/confirm?code=secret#token=secret',
    },
  };
  const beforeSend = options?.before_send;
  if (typeof beforeSend === 'function') beforeSend(event);

  expect(event.properties).toEqual({
    $current_url: 'https://example.test/user/auth/confirm',
    user_id: userId,
  });
  expect(posthog.identify).not.toHaveBeenCalled();
});

it('identifies once on authentication', () => {
  setGlobalCredential(userId, token);

  expect(posthog.identify).toHaveBeenCalledTimes(1);
  expect(posthog.identify).toHaveBeenCalledWith(userId, { username: '小黑' });
  expect(posthog.capture).not.toHaveBeenCalled();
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

it('reports a caught exception via the PostHog exception API', () => {
  const error = new Error('Failed to render route');

  captureProductException(error);

  expect(posthog.captureException).toHaveBeenCalledWith(error);
});
