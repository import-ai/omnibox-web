/** @jest-environment jsdom */

import { TextDecoder } from 'node:util';

import posthog from 'posthog-js';

import { http } from '@/lib/request';
import {
  notifyAuthenticationCompleted,
  removeGlobalCredential,
  setGlobalCredential,
} from '@/page/user/util';

import { currentClickId, trackProductAction } from './buttonInteraction';
import {
  capturePageView,
  leaveProductForCaptcha,
  resourcePageType,
} from './pageViews';
import {
  captureAuthButton,
  captureProductException,
  initProductAnalytics,
  restoreProductAnalyticsUser,
  syncProductAnalyticsUsername,
} from './productAnalytics';

jest.mock('posthog-js', () => ({
  init: jest.fn(),
  getPageViewId: jest.fn(),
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

let initialOptions: Parameters<typeof posthog.init>[1];
beforeAll(() => {
  Object.assign(globalThis, { TextDecoder });
  initProductAnalytics('test-project', 'https://posthog.example.test', false);
  initialOptions = jest.mocked(posthog.init).mock.calls[0][1];
});

afterEach(() => {
  localStorage.clear();
  jest.resetAllMocks();
});

it('suppresses utility page events and resumes after leaving it', () => {
  const beforeSend = initialOptions?.before_send;
  if (typeof beforeSend !== 'function') throw Error('Missing guard');
  const event = { uuid: 'test', event: '$pageleave', properties: {} };
  try {
    for (const path of ['/captcha', '/captcha/?lang=en', '/CAPTCHA#test']) {
      history.replaceState({}, '', path);
      expect(beforeSend(event)).toBeNull();
    }
    history.replaceState({}, '', '/user/login');
    expect(beforeSend(event)).not.toBeNull();
  } finally {
    history.replaceState({}, '', '/');
  }
});
it('uses explicit pageviews and removes titles and credentials from event and person URLs', () => {
  const options = initialOptions;
  expect(options?.autocapture).toBe(false);
  expect(options?.capture_pageview).toBe(false);
  expect(options?.capture_pageleave).toBe(true);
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
  if (typeof beforeSend !== 'function') throw new Error('Missing before_send');
  beforeSend(event);

  expect(event.properties).toEqual({
    $current_url: 'https://example.test/user/auth/confirm',
    user_id: userId,
  });

  const click = beforeSend({
    event: 'button_click',
    uuid: 'native-id',
    properties: {},
  });
  expect(click?.uuid).toBe('native-id');
  expect(click?.properties).not.toHaveProperty('click_event_id');
  expect(
    beforeSend({
      event: 'ai_conversation_started',
      uuid: 'business-id',
      properties: { click_event_id: 'native-id' },
    })?.uuid
  ).toBe('business-id');

  const registration = {
    ...event,
    properties: {
      $pathname: '/user/sign-up/',
      $current_url: 'https://example.test/user/sign-up/?invite_code=test',
      title: '创建账户',
      page_id: 'register_page',
      page_name: '注册页',
    },
  };
  beforeSend(registration);
  expect(registration.properties).toEqual({
    $pathname: '/user/sign-up/',
    $current_url: 'https://example.test/user/sign-up/',
    page_id: 'register_page',
    page_name: '注册页',
    user_id: userId,
  });

  capturePageView('register_page', {}, window.location.pathname);
  const leave = beforeSend({
    event: '$pageleave',
    uuid: 'pageleave-1',
    properties: { $prev_pageview_duration: 8.5 },
  });
  expect(leave?.properties).toEqual({
    page_id: 'register_page',
    page_name: '注册页',
    $prev_pageview_duration: 8.5,
  });

  const inviteUrl = 'https://example.test/user/accept-invite';
  const identify = {
    uuid: 'identify-1',
    event: '$identify',
    properties: {
      $current_url: inviteUrl + '?token=secret',
      $session_entry_url: inviteUrl + '?token=secret',
    },
    $set_once: {
      $current_url: inviteUrl + '?token=secret',
      $initial_current_url: inviteUrl + '#token=secret',
      $referrer: '$direct',
      username: '小黑',
    },
  };
  beforeSend(identify);
  expect(identify.properties).toEqual({ $session_entry_url: inviteUrl });
  expect(identify.$set_once).toEqual({
    $current_url: inviteUrl,
    $initial_current_url: inviteUrl,
    $referrer: '$direct',
    username: '小黑',
  });
  expect(posthog.identify).not.toHaveBeenCalled();
});

it('classifies resource metadata without sending filenames or URLs as the type', () => {
  expect(
    resourcePageType({
      id: 'file',
      resource_type: 'file',
      attrs: { original_name: '测试.PDF' },
    })
  ).toBe('pdf');
  expect(
    resourcePageType({
      id: 'file',
      resource_type: 'file',
      attrs: { mimetype: 'application/pdf' },
    })
  ).toBe('pdf');
  expect(
    resourcePageType({
      id: 'link',
      resource_type: 'link',
      url: 'https://www.zhihu.com/question/1',
    })
  ).toBe('zhihu');
  expect(
    resourcePageType({
      id: 'link',
      resource_type: 'link',
      attrs: { url: 'https://notgithub.com' },
    })
  ).toBe('link');
});

it('uses the SDK capture result on demand without bypassing batching', () => {
  jest.useFakeTimers();
  const button = document.createElement('button');
  try {
    capturePageView('chat_home_page', {}, location.pathname);
    document.body.append(button);
    jest.mocked(posthog.capture).mockClear().mockReturnValueOnce({
      event: 'button_click',
      properties: {},
      uuid: 'native-click-id',
    });
    let id: string | undefined;
    button.onclick = () => {
      trackProductAction('chat_file_upload');
      id = currentClickId();
    };
    button.click();
    expect(id).toBe('native-click-id');
    jest.runOnlyPendingTimers();
    expect(posthog.capture).toHaveBeenCalledTimes(1);
    expect(posthog.capture).toHaveBeenCalledWith(
      'button_click',
      expect.objectContaining({
        button_id: 'chat_home_page_local_upload_button',
      })
    );
  } finally {
    button.remove();
    jest.useRealTimers();
  }
});

it('sends registration IDs and Chinese names and includes the method on submit', () => {
  expect(captureAuthButton('register', 'email')).toBeUndefined();
  jest
    .mocked(posthog.capture)
    .mockReturnValueOnce({
      event: 'button_click',
      properties: {},
      uuid: 'register-id',
    })
    .mockReturnValueOnce({
      event: 'button_click',
      properties: {},
      uuid: 'login-id',
    });
  const headers = captureAuthButton('register', 'submit', 'email');
  expect(headers?.['x-posthog-event-id']).toBe('register-id');
  expect(jest.mocked(posthog.capture).mock.calls).toEqual([
    [
      'button_click',
      {
        page_id: 'register_page',
        page_name: '注册页',
        button_id: 'register_page_email_button',
        button_name: '注册页_使用邮箱注册',
      },
    ],
    [
      'button_click',
      {
        page_id: 'register_page',
        page_name: '注册页',
        button_id: 'register_page_submit_button',
        button_name: '注册页_注册',
        method: 'email',
      },
    ],
  ]);
  const next = captureAuthButton('login', 'submit', 'phone');
  const nextId = next?.['x-posthog-event-id'];
  expect(nextId).toBe('login-id');
  expect(nextId).not.toBe(headers?.['x-posthog-event-id']);
  expect(posthog.capture).toHaveBeenLastCalledWith('button_click', {
    page_id: 'login_page',
    page_name: '登录页',
    button_id: 'login_page_submit_button',
    button_name: '登录页_登录',
    method: 'phone',
  });
});

it('omits the auth header if PostHog drops the event', () => {
  expect(captureAuthButton('login', 'submit', 'phone')).toBeUndefined();
});

it('identifies once on authentication', () => {
  setGlobalCredential(userId, token);

  expect(posthog.identify).toHaveBeenCalledTimes(1);
  expect(posthog.identify).toHaveBeenCalledWith(userId, { username: '小黑' });
  expect(posthog.capture).not.toHaveBeenCalled();
});

it('identifies a restored cookie session only once', () => {
  restoreProductAnalyticsUser(userId);
  jest.mocked(posthog.get_property).mockReturnValue(userId);
  restoreProductAnalyticsUser(userId);

  expect(posthog.identify).toHaveBeenCalledTimes(1);
  expect(posthog.identify).toHaveBeenCalledWith(userId);
  expect(posthog.reset).not.toHaveBeenCalled();
});

it('resets a different identity before identifying the restored account', () => {
  jest.mocked(posthog.get_property).mockReturnValue('previous-user');
  restoreProductAnalyticsUser(userId);

  expect(posthog.identify).toHaveBeenCalledWith(userId);
  expect(jest.mocked(posthog.reset).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(posthog.identify).mock.invocationCallOrder[0]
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

it('sets the saved username without another request or identify call', async () => {
  localStorage.setItem('uid', userId);
  jest.mocked(posthog.get_property).mockReturnValue(userId);

  await syncProductAnalyticsUsername(userId, 'Updated');

  expect(posthog.setPersonProperties).toHaveBeenCalledWith({
    username: 'Updated',
  });
  expect(http.get).not.toHaveBeenCalled();
  expect(posthog.identify).not.toHaveBeenCalled();
});

it('keeps a saved username when the login fallback finishes later', async () => {
  localStorage.setItem('uid', userId);
  jest.mocked(posthog.get_property).mockReturnValue(userId);
  jest.mocked(http.get).mockResolvedValue({ id: userId, username: 'Old' });

  const fallback = syncProductAnalyticsUsername(userId);
  await syncProductAnalyticsUsername(userId, 'Updated');
  await fallback;

  expect(http.get).toHaveBeenCalledTimes(1);
  expect(posthog.setPersonProperties).toHaveBeenCalledTimes(1);
  expect(posthog.setPersonProperties).toHaveBeenCalledWith({
    username: 'Updated',
  });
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

it('counts a return to the same product page once after captcha', () => {
  const path = '/user/login';
  const loaded = posthog.__loaded;
  try {
    posthog.__loaded = true;
    history.replaceState({}, '', path);
    capturePageView('login_page', {}, path);
    history.replaceState({}, '', '/captcha');
    leaveProductForCaptcha();
    history.replaceState({}, '', path);
    capturePageView('login_page', {}, path);
    capturePageView('login_page', {}, path);
    expect(
      jest
        .mocked(posthog.capture)
        .mock.calls.filter(([name]) => name === '$pageview')
    ).toHaveLength(2);
  } finally {
    posthog.__loaded = loaded;
    history.replaceState({}, '', '/');
    leaveProductForCaptcha();
  }
});
