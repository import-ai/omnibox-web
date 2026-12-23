import type {
  InviteRegistrationResult,
  InviteSource,
} from '@/service/inviteReferral';
import {
  activateNewcomerGift,
  registerInviteReferral,
} from '@/service/inviteReferral';

import {
  isInvalidInviteCodeError,
  isRetryableInviteRegistrationError,
  shouldRegisterInvite,
} from './registrationPolicy';

export {
  isRetryableInviteRegistrationError,
  isValidInviteCode,
  shouldRegisterInvite,
} from './registrationPolicy';

const INVITE_CODE_KEY = 'omnibox.inviteReferral.code';
const INVITE_SOURCE_KEY = 'omnibox.inviteReferral.source';
const INVITE_LANDING_KEY = 'omnibox.inviteReferral.landing';
const INVITE_PHONE_BINDING_KEY = 'omnibox.inviteReferral.phoneBinding';
const PENDING_REGISTRATION_KEY = 'omnibox.inviteReferral.pendingRegistration';
const ATTRIBUTION_WINDOW_MS = 15 * 60 * 1000;

export interface InviteRegistrationContext {
  code: string;
  source: InviteSource;
  result?: Pick<InviteRegistrationResult, 'requires_phone_binding'> | null;
}

interface PendingInviteRegistration extends InviteRegistrationContext {
  expiresAt: number;
  userId: string;
}

export function getStoredInviteRegistration(): InviteRegistrationContext {
  return {
    code: sessionStorage.getItem(INVITE_CODE_KEY) || '',
    source:
      (sessionStorage.getItem(INVITE_SOURCE_KEY) as InviteSource | null) ||
      'manual',
  };
}

export function setStoredInviteRegistration(value: InviteRegistrationContext) {
  if (value.code) {
    sessionStorage.setItem(INVITE_CODE_KEY, value.code);
    sessionStorage.setItem(INVITE_SOURCE_KEY, value.source);
    return;
  }
  sessionStorage.removeItem(INVITE_CODE_KEY);
  sessionStorage.removeItem(INVITE_SOURCE_KEY);
}

export type InviteLanding = 'invite';

export function markInviteReferralLanding(requiresPhoneBinding: boolean) {
  sessionStorage.setItem(INVITE_LANDING_KEY, 'invite');
  if (requiresPhoneBinding) {
    sessionStorage.setItem(INVITE_PHONE_BINDING_KEY, '1');
  } else {
    sessionStorage.removeItem(INVITE_PHONE_BINDING_KEY);
  }
}

export function isActivationEntry(entry: string | null) {
  return entry === 'activation';
}

export function consumeInviteReferralLanding(): InviteLanding | null {
  const value = sessionStorage.getItem(INVITE_LANDING_KEY);
  sessionStorage.removeItem(INVITE_LANDING_KEY);
  if (value === '1' || value === 'invite') return 'invite';
  return null;
}

export function hasInvitePhoneBinding() {
  return sessionStorage.getItem(INVITE_PHONE_BINDING_KEY) === '1';
}

export function clearInvitePhoneBinding() {
  sessionStorage.removeItem(INVITE_PHONE_BINDING_KEY);
}

// The layout can observe a credential change before the signup callback finishes.
const signingUp = new Map<string, ReturnType<typeof submitRegistration>>();

function pendingKey(userId: string) {
  return PENDING_REGISTRATION_KEY + ':' + userId;
}

async function submitRegistration(pending: PendingInviteRegistration): Promise<{
  error?: unknown;
  result: InviteRegistrationResult | null;
}> {
  const { userId, expiresAt, source } = pending;
  const key = pendingKey(userId);
  const current = () => localStorage.getItem('uid') === userId;
  if (expiresAt <= Date.now()) {
    sessionStorage.removeItem(key);
    return { result: null };
  }
  if (!current()) return { result: null };
  try {
    let result: InviteRegistrationResult | null = null;
    if (pending.code) {
      try {
        result = await registerInviteReferral(pending.code, source);
      } catch (error) {
        // Ambiguous failures must keep the original attribution.
        if (!isInvalidInviteCodeError(error)) throw error;
        pending.code = '';
        sessionStorage.setItem(key, JSON.stringify(pending));
      }
    }
    if (!pending.code && current()) await activateNewcomerGift(userId);
    if (current()) sessionStorage.removeItem(key);
    return { result: current() ? result : null };
  } catch (error) {
    if (current() && !isRetryableInviteRegistrationError(error)) {
      sessionStorage.removeItem(key);
    }
    return { error, result: null };
  }
}

export async function retryPendingInviteRegistration(userId: string) {
  const signup = signingUp.get(userId);
  if (signup) {
    // The signup caller owns navigation; the layout only schedules backoff.
    const { error } = await signup;
    return error && isRetryableInviteRegistrationError(error)
      ? ('retry' as const)
      : null;
  }
  const key = pendingKey(userId);
  const storedKey = sessionStorage.getItem(key)
    ? key
    : PENDING_REGISTRATION_KEY;
  const value = sessionStorage.getItem(storedKey);
  if (!value) return null;
  let pending: PendingInviteRegistration;
  try {
    pending = JSON.parse(value);
  } catch {
    sessionStorage.removeItem(storedKey);
    return null;
  }
  if (
    pending?.userId !== userId ||
    typeof pending.code !== 'string' ||
    !Number.isFinite(pending.expiresAt)
  )
    return null;
  if (storedKey !== key) {
    sessionStorage.setItem(key, value);
    sessionStorage.removeItem(storedKey);
  }
  const { error, result } = await submitRegistration(pending);
  if (error && isRetryableInviteRegistrationError(error))
    return 'retry' as const;
  return result;
}

export async function registerInviteAfterLogin(
  isNewUser: boolean,
  userId: string,
  context = getStoredInviteRegistration()
) {
  const { code, source, result } = context;
  setStoredInviteRegistration({ code: '', source: 'manual' });
  if (!isNewUser || !userId) return { result: null };
  // A null result confirms no invite landing. Missing means Web must submit.
  if (result !== undefined) return { result };
  const pending = {
    code: shouldRegisterInvite(isNewUser, code) ? code : '',
    source,
    userId,
    expiresAt: Date.now() + ATTRIBUTION_WINDOW_MS,
  };
  sessionStorage.setItem(pendingKey(userId), JSON.stringify(pending));
  const signup = submitRegistration(pending);
  signingUp.set(userId, signup);
  try {
    return await signup;
  } finally {
    if (signingUp.get(userId) === signup) signingUp.delete(userId);
  }
}
