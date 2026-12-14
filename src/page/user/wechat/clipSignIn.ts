import { API_BASE_URL } from '@/const';

import { readSessionUser } from '../session';
import { setGlobalCredential } from '../util';
import { rememberClipAccountSwitch } from './clipAccountSwitch';
const PERSISTENT_ENTRY = /^v3\.[A-Za-z0-9_-]{43}$/;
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
      if (response?.ok) return true;
      if (response?.status === 401) return false;
      if (response && response.status < 500 && response.status !== 408) break;
    } finally {
      window.clearTimeout(timeout);
    }
  }
  throw new Error('Could not establish clip session');
}

async function resolveClipForViewer(code: string, bearerToken?: string) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/wechat-oa/clip-login/resolve`, {
      method: 'POST',
      credentials: bearerToken ? 'omit' : 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(bearerToken && { Authorization: `Bearer ${bearerToken}` }),
      },
      body: JSON.stringify({ code }),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeout);
  }
  // Older backend deployments can still handle the original redemption flow.
  if ([401, 403, 404].includes(response.status)) return null;
  if (!response.ok) throw new Error('Could not resolve clip');
  const { target } = await response.json();
  if (
    !target ||
    ![target.namespace_id, target.resource_id].every(
      id => typeof id === 'string' && ID_PATTERN.test(id)
    )
  ) {
    return null;
  }
  return `/${target.namespace_id}/${target.resource_id}?from=wechat-mp`;
}

export async function completeClipSignIn(code: string, wxCode: string | null) {
  const localToken = localStorage.getItem('token');
  const localUser = localStorage.getItem('uid');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);
  let cookieUser: string | null;
  let bearerUser: string | null = null;
  try {
    cookieUser = await readSessionUser(controller.signal);
    // Verify before consuming the one-time code so a failed probe leaves it usable.
    if (localToken && (!cookieUser || cookieUser === localUser)) {
      bearerUser = await readSessionUser(controller.signal, localToken);
    }
  } finally {
    window.clearTimeout(timeout);
  }

  if (PERSISTENT_ENTRY.test(code) && (cookieUser || bearerUser)) {
    const bearer = !cookieUser && bearerUser ? localToken : null;
    const target = await resolveClipForViewer(code, bearer ?? undefined);
    if (target) {
      if (bearer && !(await establishClipSession(bearer))) {
        throw new Error('Could not establish existing session');
      }
      return target;
    }
  }

  if (!wxCode) throw new Error('Missing WeChat proof');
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
  const previousUser = cookieUser ?? bearerUser;
  if (cookieUser === session.id) {
    const verifiedToken = bearerUser === session.id ? localToken : null;
    if (localUser !== session.id || localToken !== verifiedToken) {
      setGlobalCredential(session.id, verifiedToken);
    }
  } else {
    let token =
      !cookieUser && bearerUser === session.id && localToken
        ? localToken
        : session.access_token;
    if (!(await establishClipSession(token))) {
      // Redemption already succeeded. Only a rejected old bearer can fall
      // back to the freshly issued credential for the same account.
      if (token === session.access_token) {
        throw new Error('Could not establish clip session');
      }
      token = session.access_token;
      if (!(await establishClipSession(token))) {
        throw new Error('Could not establish clip session');
      }
    }
    setGlobalCredential(session.id, token);
  }

  if (previousUser && previousUser !== session.id && session.nickname) {
    rememberClipAccountSwitch({
      userId: session.id,
      nickname: session.nickname,
      path,
    });
  }
  return `${path}?from=wechat-mp`;
}
