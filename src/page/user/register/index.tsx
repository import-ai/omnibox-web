import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { TooltipProvider } from '@/components/tooltip';
import {
  type AuthTraceHeaders,
  captureAuthButton,
} from '@/lib/productAnalytics';
import { isValidInviteCode } from '@/page/inviteReferral/registrationPolicy';

import {
  AgreementCheckbox,
  AgreementConsentProvider,
} from '../AgreementConsent';
import Apple from '../apple';
import { Available } from '../available';
import Email from '../email';
import Google from '../google';
import Phone from '../phone';
import { hasLocalCredential } from '../util';
import WeChat from '../wechat';
import { useH5WechatAuthPoll } from '../wechat/h5WechatAuthSync';
import Scan from '../wechat/Scan';
import {
  isMiniProgramOnboardingRedirect,
  wechatOaOnboardingRedirectTarget,
} from '../wechatOaPaths';
import WrapperPage from '../WrapperPage';
import { RegisterForm } from './RegisterForm';

export type ContactMethod = 'email' | 'phone';

export default function RegisterPage() {
  const [scan, setScan] = useState<{ headers?: AuthTraceHeaders }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const modeParam = params.get('mode');
  const hideExternalOauth = isMiniProgramOnboardingRedirect(
    params.get('redirect')
  );

  const getInitialContactMethod = (): ContactMethod => {
    if (modeParam === 'email') return 'email';
    return 'phone';
  };

  const [contactMethod, setContactMethod] = useState<ContactMethod>(
    getInitialContactMethod
  );

  useH5WechatAuthPoll();

  const switchContactMethod = (method: ContactMethod) => {
    captureAuthButton('register', method);
    setContactMethod(method);
  };

  useEffect(() => {
    // Layout verifies the authenticated account for invitation links.
    if (isValidInviteCode(params.get('invite_code') ?? '')) return;
    if (hasLocalCredential()) {
      // The onboarding completion page needs the stored credential to reuse
      // or clear it; a bare `/` would drop the onboarding context.
      const onboardingTarget = wechatOaOnboardingRedirectTarget(
        params.get('redirect')
      );
      navigate(onboardingTarget ?? '/', { replace: true });
    }
  }, [navigate, params]);

  return (
    <AgreementConsentProvider
      scopeKey={`${contactMethod}:${params.toString()}`}
    >
      <WrapperPage layout="split" extra={<AgreementCheckbox />} showAppDownload>
        {scan ? (
          <Scan headers={scan.headers} onScan={() => setScan(undefined)} />
        ) : (
          <RegisterForm contactMethod={contactMethod}>
            <Available>
              {available => {
                return (
                  <div className="grid gap-6">
                    {!hideExternalOauth && (
                      <div className="after:border-border relative text-center text-sm after:absolute after:inset-0 after:top-1/2 after:z-0 after:flex after:items-center after:border-t">
                        <span className="bg-background text-muted-foreground relative z-10 px-2">
                          {t('login.or_continue')}
                        </span>
                      </div>
                    )}
                    <TooltipProvider>
                      <div className="grid grid-cols-4 gap-2">
                        {contactMethod === 'phone' ? (
                          <Email
                            onClick={() => switchContactMethod('email')}
                            mode="register"
                            iconOnly
                          />
                        ) : (
                          <Phone
                            onClick={() => switchContactMethod('phone')}
                            mode="register"
                            iconOnly
                          />
                        )}
                        {!hideExternalOauth && available.wechat && (
                          <WeChat
                            onScan={headers => setScan({ headers })}
                            mode="register"
                            iconOnly
                          />
                        )}
                        {!hideExternalOauth && available.google && (
                          <Google mode="register" iconOnly />
                        )}
                        {!hideExternalOauth && available.apple && (
                          <Apple mode="register" iconOnly />
                        )}
                      </div>
                    </TooltipProvider>
                  </div>
                );
              }}
            </Available>
          </RegisterForm>
        )}
      </WrapperPage>
    </AgreementConsentProvider>
  );
}
