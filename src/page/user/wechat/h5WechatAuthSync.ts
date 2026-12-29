import posthog from 'posthog-js';
import { useEffect, useRef } from 'react';

import { BIND_CHECK_INTERVAL } from '@/const';
import type { AuthTraceHeaders } from '@/lib/productAnalytics';
import { http } from '@/lib/request';
import { completeAuthRedirect } from '@/page/inviteReferral/completeAuth';
import { getStoredInviteRegistration } from '@/page/inviteReferral/registration';

import { isExternalMobileBrowser } from './launchMiniProgram';

const H5_WECHAT_OAUTH_POLL_KEY = 'h5_wechat_oauth_poll';
const H5_WECHAT_POLL_TIMEOUT_MS = 5 * 60 * 1000;

interface H5WechatOAuthPollSession {
  state: string;
  deviceToken: string;
  redirect: string | null;
  startedAt: number;
}

interface WechatCheckResponse {
  status: 'pending' | 'success' | 'expired';
  user?: {
    id: string;
    access_token: string;
    is_new_user?: boolean;
    registration_reported?: boolean;
  };
}

export function parseOAuthStateFromAuthUrl(authUrl: string): string | null {
  try {
    const normalized = authUrl.split('#')[0];
    return new URL(normalized).searchParams.get('state');
  } catch {
    return null;
  }
}

function generateDeviceToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function persistH5WechatOAuthPoll(
  state: string,
  deviceToken: string,
  redirect?: string | null
): void {
  const session: H5WechatOAuthPollSession = {
    state,
    deviceToken,
    redirect: redirect ?? null,
    startedAt: Date.now(),
  };
  localStorage.setItem(H5_WECHAT_OAUTH_POLL_KEY, JSON.stringify(session));
}

export function clearH5WechatOAuthPoll(): void {
  localStorage.removeItem(H5_WECHAT_OAUTH_POLL_KEY);
  sessionStorage.removeItem(H5_WECHAT_OAUTH_POLL_KEY);
}

async function pollH5WechatOAuthOnce(
  session: H5WechatOAuthPollSession
): Promise<boolean> {
  if (Date.now() - session.startedAt > H5_WECHAT_POLL_TIMEOUT_MS) {
    clearH5WechatOAuthPoll();
    return true;
  }

  const response = (await http.get('/wechat/check', {
    params: { state: session.state, device_token: session.deviceToken },
    mute: true,
  })) as WechatCheckResponse;

  if (response.status === 'expired') {
    clearH5WechatOAuthPoll();
    return true;
  }

  if (response.status === 'success' && response.user) {
    clearH5WechatOAuthPoll();
    await completeAuthRedirect(response.user, session.redirect, 'wechat');
    return true;
  }

  return false;
}

function getPersistedH5WechatOAuthPoll(): H5WechatOAuthPollSession | null {
  const raw =
    localStorage.getItem(H5_WECHAT_OAUTH_POLL_KEY) ||
    sessionStorage.getItem(H5_WECHAT_OAUTH_POLL_KEY);
  if (!raw) {
    return null;
  }

  try {
    const session = JSON.parse(raw) as H5WechatOAuthPollSession;
    if (!session.state || !session.deviceToken) {
      clearH5WechatOAuthPoll();
      return null;
    }
    return session;
  } catch {
    clearH5WechatOAuthPoll();
    return null;
  }
}

export function useH5WechatAuthPoll(): void {
  const pollingRef = useRef(false);

  useEffect(() => {
    if (!isExternalMobileBrowser()) {
      return;
    }

    const poll = async () => {
      if (pollingRef.current) {
        return;
      }

      const session = getPersistedH5WechatOAuthPoll();
      if (!session) {
        return;
      }

      pollingRef.current = true;
      try {
        await pollH5WechatOAuthOnce(session);
      } finally {
        pollingRef.current = false;
      }
    };

    void poll();
    const intervalId = window.setInterval(() => {
      void poll();
    }, BIND_CHECK_INTERVAL);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        void poll();
      }
    };

    const handleResume = () => {
      void poll();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleResume);
    window.addEventListener('pageshow', handleResume);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('pageshow', handleResume);
    };
  }, []);
}

export async function prepareH5WechatOAuthState(
  redirect?: string | null,
  headers?: AuthTraceHeaders
): Promise<H5WechatOAuthPollSession> {
  const deviceToken = generateDeviceToken();
  const { code, source } = getStoredInviteRegistration();
  const authUrl = (await http.get('/wechat/auth-url', {
    headers,
    params: {
      source: 'h5',
      ...(posthog.__loaded && !posthog.has_opted_out_capturing()
        ? { report_registration: 'server' }
        : {}),
      invite_code: code,
      invite_source: source,
      device_token: deviceToken,
      ...(redirect ? { redirect } : {}),
    },
  })) as string;

  const state = parseOAuthStateFromAuthUrl(authUrl);
  if (!state) {
    throw new Error('Invalid WeChat auth URL');
  }

  persistH5WechatOAuthPoll(state, deviceToken, redirect);
  return {
    state,
    deviceToken,
    redirect: redirect ?? null,
    startedAt: Date.now(),
  };
}
