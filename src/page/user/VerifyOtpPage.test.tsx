/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { http } from '@/lib/request';
import { completeAuthRedirect } from '@/page/inviteReferral/completeAuth';
import { getStoredInviteRegistration } from '@/page/inviteReferral/registration';

import VerifyOtpPage from './VerifyOtpPage';

const navigate = jest.fn();
let params: URLSearchParams;

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-router-dom', () => ({
  useNavigate: () => navigate,
  useSearchParams: () => [params],
}));
jest.mock('@/components/captcha/CaptchaMount', () => ({
  CaptchaMount: () => null,
}));
jest.mock('@/hooks/useCaptcha', () => ({
  useCaptcha: () => ({ run: (submit: () => unknown) => submit() }),
}));
jest.mock('@/lib/request', () => ({
  http: { post: jest.fn() },
}));
jest.mock('@/page/inviteReferral/completeAuth', () => ({
  completeAuthRedirect: jest.fn(),
}));
jest.mock('./components/OtpInput', () => ({ OtpInput: () => null }));
jest.mock('./MetaPage', () => () => null);
jest.mock('./WrapperPage', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => children,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('VerifyOtpPage', () => {
  let root: Root;
  let host: HTMLDivElement;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('uid', 'stale-uid');
    host = document.createElement('div');
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('verifies an invited signup despite a leftover uid and restores its invite', async () => {
    params = new URLSearchParams('token=signup-link&invite_code=123456');
    const account = {
      id: 'new-user',
      access_token: 'new-token',
      is_new_user: true,
    };
    jest.mocked(http.post).mockResolvedValue(account);

    await act(async () => root.render(<VerifyOtpPage />));

    expect(navigate).not.toHaveBeenCalled();
    expect(getStoredInviteRegistration()).toEqual({
      code: '123456',
      source: 'link',
    });
    expect(completeAuthRedirect).toHaveBeenCalledWith(account, null, 'email');
  });

  it.each([
    ['email=alice%40example.com', 'auth/send-signup-otp'],
    ['phone=%2B8613800000000', 'auth/send-signup-phone-otp'],
  ])(
    'resends the signup challenge for %s with its original invitation',
    async (query, endpoint) => {
      jest.useFakeTimers();
      try {
        params = new URLSearchParams(query + '&flow=signup&invite_code=000018');
        await act(async () => root.render(<VerifyOtpPage />));
        for (let i = 0; i < 60; i++)
          await act(async () => {
            jest.advanceTimersByTime(1000);
          });
        const resend = Array.from(host.querySelectorAll('button')).find(
          button => button.textContent === 'verify_otp.resend'
        )!;
        await act(async () => resend.click());
        expect(http.post).toHaveBeenCalledWith(endpoint, expect.anything(), {
          mute: true,
          headers: { 'X-Registration-Invite-Code': '000018' },
        });
        if (query.startsWith('email'))
          expect(jest.mocked(http.post).mock.calls[0][1]).toEqual(
            expect.objectContaining({
              url: expect.stringContaining('invite_code=000018'),
            })
          );
      } finally {
        jest.useRealTimers();
      }
    }
  );

  it('keeps the existing redirect for a verification link without an invite', async () => {
    params = new URLSearchParams('token=signup-link');

    await act(async () => root.render(<VerifyOtpPage />));

    expect(navigate).toHaveBeenCalledWith('/', { replace: true });
    expect(http.post).not.toHaveBeenCalled();
  });
});
