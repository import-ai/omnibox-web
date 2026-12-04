import posthog from 'posthog-js';

import type { User } from '@/interface';
import { http } from '@/lib/request';
import {
  AUTHENTICATION_COMPLETED_EVENT,
  CREDENTIAL_CHANGED_EVENT,
} from '@/page/user/util';

let enabled = false;
let usernameRevision = 0;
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
      autocapture: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      capture_pageview: 'history_change',
      capture_pageleave: false,
      capture_dead_clicks: false,
      capture_exceptions: true,
      capture_performance: false,
      disable_session_recording: true,
      // Self-hosted config can omit autocapture settings, so use the SDK options above.
      advanced_disable_flags: true,
      disable_surveys: true,
      save_referrer: false,
      save_campaign_params: false,
      property_denylist: [
        '$referrer',
        '$initial_current_url',
        '$external_click_url',
      ],
      before_send: event => {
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
          const userId = localStorage.getItem('uid');
          if (userId) event.properties.user_id = userId;
        } else {
          delete event.properties.$current_url;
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
  if (!enabled || !userId) return;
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
  if (!enabled) return;

  try {
    posthog.captureException(error);
  } catch (reportingError) {
    console.error('Unable to capture PostHog exception', reportingError);
  }
}
