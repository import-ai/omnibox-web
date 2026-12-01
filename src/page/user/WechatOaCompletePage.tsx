import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import { Button } from '@/components/Button';
import { Spinner } from '@/components/ui/Spinner';

import {
  clearCredentialAndRequireLogin,
  closeWechatWindow,
  completePageError,
  completeWechatOaOnboarding,
  hasStoredCredential,
  isUnauthorized,
  prepareWechatCloseWindow,
  type WechatOaCompleteError,
  type WechatOaCompleteResult,
} from './wechatOaComplete';
import WrapperPage from './WrapperPage';

function assistantCopyKey(result: WechatOaCompleteResult): string {
  const assistant = result.assistant;
  if (assistant.status === 'paused') {
    return assistant.reason === 'openid_bound_elsewhere'
      ? 'paused_openid_bound_elsewhere'
      : 'paused';
  }
  if (assistant.status === 'bound') {
    return result.created_personal_space ? 'bound_created' : 'bound';
  }
  if (assistant.status === 'blocked') return 'blocked';
  // select and create both leave the user in the official account.
  return 'select';
}

/**
 * The page the in-WeChat login/sign-up roundtrip lands on. It is a thin
 * client: the server links the WeChat login and continues the assistant
 * binding, and this page only reports the two results and closes the WebView.
 */
export default function WechatOaCompletePage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const urlError = completePageError(params.get('error'));
  const token = params.get('token');
  const [result, setResult] = useState<WechatOaCompleteResult | null>(null);
  const [failure, setFailure] = useState<WechatOaCompleteError | null>(
    urlError
  );
  const [retrying, setRetrying] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    void prepareWechatCloseWindow();
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (urlError) return;
    if (!token) {
      setFailure('expired');
      return;
    }
    if (!hasStoredCredential()) {
      clearCredentialAndRequireLogin();
      return;
    }
    void completeWechatOaOnboarding(token)
      .then(setResult)
      .catch((error: unknown) => {
        if (isUnauthorized(error)) clearCredentialAndRequireLogin();
        else setFailure('expired');
      });
  }, [token, urlError]);

  const retry = () => {
    if (!token || retrying) return;
    setRetrying(true);
    setFailure(null);
    void completeWechatOaOnboarding(token)
      .then(setResult)
      .catch((error: unknown) => {
        if (isUnauthorized(error)) clearCredentialAndRequireLogin();
        else setFailure('expired');
      })
      .finally(() => setRetrying(false));
  };

  const renderResult = (value: WechatOaCompleteResult) => {
    const assistantKey = assistantCopyKey(value);
    const namespace = value.assistant.namespace_name ?? '';
    return (
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-medium">
            {t('wechat_oa_onboarding.title_wechat')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(`wechat_oa_onboarding.wechat.${value.wechat.status}`)}
          </p>
          {value.wechat.status === 'unverified' && (
            <Button
              type="button"
              variant="outline"
              loading={retrying}
              onClick={retry}
            >
              {t('wechat_oa_onboarding.retry')}
            </Button>
          )}
        </section>
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-medium">
            {t('wechat_oa_onboarding.title_assistant')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(`wechat_oa_onboarding.assistant.${assistantKey}`, { namespace })}
          </p>
        </section>
      </div>
    );
  };

  return (
    <WrapperPage useCard={false}>
      <div className="flex w-full max-w-sm flex-col items-center gap-6 text-center">
        {failure ? (
          <p className="text-sm text-muted-foreground">
            {t(`wechat_oa_onboarding.errors.${failure}`)}
          </p>
        ) : result ? (
          renderResult(result)
        ) : (
          <div className="flex items-center justify-center gap-2">
            <Spinner />
            {t('wechat_oa_onboarding.loading')}
          </div>
        )}
        <div className="flex flex-col items-center gap-2">
          <Button type="button" onClick={() => closeWechatWindow()}>
            {t('wechat_oa_onboarding.return_button')}
          </Button>
          <p className="text-xs text-muted-foreground">
            {t('wechat_oa_onboarding.return_hint')}
          </p>
        </div>
      </div>
    </WrapperPage>
  );
}
