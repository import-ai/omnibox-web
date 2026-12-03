import posthog from 'posthog-js';

import type { User } from '@/interface';
import { http } from '@/lib/request';
import {
  AUTHENTICATION_COMPLETED_EVENT,
  CREDENTIAL_CHANGED_EVENT,
} from '@/page/user/util';

let enabled = false;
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
      capture_pageview: false,
      capture_pageleave: false,
      capture_dead_clicks: false,
      capture_exceptions: false,
      capture_performance: false,
      disable_session_recording: true,
      advanced_disable_feature_flags: true,
      disable_surveys: true,
      save_referrer: false,
      save_campaign_params: false,
      property_denylist: ['$referrer', '$initial_current_url'],
      before_send: event => {
        if (event && event.event !== '$pageview') {
          delete event.properties?.$current_url;
        }
        return event;
      },
    });
    enabled = true;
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

export function reconcileProductAnalyticsUser(userId: string | null) {
  if (!enabled) return;
  try {
    const previousUserId = posthog.get_property('$user_id');
    if (previousUserId && previousUserId !== userId) posthog.reset();
  } catch (error) {
    console.error('Unable to reset PostHog identity', error);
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
  try {
    const userId = localStorage.getItem('uid');
    const token = localStorage.getItem('token');
    if (!userId || !token) return;

    reconcileProductAnalyticsUser(userId);
    const username = readLoginUsername(token, userId);
    posthog.identify(userId, username ? { username } : undefined);
    if (!username) void syncProductAnalyticsUsername(userId);
  } catch (error) {
    console.error('Unable to identify PostHog user', error);
  }
}

export async function syncProductAnalyticsUsername(userId: string) {
  if (!enabled || !userId) return;
  try {
    const isCurrentPerson = () =>
      localStorage.getItem('uid') === userId &&
      posthog.get_property('$user_id') === userId;
    if (!isCurrentPerson()) return;

    const user: User = await http.get(`/user/${encodeURIComponent(userId)}`, {
      mute: true,
      skipAuthRedirect: true,
      timeout: 3_000,
    });
    if (isCurrentPerson() && String(user.id) === userId && user.username) {
      posthog.setPersonProperties({ username: user.username });
    }
  } catch (error) {
    console.error('Unable to update PostHog username', error);
  }
}

export function captureHomeViewed(userId: string, traceId?: string) {
  if (!enabled) return;

  const { origin, pathname } = window.location;
  try {
    if (localStorage.getItem('uid') !== userId) return;
    reconcileProductAnalyticsUser(userId);
    posthog.capture('$pageview', {
      $current_url: origin + pathname,
      $pathname: pathname,
      ...(traceId ? { trace_id: traceId } : {}),
      user_id: userId,
    });
  } catch (error) {
    console.error('Unable to capture PostHog pageview', error);
  }
}
