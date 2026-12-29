/** @jest-environment jsdom */

import { captureBusiness } from '@/lib/businessEvents';
import {
  activateNewcomerGift,
  registerInviteReferral,
} from '@/service/inviteReferral';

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
  activateNewcomerGift: jest.fn(),
  registerInviteReferral: jest.fn(),
}));

const mockedRegisterInviteReferral = jest.mocked(registerInviteReferral);

describe('invite referral registration policy', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    localStorage.setItem('uid', 'user-1');
    jest.mocked(activateNewcomerGift).mockReset();
    mockedRegisterInviteReferral.mockReset();
    jest.mocked(captureBusiness).mockClear();
  });

  it.each([null, { requires_phone_binding: true }])(
    'does not resubmit confirmed H5 attribution: %j',
    async result => {
      setStoredInviteRegistration({ code: '654321', source: 'manual' });
      await expect(
        registerInviteAfterLogin(true, 'user-1', {
          code: '123456',
          source: 'link',
          result,
        })
      ).resolves.toEqual({ result });
      expect(mockedRegisterInviteReferral).not.toHaveBeenCalled();
      expect(activateNewcomerGift).not.toHaveBeenCalled();
    }
  );

  it('retries the OAuth code instead of the polling tab code', async () => {
    setStoredInviteRegistration({ code: '654321', source: 'manual' });
    await registerInviteAfterLogin(true, 'user-1', {
      code: '123456',
      source: 'link',
    });
    expect(mockedRegisterInviteReferral).toHaveBeenCalledWith('123456', 'link');
  });

  it('ignores stale codes on namespace invitations', async () => {
    setStoredInviteRegistration({ code: '654321', source: 'manual' });
    await registerInviteAfterLogin(true, 'user-1', {
      code: '',
      source: 'manual',
    });
    expect(activateNewcomerGift).toHaveBeenCalledWith('user-1');
    expect(mockedRegisterInviteReferral).not.toHaveBeenCalled();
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

  it('reports activation to the signup caller without navigating from registration', async () => {
    jest.mocked(activateNewcomerGift).mockResolvedValueOnce(true);
    await expect(registerInviteAfterLogin(true, 'user-1')).resolves.toEqual({
      result: null,
      activation: true,
    });
    expect(activateNewcomerGift).toHaveBeenCalledWith('user-1');
    expect(consumeInviteReferralLanding()).toBeNull();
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
    expect(activateNewcomerGift).not.toHaveBeenCalled();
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
    expect(captureBusiness).not.toHaveBeenCalled();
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

  it('leaves invite confirmation reporting to the server', async () => {
    setStoredInviteRegistration({ code: '123456', source: 'manual' });
    mockedRegisterInviteReferral.mockResolvedValueOnce({
      is_invited_new_user: true,
      requires_phone_binding: false,
      task_expires_at: '2026-10-01T00:00:00Z',
    });
    await registerInviteAfterLogin(true, 'user-1');
    expect(captureBusiness).not.toHaveBeenCalled();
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

  it('retains the original attribution on timeout, including across account changes', async () => {
    setStoredInviteRegistration({ code: '123456', source: 'qr_code' });
    mockedRegisterInviteReferral.mockRejectedValueOnce({
      code: 'ECONNABORTED',
    });
    await registerInviteAfterLogin(true, 'user-1');
    localStorage.setItem('uid', 'user-2');
    await retryPendingInviteRegistration('user-2');
    await retryPendingInviteRegistration('user-1');
    expect(mockedRegisterInviteReferral).toHaveBeenCalledTimes(1);
    localStorage.setItem('uid', 'user-1');
    await retryPendingInviteRegistration('user-1');
    expect(mockedRegisterInviteReferral).toHaveBeenCalledTimes(2);
    expect(mockedRegisterInviteReferral).toHaveBeenLastCalledWith(
      '123456',
      'qr_code'
    );
    expect(activateNewcomerGift).not.toHaveBeenCalled();
  });
  it('retries only the gift after a definitive invalid code', async () => {
    setStoredInviteRegistration({ code: '123456', source: 'link' });
    mockedRegisterInviteReferral.mockRejectedValueOnce({
      response: { status: 400, data: { code: 'INVITE_CODE_INVALID' } },
    });
    jest
      .mocked(activateNewcomerGift)
      .mockRejectedValueOnce({ code: 'ERR_NETWORK' });
    await registerInviteAfterLogin(true, 'user-1');
    expect(await retryPendingInviteRegistration('user-1')).toBeNull();
    await retryPendingInviteRegistration('user-1');
    expect(mockedRegisterInviteReferral).toHaveBeenCalledTimes(1);
    expect(activateNewcomerGift).toHaveBeenCalledTimes(2);
  });
  it('expires a failed gift signup after fifteen minutes', async () => {
    jest
      .mocked(activateNewcomerGift)
      .mockRejectedValueOnce({ response: { status: 503 } });
    await registerInviteAfterLogin(true, 'user-1');
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 900000);
    try {
      await retryPendingInviteRegistration('user-1');
    } finally {
      clock.mockRestore();
    }
    expect(activateNewcomerGift).toHaveBeenCalledTimes(1);
  });

  it('retains the gift when the account changes during enrollment', async () => {
    jest.mocked(activateNewcomerGift).mockImplementationOnce(async () => {
      localStorage.setItem('uid', 'user-2');
      return true;
    });
    await expect(registerInviteAfterLogin(true, 'user-1')).resolves.toEqual({
      result: null,
    });
    await retryPendingInviteRegistration('user-2');
    expect(activateNewcomerGift).toHaveBeenCalledTimes(1);
    localStorage.setItem('uid', 'user-1');
    await retryPendingInviteRegistration('user-1');
    expect(activateNewcomerGift).toHaveBeenCalledTimes(2);
  });

  it.each([408, 429, 503, 400])(
    'signals backoff only for a retryable signup failure while layout waits (%i)',
    async status => {
      jest
        .mocked(activateNewcomerGift)
        .mockRejectedValueOnce({ response: { status } });
      const signup = registerInviteAfterLogin(true, 'user-1', {
        code: '',
        source: 'manual',
      });
      const layout = retryPendingInviteRegistration('user-1');
      await signup;
      await expect(layout).resolves.toBe(status === 400 ? null : 'retry');
      expect(activateNewcomerGift).toHaveBeenCalledTimes(1);
    }
  );

  it('does not replay the signup while the layout observes new credentials', async () => {
    const signup = registerInviteAfterLogin(true, 'user-1');
    await expect(retryPendingInviteRegistration('user-1')).resolves.toBeNull();
    await signup;
    expect(activateNewcomerGift).toHaveBeenCalledTimes(1);
  });
});
