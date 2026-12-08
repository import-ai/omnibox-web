/** @jest-environment jsdom */

import { captureBusiness } from '@/lib/businessEvents';
import { registerInviteReferral } from '@/service/inviteReferral';

import {
  consumeInviteReferralLanding,
  getStoredInviteRegistration,
  markInviteReferralLanding,
  registerInviteAfterLogin,
  retryPendingInviteRegistration,
  setStoredInviteRegistration,
} from './registration';
import {
  isRetryableInviteRegistrationError,
  isValidInviteCode,
  shouldRegisterInvite,
} from './registrationPolicy';

jest.mock('@/lib/businessEvents', () => ({
  captureBusiness: jest.fn(() => ({})),
}));

jest.mock('@/service/inviteReferral', () => ({
  registerInviteReferral: jest.fn(),
}));

const mockedRegisterInviteReferral = jest.mocked(registerInviteReferral);

describe('invite referral registration policy', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    mockedRegisterInviteReferral.mockReset();
    jest.mocked(captureBusiness).mockClear();
  });

  it('accepts a 6-digit invite code', () => {
    expect(isValidInviteCode('123456')).toBe(true);
    expect(isValidInviteCode('12345')).toBe(false);
  });

  it('only registers invites for new users with a valid code', () => {
    expect(shouldRegisterInvite(true, '123456')).toBe(true);
    expect(shouldRegisterInvite(false, '123456')).toBe(false);
    expect(shouldRegisterInvite(true, '')).toBe(false);
  });

  it('retries server and network failures', () => {
    expect(
      isRetryableInviteRegistrationError({ response: { status: 503 } })
    ).toBe(true);
    expect(isRetryableInviteRegistrationError({ code: 'ERR_NETWORK' })).toBe(
      true
    );
    expect(
      isRetryableInviteRegistrationError({ response: { status: 400 } })
    ).toBe(false);
  });

  it('skips invite registration for a new user without a code', async () => {
    await expect(registerInviteAfterLogin(true, 'user-1')).resolves.toEqual({
      result: null,
    });
    expect(mockedRegisterInviteReferral).not.toHaveBeenCalled();
  });

  it('ignores a stale organic landing but keeps a successful invite landing', () => {
    sessionStorage.setItem('omnibox.inviteReferral.landing', 'activation');
    expect(consumeInviteReferralLanding()).toBeNull();

    markInviteReferralLanding(false);
    expect(consumeInviteReferralLanding()).toBe('invite');
  });

  it('clears an invite code when an existing user logs in', async () => {
    setStoredInviteRegistration({ code: '123456', source: 'link' });

    await expect(registerInviteAfterLogin(false, 'user-1')).resolves.toEqual({
      result: null,
    });
    expect(getStoredInviteRegistration()).toEqual({
      code: '',
      source: 'manual',
    });
    expect(mockedRegisterInviteReferral).not.toHaveBeenCalled();
  });

  it('retries a pending registration for the same user and clears it', async () => {
    setStoredInviteRegistration({ code: '123456', source: 'link' });
    mockedRegisterInviteReferral.mockRejectedValueOnce({
      response: { status: 503 },
    });
    await registerInviteAfterLogin(true, 'user-1');
    expect(captureBusiness).not.toHaveBeenCalled();
    expect(getStoredInviteRegistration().code).toBe('');

    mockedRegisterInviteReferral.mockResolvedValueOnce({
      is_invited_new_user: true,
      requires_phone_binding: true,
      task_expires_at: '2026-10-01T00:00:00Z',
    });
    await expect(retryPendingInviteRegistration('user-1')).resolves.toEqual(
      expect.objectContaining({ requires_phone_binding: true })
    );
    expect(captureBusiness).toHaveBeenCalledTimes(1);
    await expect(retryPendingInviteRegistration('user-1')).resolves.toBeNull();
    mockedRegisterInviteReferral.mockClear();
    await registerInviteAfterLogin(true, 'user-2');
    expect(mockedRegisterInviteReferral).not.toHaveBeenCalled();
  });

  it('returns the result when invite registration succeeds', async () => {
    setStoredInviteRegistration({ code: '123456', source: 'manual' });
    mockedRegisterInviteReferral.mockResolvedValueOnce({
      is_invited_new_user: true,
      requires_phone_binding: false,
      task_expires_at: '2026-10-01T00:00:00Z',
    });

    await expect(registerInviteAfterLogin(true, 'user-1')).resolves.toEqual({
      result: expect.objectContaining({ is_invited_new_user: true }),
    });
  });

  it('counts an existing confirmed relationship only once per invitee', async () => {
    mockedRegisterInviteReferral.mockResolvedValue({
      is_invited_new_user: true,
      requires_phone_binding: false,
      task_expires_at: '2026-10-01T00:00:00Z',
    });
    for (let attempt = 0; attempt < 2; attempt++) {
      setStoredInviteRegistration({ code: '123456', source: 'manual' });
      await registerInviteAfterLogin(true, 'user-1');
    }
    expect(captureBusiness).toHaveBeenCalledTimes(1);
    expect(captureBusiness).toHaveBeenCalledWith(
      'referral_invite_confirmed',
      { distinct_id: 'user-1', invitee_user_id: 'user-1' },
      true
    );
  });

  it('clears ordinary attribution after a terminal failure', async () => {
    setStoredInviteRegistration({ code: '123456', source: 'link' });
    mockedRegisterInviteReferral.mockRejectedValueOnce({
      response: { status: 400 },
    });
    await registerInviteAfterLogin(true, 'user-1');
    expect(getStoredInviteRegistration().code).toBe('');
    expect(await retryPendingInviteRegistration('user-1')).toBeNull();
  });
});
