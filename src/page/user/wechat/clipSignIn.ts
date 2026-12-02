import { API_BASE_URL } from '@/const';

import { readSessionUser } from '../session';
import { setGlobalCredential } from '../util';
import { rememberClipAccountSwitch } from './clipAccountSwitch';
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

interface ClipSession {
  id: string;
  access_token: string;
  nickname: string;
  namespace_id: string;
  resource_id: string;
}

async function establishClipSession(accessToken: string) {
  // Retry only the cookie exchange, never redemption of the one-time code.
  for (const delayMs of [0, 250, 750]) {
    if (delayMs) {
      await new Promise(resolve => window.setTimeout(resolve, delayMs));
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/session`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: controller.signal,
      }).catch(() => null);
      if (response?.ok) return;
      if (response && response.status < 500 && response.status !== 408) break;
    } finally {
      window.clearTimeout(timeout);
    }
  }
  throw new Error('Could not establish clip session');
}

export async function completeClipSignIn(code: string, wxCode: string) {
  const response = await fetch(`${API_BASE_URL}/wechat-oa/clip-login/redeem`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, wx_code: wxCode }),
  });
  if (!response.ok) throw new Error('Clip login failed');
  const { session }: { session: ClipSession | null } = await response.json();
  if (
    !session?.id ||
    !session.access_token ||
    ![session.namespace_id, session.resource_id].every(id =>
      ID_PATTERN.test(id)
    )
  ) {
    throw new Error('Invalid clip login');
  }

  const path = `/${session.namespace_id}/${session.resource_id}`;
  const localToken = localStorage.getItem('token');
  const localUser = localToken ? localStorage.getItem('uid') : null;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  let cookieUser: string | null;
  let reuse = false;
  try {
    cookieUser = await readSessionUser(controller.signal).catch(() => null);
    if (localToken && localUser === session.id && cookieUser === session.id) {
      const current = await fetch(`${API_BASE_URL}/user/me`, {
        headers: { Authorization: `Bearer ${localToken}` },
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      }).catch(() => null);
      reuse = Boolean(current?.ok && (await current.json()).id === session.id);
    }
  } finally {
    window.clearTimeout(timeout);
  }

  if (!reuse) {
    // Establish the new cookie before replacing any client-side state.
    await establishClipSession(session.access_token);
    setGlobalCredential(session.id, session.access_token);
  }

  const previousUser = cookieUser ?? localUser;
  if (previousUser && previousUser !== session.id && session.nickname) {
    rememberClipAccountSwitch({
      userId: session.id,
      nickname: session.nickname,
      path,
    });
  }
  return `${path}?from=wechat-mp`;
}
