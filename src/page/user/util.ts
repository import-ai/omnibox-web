import Cookies from 'js-cookie';

import { clearConversationCache } from '@/page/chat/conversation/conversationCache';

/**
 * Fired in the tab that changed the credentials. The cross-tab `storage`
 * event does not reach the tab that performed the change, so consumers that
 * must react immediately, such as cancelling in-flight requests, listen here.
 */
export const CREDENTIAL_CHANGED_EVENT = 'omnibox:credential-changed';
export const AUTHENTICATION_COMPLETED_EVENT =
  'omnibox:authentication-completed';

export function notifyAuthenticationCompleted() {
  window.dispatchEvent(new Event(AUTHENTICATION_COMPLETED_EVENT));
}

export function subscribeCredentials(
  listener: (credential: { userId: string; token: string } | null) => void
) {
  const notify = () => {
    const userId = localStorage.getItem('uid');
    const token = localStorage.getItem('token');
    listener(userId && token ? { userId, token } : null);
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === 'uid' || event.key === 'token') {
      notify();
    }
  };
  window.addEventListener(CREDENTIAL_CHANGED_EVENT, notify);
  window.addEventListener('storage', onStorage);
  notify();
  return () => {
    window.removeEventListener(CREDENTIAL_CHANGED_EVENT, notify);
    window.removeEventListener('storage', onStorage);
  };
}

export function setGlobalCredential(
  userId: string,
  token: string | null,
  options: { pendingVerification?: boolean } = {}
) {
  const previousUserId = localStorage.getItem('uid');
  if (previousUserId !== userId) {
    clearConversationCache();
  }
  localStorage.setItem('uid', userId);
  if (token === null) localStorage.removeItem('token');
  else localStorage.setItem('token', token);
  // The httpOnly token cookie belongs to the backend. Writing it here would
  // create a second, javascript-readable cookie with a different SameSite
  // policy and let the two copies drift out of sync.
  window.dispatchEvent(new Event(CREDENTIAL_CHANGED_EVENT));
  if (token && !options.pendingVerification) notifyAuthenticationCompleted();
}

/** Requires both localStorage halves; a cookie-only session does not count. */
export function hasLocalCredential(): boolean {
  return Boolean(localStorage.getItem('uid') && localStorage.getItem('token'));
}

export function removeGlobalCredential() {
  clearConversationCache();
  localStorage.removeItem('uid');
  localStorage.removeItem('token');
  // Only removes a legacy JS-readable copy: the backend's HttpOnly `token`
  // cookie cannot be deleted from script. The next login replaces it, and a
  // stale cookie no longer hydrates a uid because the session bootstrap
  // rejects accounts that no longer exist.
  Cookies.remove('token', { path: '/' });
  window.dispatchEvent(new Event(CREDENTIAL_CHANGED_EVENT));
}
