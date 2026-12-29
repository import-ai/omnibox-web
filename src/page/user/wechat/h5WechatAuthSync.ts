import posthog from 'posthog-js';
import { useEffect, useRef } from 'react';

import { BIND_CHECK_INTERVAL } from '@/const';
import { currentCapturedProductPage } from '@/lib/pageViews';
import type { AuthTraceHeaders } from '@/lib/productAnalytics';
import { http } from '@/lib/request';
import { completeAuthRedirect } from '@/page/inviteReferral/completeAuth';
import { getStoredInviteRegistration } from '@/page/inviteReferral/registration';

import { isExternalMobileBrowser } from './launchMiniProgram';

const LEGACY_POLL_KEY = 'h5_wechat_oauth_poll';
// Older tabs cannot consume polls with server-side registration reporting.
const DELEGATED_POLL_KEY = 'h5_wechat_oauth_poll_v2';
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

interface StoredPoll {
  storage: Storage;
  key: string;
  session: H5WechatOAuthPollSession;
}

function getPersistedH5WechatOAuthPoll(): StoredPoll | undefined {
  for (const [storage, key] of [
    [localStorage, DELEGATED_POLL_KEY],
    [localStorage, LEGACY_POLL_KEY],
    [sessionStorage, LEGACY_POLL_KEY],
  ] as const) {
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const session = JSON.parse(raw) as H5WechatOAuthPollSession;
      if (
        session.state &&
        session.deviceToken &&
        Date.now() - session.startedAt <= H5_WECHAT_POLL_TIMEOUT_MS
      ) {
        return { storage, key, session };
      }
    } catch {
      // Drop only this invalid entry and try the next storage location.
    }
    storage.removeItem(key);
  }
}

async function pollH5WechatOAuthOnce({ storage, key, session }: StoredPoll) {
  const response = (await http.get('/wechat/check', {
    params: { state: session.state, device_token: session.deviceToken },
    mute: true,
  })) as WechatCheckResponse;

  if (response.status !== 'success' || !response.user) return response.status;

  // A different tab or a new login may have replaced the poll while awaiting.
  const current = getPersistedH5WechatOAuthPoll();
  if (
    current?.storage !== storage ||
    current.key !== key ||
    current.session.state !== session.state
  )
    return;

  storage.removeItem(key);
  await completeAuthRedirect(response.user, session.redirect, 'wechat');
}

export function useH5WechatAuthPoll(): void {
  const pollingRef = useRef(false);

  useEffect(() => {
    if (!isExternalMobileBrowser()) {
      return;
    }

    let expiredState: string | undefined;
    const poll = async () => {
      if (pollingRef.current) {
        return;
      }

      const stored = getPersistedH5WechatOAuthPoll();
      if (!stored || stored.session.state === expiredState) {
        return;
      }

      pollingRef.current = true;
      try {
        // A successful check consumes the state. Another tab may see expiry
        // before that success arrives, so stop here and let the shared key age out.
        if ((await pollH5WechatOAuthOnce(stored)) === 'expired') {
          expiredState = stored.session.state;
        }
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
  const delegate = posthog.__loaded && !posthog.has_opted_out_capturing();
  const page = delegate && currentCapturedProductPage();
  const authUrl = (await http.get('/wechat/auth-url', {
    headers,
    params: {
      source: 'h5',
      ...(delegate && { report_registration: 'server' }),
      ...((page === 'login_page' || page === 'register_page') && {
        page_id: page,
      }),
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

  const session = {
    state,
    deviceToken,
    redirect: redirect ?? null,
    startedAt: Date.now(),
  };
  localStorage.setItem(
    delegate ? DELEGATED_POLL_KEY : LEGACY_POLL_KEY,
    JSON.stringify(session)
  );
  // A fresh authorization supersedes the previous login in either format.
  localStorage.removeItem(delegate ? LEGACY_POLL_KEY : DELEGATED_POLL_KEY);
  sessionStorage.removeItem(LEGACY_POLL_KEY);
  return session;
}
