import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { CaptchaMount } from '@/components/captcha/CaptchaMount';
import { formatPhone } from '@/components/phone-input/utils.ts';
import { useCaptcha } from '@/hooks/useCaptcha';
import { captchaResultFromError, withCaptchaParam } from '@/lib/captcha';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { buildUrl } from '@/lib/utils';
import {
  registrationInviteHeaders,
  restoreInviteFromUrl,
  withInviteCode,
} from '@/page/inviteReferral/authInviteParams';
import { completeAuthRedirect } from '@/page/inviteReferral/completeAuth';
import { isValidInviteCode } from '@/page/inviteReferral/registrationPolicy';

import { OtpInput } from './components/OtpInput';
import MetaPage from './MetaPage';
import { wechatOaOnboardingRedirectTarget } from './wechatOaPaths';
import WrapperPage from './WrapperPage';

export default function VerifyOtpPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const email = params.get('email');
  const phone = params.get('phone');
  const redirect = params.get('redirect');
  const magicToken = params.get('token');
  const isSignup = params.get('flow') === 'signup';
  const inviteCode = params.get('invite_code') ?? '';
  const openedWithInvite = isValidInviteCode(inviteCode);
  const signupHeaders = isSignup
    ? registrationInviteHeaders(undefined, inviteCode)
    : undefined;

  // Determine verification type
  const isPhoneVerification = !!phone && !email;
  // Use raw phone for API calls, formatPhone for display
  const identifier = isPhoneVerification ? phone : email;
  const displayIdentifier = isPhoneVerification
    ? formatPhone(phone)
    : identifier;

  const [code, setCode] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState('');
  const [canResend, setCanResend] = useState(false);
  const [countdown, setCountdown] = useState(60);
  const [isResending, setIsResending] = useState(false);
  const captcha = useCaptcha({ scene: 'web', mode: 'popup' });

  useEffect(() => {
    // Check if user is already logged in
    if (!openedWithInvite && localStorage.getItem('uid')) {
      // The onboarding completion page needs the stored credential to reuse
      // or clear it; a bare `/` would drop the onboarding context.
      navigate(wechatOaOnboardingRedirectTarget(redirect) ?? '/', {
        replace: true,
      });
      return;
    }

    // If no email or phone provided, redirect to login
    if (!email && !phone && !magicToken) {
      navigate(buildUrl('/user/login', withInviteCode({})), { replace: true });
      return;
    }

    // Handle magic link
    if (magicToken) {
      verifyMagicLink(magicToken);
    }
  }, [email, phone, magicToken, openedWithInvite]);

  useEffect(() => {
    // Countdown timer for resend button
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    } else {
      setCanResend(true);
    }
  }, [countdown]);

  const finishLogin = async (response: {
    id: string;
    access_token: string;
    is_new_user?: boolean;
  }) => {
    restoreInviteFromUrl(params.toString());
    await completeAuthRedirect(
      response,
      redirect,
      isPhoneVerification ? 'phone' : 'email'
    );
  };

  const verifyMagicLink = async (token: string) => {
    setIsVerifying(true);
    try {
      const response = await http.post(
        'auth/verify-magic',
        {},
        {
          params: { token },
          data: { lang: localStorage.getItem('i18nextLng') },
        }
      );
      await finishLogin(response);
    } catch {
      setIsVerifying(false);
      // If magic link fails, show the OTP input
      // Global axios interceptor will handle the error toast
    }
  };

  const handleComplete = async (otpCode: string) => {
    if (!identifier) return;

    setIsVerifying(true);
    setError('');

    try {
      let response;

      const config = {
        mute: true,
        headers: registrationInviteHeaders(
          undefined,
          params.get('invite_code') ?? ''
        ),
      };

      if (isPhoneVerification) {
        response = await http.post(
          'auth/verify-phone-otp',
          {
            phone: identifier,
            code: otpCode,
            lang: localStorage.getItem('i18nextLng'),
          },
          config
        );
      } else {
        response = await http.post(
          'auth/verify-otp',
          {
            email: identifier,
            code: otpCode,
            lang: localStorage.getItem('i18nextLng'),
          },
          config
        );
      }

      await finishLogin(response);
    } catch (err: any) {
      setIsVerifying(false);
      setCode('');
      const errorMessage =
        err.response?.data?.message || t('verify_otp.error_invalid_code');
      setError(errorMessage);
      // Global axios interceptor will handle the error toast
    }
  };

  const handleResend = async () => {
    if (!identifier || !canResend || isResending) return;

    await captcha.run(async captchaVerifyParam => {
      setIsResending(true);
      setError('');

      try {
        if (isPhoneVerification) {
          await http.post(
            isSignup ? 'auth/send-signup-phone-otp' : 'auth/send-phone-otp',
            withCaptchaParam({ phone: identifier }, captchaVerifyParam),
            {
              mute: true,
              headers: signupHeaders,
            }
          );
        } else {
          await http.post(
            isSignup ? 'auth/send-signup-otp' : 'auth/send-otp',
            withCaptchaParam(
              {
                email: identifier,
                url: `${window.location.origin}${buildUrl('/user/verify-otp', { redirect, flow: isSignup ? 'signup' : undefined, invite_code: openedWithInvite ? inviteCode : undefined })}`,
              },
              captchaVerifyParam
            ),
            {
              mute: true,
              headers: signupHeaders,
            }
          );
        }

        toast.success(t('verify_otp.resend_success'), {
          position: 'bottom-right',
        });
        setCanResend(false);
        setCountdown(60);
        return { captchaResult: true, bizResult: true };
      } catch (err: any) {
        const result = captchaResultFromError(err);
        // The request is muted, so surface a business failure inline. A
        // captcha rejection refreshes the challenge instead, and useCaptcha
        // reports it once it stops retrying.
        if (result.captchaResult) {
          setError(result.message || t('verify_otp.error_resend'));
        }
        return result;
      } finally {
        setIsResending(false);
      }
    });
  };

  // Don't render if magic link is being verified
  if (magicToken && isVerifying) {
    return (
      <WrapperPage extra={<MetaPage />}>
        <div className="flex flex-col items-center justify-center gap-6 pt-10">
          <div className="flex flex-col items-center gap-2 text-center">
            <h1 className="text-2xl font-bold">{t('verify_otp.verifying')}</h1>
            <p className="text-balance text-sm text-muted-foreground">
              {t('verify_otp.verifying_description')}
            </p>
          </div>
        </div>
      </WrapperPage>
    );
  }

  if (!identifier) {
    return null;
  }

  return (
    <WrapperPage extra={<MetaPage />}>
      <div className="flex flex-col items-center gap-6 pt-10">
        <div className="flex flex-col items-center gap-2 text-center">
          <h1 className="text-2xl font-bold">{t('verify_otp.title')}</h1>
          <p className="text-balance text-sm text-muted-foreground">
            {t(
              isPhoneVerification
                ? 'verify_otp.description_phone'
                : 'verify_otp.description'
            )}{' '}
            <strong>{displayIdentifier}</strong>
          </p>
        </div>

        <div className="w-full max-w-sm">
          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={handleComplete}
            error={error}
            disabled={isVerifying}
          />
        </div>
        <CaptchaMount captcha={captcha} />

        <div className="flex flex-col items-center gap-3 w-full max-w-sm">
          <div className="text-sm text-muted-foreground">
            {t('verify_otp.didnt_receive')}{' '}
            <button
              onClick={event => {
                trackButtonClick('user_code_retry');
                const handleClick = handleResend;
                if (typeof handleClick === 'function') {
                  (handleClick as (value?: typeof event) => void)(event);
                }
              }}
              disabled={!canResend || isResending || captcha.running}
              className="text-primary hover:underline disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isResending
                ? t('verify_otp.resending')
                : canResend
                  ? t('verify_otp.resend')
                  : t('verify_otp.resend_countdown', { seconds: countdown })}
            </button>
          </div>

          <button
            onClick={event => {
              trackButtonClick('user_login_navigate');
              const handleClick = () =>
                navigate(
                  buildUrl(
                    '/user/login',
                    withInviteCode({
                      email: isPhoneVerification ? undefined : email,
                      phone: isPhoneVerification ? phone : undefined,
                      mode: isPhoneVerification ? 'phone' : 'email',
                      redirect,
                    })
                  )
                );
              if (typeof handleClick === 'function') {
                (handleClick as (value?: typeof event) => void)(event);
              }
            }}
            className="text-sm text-muted-foreground hover:underline"
          >
            {t('verify_otp.back_to_login')}
          </button>
        </div>
      </div>
    </WrapperPage>
  );
}
