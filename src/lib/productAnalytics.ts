import posthog from 'posthog-js';

import type { User } from '@/interface';
import { currentProductPage, pageNames } from '@/lib/pageViews';
import { http } from '@/lib/request';
import {
  AUTHENTICATION_COMPLETED_EVENT,
  CREDENTIAL_CHANGED_EVENT,
} from '@/page/user/util';

import { captureAtomic, observePageActivity } from './atomicEvents';
import { observeBusinessSurfaces } from './businessSurfaces';
import { installButtonTracking } from './buttonInteraction';
import { observeConversationLeaves } from './conversationLeave';
import { observeDialogs } from './dialogAnalytics';
import { observeElementInputs } from './inputAnalytics';
import { posthogEventHeaders } from './posthogEvent';
import { resolveProductButton } from './productButtons';
import { resolveProductLink } from './productLinks';
import { prepareViewedEvent } from './webExposures';

export function isCaptchaUtilityPage() {
  return (
    typeof window !== 'undefined' &&
    /^\/captcha\/*$/i.test(window.location.pathname)
  );
}

let enabled = false;
let usernameRevision = 0;
const authButtonLabels = {
  login: {
    submit: '登录',
    send_code: '获取登录验证码',
    email: '使用邮箱登录',
    phone: '使用手机号登录',
    wechat: '使用微信登录',
    google: '使用 Google 登录',
    apple: '使用 Apple 登录',
    invite_code: '填写邀请码',
    register: '去注册',
    password_mode: '使用密码登录',
    otp_mode: '使用验证码登录',
  },
  register: {
    submit: '注册',
    email: '使用邮箱注册',
    phone: '使用手机号注册',
    wechat: '使用微信注册',
    google: '使用 Google 注册',
    apple: '使用 Apple 注册',
    invite_code: '填写邀请码',
    login: '去登录',
  },
} as const;

export type AuthTraceHeaders = NonNullable<
  ReturnType<typeof posthogEventHeaders>
>;
const urlProperties = [
  '$current_url',
  '$session_entry_url',
  '$initial_current_url',
  '$referrer',
  '$session_entry_referrer',
  '$initial_referrer',
];

export function initProductAnalytics(
  projectToken: string | undefined,
  host: string | undefined,
  development: boolean
) {
  if (!projectToken || !host) {
    if (development) {
      console.error(
        'PostHog event capture requires VITE_POSTHOG_PROJECT_TOKEN and VITE_POSTHOG_HOST.'
      );
    }
    return;
  }

  try {
    posthog.init(projectToken, {
      api_host: host,
      defaults: '2026-08-30',
      person_profiles: 'identified_only',
      autocapture: false,
      mask_all_text: true,
      mask_all_element_attributes: true,
      capture_pageview: false,
      capture_pageleave: true,
      capture_dead_clicks: false,
      capture_exceptions: true,
      capture_performance: false,
      disable_session_recording: true,
      advanced_disable_feature_flags: true,
      disable_surveys: true,
      save_referrer: false,
      save_campaign_params: false,
      property_denylist: [
        '$referrer',
        '$initial_current_url',
        '$external_click_url',
      ],
      before_send: event => {
        if (isCaptchaUtilityPage()) return null;
        if (!event) return event;
        for (const properties of [event.properties, event.$set_once]) {
          if (!properties) continue;
          for (const key of urlProperties) {
            const value = properties[key];
            if (typeof value === 'string') {
              properties[key] = value.split(/[?#]/, 1)[0];
            }
          }
        }
        if (event.event === '$pageview') {
          delete event.properties.title;

          const userId = localStorage.getItem('uid');
          if (userId) event.properties.user_id = userId;
        } else {
          delete event.properties.$current_url;
        }
        if (event.event === '$pageleave') {
          const page = currentProductPage();
          if (page) {
            event.properties.page_id = page;
            event.properties.page_name = pageNames[page];
          }
        }
        return prepareViewedEvent(event);
      },
    });
    if (!enabled) {
      observeConversationLeaves();
      if (typeof IntersectionObserver !== 'undefined')
        observeBusinessSurfaces();
      observePageActivity();
      observeElementInputs();
    }
    enabled = true;
    observeDialogs(
      properties => posthog.capture('dialog_open', properties)?.uuid,
      ({ dialog_id, dialog_name, reason }, openEventId) =>
        captureAtomic(
          'dialog_close',
          {
            dialog_id: String(dialog_id),
            dialog_name:
              dialog_name === undefined ? undefined : String(dialog_name),
            reason,
          },
          { parentEventId: openEventId ?? null }
        )
    );
    installButtonTracking(
      resolveProductButton,
      properties => posthog.capture('button_click', properties)?.uuid,
      (action, href, target, id) => {
        const properties = resolveProductLink(action, href, target, id);
        if (!properties) return false;
        posthog.capture('link_click', properties);
        return true;
      }
    );
    window.addEventListener(
      AUTHENTICATION_COMPLETED_EVENT,
      identifySignedInUser
    );
    window.addEventListener(CREDENTIAL_CHANGED_EVENT, () => {
      reconcileProductAnalyticsUser(localStorage.getItem('uid'));
    });
  } catch (error) {
    console.error('Unable to initialize PostHog', error);
  }
}

export function captureAuthButton<M extends keyof typeof authButtonLabels>(
  mode: M,
  button: keyof (typeof authButtonLabels)[M] & string,
  method?: 'phone' | 'email'
): AuthTraceHeaders | undefined {
  if (!enabled || isCaptchaUtilityPage()) return;
  try {
    const pageId = `${mode}_page` as const;
    const pageName = pageNames[pageId];
    const hasRequest = [
      'submit',
      'send_code',
      'wechat',
      'apple',
      'google',
    ].includes(button);
    const click = posthog.capture('button_click', {
      page_id: pageId,
      page_name: pageName,
      button_id: `${pageId}_${button}_button`,
      button_name: `${pageName}_${authButtonLabels[mode][button]}`,
      ...(method && { method }),
    });
    if (hasRequest) return posthogEventHeaders(click?.uuid);
  } catch (error) {
    console.error('Unable to capture PostHog authentication click', error);
  }
}

export function reconcileProductAnalyticsUser(userId: string | null) {
  if (!enabled || isCaptchaUtilityPage()) return;
  try {
    const previousUserId = posthog.get_property('$user_id');
    if (previousUserId && previousUserId !== userId) posthog.reset();
  } catch (error) {
    console.error('Unable to reset PostHog identity', error);
  }
}

export function restoreProductAnalyticsUser(sessionUid: string) {
  if (!enabled || isCaptchaUtilityPage()) return;
  try {
    const previousUserId = posthog.get_property('$user_id');
    if (previousUserId === sessionUid) return;
    if (previousUserId) posthog.reset();
    posthog.identify(sessionUid);
  } catch (error) {
    console.error('Unable to restore PostHog identity', error);
  }
}

function readLoginUsername(token: string, userId: string): string | undefined {
  try {
    const payload = token.split('.')[1];
    const bytes = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const { sub, username } = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(bytes, byte => byte.charCodeAt(0))
      )
    );
    if (String(sub) === userId && typeof username === 'string' && username) {
      return username;
    }
  } catch {
    // The confirmed account ID remains available if the token has no usable name.
  }
}

function identifySignedInUser() {
  if (isCaptchaUtilityPage()) return;
  try {
    const userId = localStorage.getItem('uid');
    const token = localStorage.getItem('token');
    if (!userId || !token) return;

    reconcileProductAnalyticsUser(userId);
    const username = readLoginUsername(token, userId);
    usernameRevision++;
    posthog.identify(userId, username ? { username } : undefined);
    if (!username) void syncProductAnalyticsUsername(userId);
  } catch (error) {
    console.error('Unable to identify PostHog user', error);
  }
}

export async function syncProductAnalyticsUsername(
  userId: string,
  savedUsername?: string
) {
  if (!enabled || isCaptchaUtilityPage() || !userId) return;
  try {
    const isCurrentPerson = () =>
      localStorage.getItem('uid') === userId &&
      posthog.get_property('$user_id') === userId;
    if (!isCurrentPerson()) return;

    if (savedUsername !== undefined) {
      usernameRevision++;
      posthog.setPersonProperties({ username: savedUsername });
      return;
    }

    const revision = usernameRevision;
    const user: User = await http.get(`/user/${encodeURIComponent(userId)}`, {
      mute: true,
      skipAuthRedirect: true,
      timeout: 3_000,
    });
    if (
      !isCaptchaUtilityPage() &&
      revision === usernameRevision &&
      isCurrentPerson() &&
      String(user.id) === userId &&
      user.username
    ) {
      posthog.setPersonProperties({ username: user.username });
    }
  } catch (error) {
    console.error('Unable to update PostHog username', error);
  }
}

export function captureProductException(error: unknown) {
  if (!enabled || isCaptchaUtilityPage()) return;

  try {
    posthog.captureException(error);
  } catch (reportingError) {
    console.error('Unable to capture PostHog exception', reportingError);
  }
}
