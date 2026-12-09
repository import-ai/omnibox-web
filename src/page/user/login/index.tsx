import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { TooltipProvider } from '@/components/tooltip';
import { Spinner } from '@/components/ui/Spinner';
import {
  type AuthTraceHeaders,
  captureAuthButton,
} from '@/lib/productAnalytics';
import { isValidInviteCode } from '@/page/inviteReferral/registrationPolicy';
import { getAuthSuccessRedirect } from '@/page/user/authRedirect';

import {
  AgreementCheckbox,
  AgreementConsentProvider,
} from '../AgreementConsent';
import Apple from '../apple';
import { Available } from '../available';
import Email from '../email';
import Google from '../google';
import Phone from '../phone';
import { hasLocalCredential, removeGlobalCredential } from '../util';
import WeChat from '../wechat';
import { useH5WechatAuthPoll } from '../wechat/h5WechatAuthSync';
import Scan from '../wechat/Scan';
import { isMiniProgramOnboardingRedirect } from '../wechatOaPaths';
import WrapperPage from '../WrapperPage';
import { LoginForm } from './LoginForm';

export type ContactMethod = 'email' | 'phone';
export type AuthMethod = 'otp' | 'password';

export default function LoginPage() {
  const [scan, setScan] = useState<{ headers?: AuthTraceHeaders }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const hideExternalOauth = isMiniProgramOnboardingRedirect(
    params.get('redirect')
  );
  const [hasStoredCredential] = useState(() => {
    if (params.get('switch') === '1') removeGlobalCredential();
    return hasLocalCredential();
  });
  const hasExistingSession =
    hasStoredCredential && !isValidInviteCode(params.get('invite_code') ?? '');
  const modeParam = params.get('mode');

  const getInitialContactMethod = (): ContactMethod => {
    if (modeParam === 'email') return 'email';
    return 'phone';
  };

  // Get initial auth method from URL params
  const getInitialAuthMethod = (): AuthMethod => {
    return 'otp';
  };

  const [contactMethod, setContactMethod] = useState<ContactMethod>(
    getInitialContactMethod
  );
  const [authMethod, setAuthMethod] =
    useState<AuthMethod>(getInitialAuthMethod);

  useH5WechatAuthPoll();

  useEffect(() => {
    if (!hasExistingSession) {
      return;
    }

    void getAuthSuccessRedirect(params.get('redirect')).then(target => {
      navigate(target, { replace: true });
    });
  }, [hasExistingSession, navigate, params]);

  if (hasExistingSession) {
    return (
      <WrapperPage useCard={false}>
        <div className="flex font-bold gap-2 justify-center items-center">
          <Spinner />
          {t('login.authorizing')}
        </div>
      </WrapperPage>
    );
  }

  return (
    <AgreementConsentProvider
      scopeKey={`${contactMethod}:${authMethod}:${params.toString()}`}
    >
      <WrapperPage layout="split" extra={<AgreementCheckbox />} showAppDownload>
        {scan ? (
          <Scan headers={scan.headers} onScan={() => setScan(undefined)} />
        ) : (
          <LoginForm
            contactMethod={contactMethod}
            authMethod={authMethod}
            setAuthMethod={setAuthMethod}
          >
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
                            onClick={() => {
                              captureAuthButton('login', 'email');
                              setContactMethod('email');
                            }}
                            mode="login"
                            iconOnly
                          />
                        ) : (
                          <Phone
                            onClick={() => {
                              captureAuthButton('login', 'phone');
                              setContactMethod('phone');
                            }}
                            mode="login"
                            iconOnly
                          />
                        )}
                        {!hideExternalOauth && available.wechat && (
                          <WeChat
                            onScan={headers => setScan({ headers })}
                            iconOnly
                          />
                        )}
                        {!hideExternalOauth && available.google && (
                          <Google iconOnly />
                        )}
                        {!hideExternalOauth && available.apple && (
                          <Apple iconOnly />
                        )}
                      </div>
                    </TooltipProvider>
                  </div>
                );
              }}
            </Available>
          </LoginForm>
        )}
      </WrapperPage>
    </AgreementConsentProvider>
  );
}
