import { v4 as uuidv4 } from 'uuid';

import { currentCapturedProductPage, type PageId } from '@/lib/pageViews';

import { completeAuthRedirect } from './completeAuth';
import {
  getStoredInviteRegistration,
  type InviteRegistrationContext,
} from './registration';

const prefix = 'omnibox.inviteReferral.oauth:';
const lifetime = 15 * 60 * 1000;

type Response = Parameters<typeof completeAuthRedirect>[0] & {
  isBinding?: boolean;
  registration_recovery_id?: string;
};

type Pending = {
  expiresAt: number;
  consumed?: true;
  invite?: InviteRegistrationContext;
  page?: PageId;
};

function read(key: string): Pending | undefined {
  try {
    const item = JSON.parse(localStorage.getItem(key) || 'null');
    if (
      Number.isFinite(item?.expiresAt) &&
      item.expiresAt > Date.now() &&
      item.expiresAt <= Date.now() + lifetime
    )
      return item;
  } catch {
    // A corrupt or unavailable cache must not block authentication.
  }
}

// Only the server can associate a prior attempt with the authenticated account.
// Keep one key per attempt so independent tabs cannot overwrite each other.
export function beginOAuthRegistration(provider: 'apple' | 'google') {
  const id = uuidv4();
  const key = prefix + provider + ':' + id;
  let invite: InviteRegistrationContext | undefined;
  try {
    invite = getStoredInviteRegistration();
    const page = currentCapturedProductPage();
    const pending: [string, number][] = [];
    for (const name of Object.keys(localStorage)) {
      if (!name.startsWith(prefix)) continue;
      const item = read(name);
      if (item) pending.push([name, item.expiresAt]);
      else localStorage.removeItem(name);
    }
    for (const [name] of pending.sort((a, b) => b[1] - a[1]).slice(15))
      localStorage.removeItem(name);
    localStorage.setItem(
      key,
      JSON.stringify({ invite, page, expiresAt: Date.now() + lifetime })
    );
  } catch {
    // Storage is optional for an uninterrupted callback.
  }

  function discard() {
    try {
      localStorage.removeItem(key);
    } catch {
      // Entries also expire automatically.
    }
  }

  async function complete(response: Response, redirect?: string | null) {
    const prior =
      response.is_new_user === false &&
      !response.isBinding &&
      response.registration_recovery_id !== id &&
      response.registration_recovery_id;
    const original = prior ? prefix + provider + ':' + prior : key;
    function claim() {
      const item = read(original);
      discard();
      if (response.is_new_user === true) {
        // A late first response must not repeat an already recovered signup.
        if (item?.consumed) return;
        return { ...response, invite };
      }
      if (!prior || item?.consumed || !item?.invite) return response;
      const { code, source } = item.invite;
      if (
        typeof code !== 'string' ||
        !['manual', 'link', 'qr_code'].includes(source)
      )
        return response;
      try {
        // Replace the original context with a short-lived consumed marker.
        localStorage.setItem(
          original,
          JSON.stringify({ consumed: true, expiresAt: item.expiresAt })
        );
      } catch {
        return response;
      }
      return {
        ...response,
        is_new_user: true,
        invite: { code, source },
        registrationPage: (
          provider === 'google'
            ? item.page === 'google_auth_callback_page'
            : item.page === 'login_page' || item.page === 'register_page'
        )
          ? item.page
          : null,
      };
    }
    const session = navigator.locks
      ? await navigator.locks.request(original, claim).catch(claim)
      : claim();
    if (!session) return 'already-recovered';
    await completeAuthRedirect(session, redirect, provider);
  }
  return { id, complete, discard };
}
