import { AlertCircle, Check, XCircle } from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import { Button } from '@/components/Button';
import { Spinner } from '@/components/ui/Spinner';

import {
  clearCredentialAndRequireLogin,
  closeWechatWindow,
  completePageError,
  completeWechatOaOnboarding,
  completionFailure,
  hasStoredCredential,
  isMiniProgramEnvironment,
  isUnauthorized,
  prepareWechatCloseWindow,
  rebindWechatOaOnboarding,
  restartWechatOaOnboarding,
  switchAccountToOnboarding,
  type WechatOaCompleteError,
  type WechatOaCompleteResult,
  type WechatOaCompletionFailure,
} from './wechatOaComplete';
import WrapperPage from './WrapperPage';

type PageFailure = WechatOaCompleteError | WechatOaCompletionFailure;
type RowTone = 'success' | 'warning' | 'error';

interface Row {
  tone: RowTone;
  title: string;
  description: ReactNode;
}

function titleKey(result: WechatOaCompleteResult | null): string {
  if (!result) return 'wechat_oa_onboarding.title_failure';
  if (result.assistant.status === 'bound') {
    return 'wechat_oa_onboarding.title_bound';
  }
  if (
    result.assistant.status === 'select' ||
    result.assistant.status === 'create'
  ) {
    return 'wechat_oa_onboarding.title_success';
  }
  return 'wechat_oa_onboarding.title_failure';
}

function isRetryable(failure: PageFailure | null): boolean {
  return failure === 'unverified' || failure === 'unavailable';
}

function StatusRow({ tone, title, description }: Row) {
  const Icon =
    tone === 'success' ? Check : tone === 'warning' ? AlertCircle : XCircle;
  const toneClass =
    tone === 'success'
      ? 'bg-green-50 text-green-600'
      : tone === 'warning'
        ? 'bg-amber-50 text-amber-600'
        : 'bg-red-50 text-red-600';
  return (
    <div className="flex items-start gap-3 p-4 text-left">
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${toneClass}`}
      >
        <Icon className="h-5 w-5" />
      </span>
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium">{title}</p>
        <div className="text-sm text-muted-foreground">{description}</div>
      </div>
    </div>
  );
}

function InlineAction({
  onClick,
  disabled = false,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="font-medium text-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/**
 * The page the WeChat login/sign-up roundtrip lands on. It is a thin client:
 * the server links the WeChat login and continues the assistant binding, and
 * this page only reports the two results, offers the conflict actions and
 * closes the WebView.
 */
export default function WechatOaCompletePage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const urlError = completePageError(params.get('error'));
  const token = params.get('token');
  // Issued by mp-authorize to the mini program that proved the WeChat; the
  // mini program appends it to this page's URL.
  const mpProof = params.get('mp_proof') ?? undefined;
  const miniProgram = params.get('mp') === '1' || isMiniProgramEnvironment();
  const [result, setResult] = useState<WechatOaCompleteResult | null>(null);
  const [failure, setFailure] = useState<PageFailure | null>(urlError);
  const [retrying, setRetrying] = useState(false);
  const [rebinding, setRebinding] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [retryAction, setRetryAction] = useState<
    'complete' | 'rebind' | 'switch'
  >('complete');
  const started = useRef(false);

  const complete = useCallback(() => {
    setRetryAction('complete');
    return completeWechatOaOnboarding(token ?? '', mpProof)
      .then(setResult)
      .catch((error: unknown) => {
        if (isUnauthorized(error)) clearCredentialAndRequireLogin();
        else setFailure(completionFailure(error));
      });
  }, [token, mpProof]);

  const rebind = useCallback(() => {
    if (!token || rebinding) return;
    setRebinding(true);
    setFailure(null);
    setRetryAction('rebind');
    rebindWechatOaOnboarding(token, mpProof)
      .then(setResult)
      .catch((error: unknown) => {
        if (isUnauthorized(error)) clearCredentialAndRequireLogin();
        else setFailure(completionFailure(error));
      })
      .finally(() => setRebinding(false));
  }, [token, mpProof, rebinding]);

  const switchAccount = useCallback(() => {
    if (!token || switching) return;
    setSwitching(true);
    setFailure(null);
    setRetryAction('switch');
    restartWechatOaOnboarding(token, mpProof)
      .then(result => switchAccountToOnboarding(result.token, result.mp_proof))
      .catch((error: unknown) => {
        if (isUnauthorized(error)) clearCredentialAndRequireLogin();
        else setFailure(completionFailure(error));
      })
      .finally(() => setSwitching(false));
  }, [token, mpProof, switching]);

  useEffect(() => {
    if (!miniProgram) void prepareWechatCloseWindow();
  }, [miniProgram]);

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
    void complete();
  }, [token, urlError, complete]);

  // The pending row asks the user to bind from the service account; when they
  // come back, re-ask the server so the row reflects the new binding.
  const assistantPending = Boolean(
    result &&
    (result.assistant.status === 'select' ||
      result.assistant.status === 'create' ||
      result.assistant.status === 'blocked' ||
      result.assistant.status === 'paused')
  );

  useEffect(() => {
    if (!assistantPending || !token) return;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      completeWechatOaOnboarding(token, mpProof)
        .then(setResult)
        .catch((error: unknown) => {
          if (isUnauthorized(error)) clearCredentialAndRequireLogin();
          // A background refresh keeps the last result on other errors.
        });
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [assistantPending, token, mpProof]);

  const retry = () => {
    if (retryAction === 'rebind') {
      rebind();
      return;
    }
    if (retryAction === 'switch') {
      switchAccount();
      return;
    }
    if (!token || retrying) return;
    setRetrying(true);
    setFailure(null);
    void complete().finally(() => setRetrying(false));
  };

  const wechatRow = (): Row => {
    if (failure) {
      return {
        tone: 'error',
        title: t(`wechat_oa_onboarding.errors.${failure}.title`),
        description: (
          <>
            {t(`wechat_oa_onboarding.errors.${failure}.desc`)}
            {isRetryable(failure) && (
              <>
                {' '}
                <InlineAction
                  onClick={retry}
                  disabled={retrying || rebinding || switching}
                >
                  {t('wechat_oa_onboarding.wechat.retry')}
                </InlineAction>
              </>
            )}
          </>
        ),
      };
    }
    const wechat = result!.wechat;
    if (wechat.status === 'conflict_account') {
      return {
        tone: 'error',
        title: t('wechat_oa_onboarding.wechat.conflict_account_title'),
        description: (
          <>
            <InlineAction onClick={rebind} disabled={rebinding}>
              {t('wechat_oa_onboarding.wechat.bind_current')}
            </InlineAction>{' '}
            {t('wechat_oa_onboarding.wechat.or')}{' '}
            <InlineAction onClick={switchAccount} disabled={switching}>
              {t('wechat_oa_onboarding.wechat.switch_account')}
            </InlineAction>
          </>
        ),
      };
    }
    if (wechat.status === 'conflict_wechat') {
      return {
        tone: 'error',
        title: t('wechat_oa_onboarding.wechat.conflict_wechat_title'),
        description: (
          <InlineAction onClick={switchAccount} disabled={switching}>
            {t('wechat_oa_onboarding.wechat.switch_account')}
          </InlineAction>
        ),
      };
    }
    if (wechat.status === 'unverified') {
      return {
        tone: 'error',
        title: t('wechat_oa_onboarding.wechat.unverified_title'),
        description: (
          <>
            {t('wechat_oa_onboarding.wechat.unverified_desc')}{' '}
            <InlineAction onClick={retry} disabled={retrying}>
              {t('wechat_oa_onboarding.wechat.retry')}
            </InlineAction>
          </>
        ),
      };
    }
    return {
      tone: 'success',
      title: t('wechat_oa_onboarding.wechat.linked_title'),
      description: t('wechat_oa_onboarding.wechat.linked_desc'),
    };
  };

  const assistantRow = (): Row => {
    if (failure) {
      return {
        tone: 'warning',
        title: t('wechat_oa_onboarding.assistant.failure_title'),
        description: t('wechat_oa_onboarding.assistant.failure_desc'),
      };
    }
    if (!result || result.wechat.status === 'unverified') {
      return {
        tone: 'warning',
        title: t('wechat_oa_onboarding.assistant.unbound_title'),
        description: t('wechat_oa_onboarding.assistant.pending_reload_desc'),
      };
    }
    const assistant = result.assistant;
    const namespace = assistant.namespace_name ?? '';
    if (assistant.status === 'bound') {
      return {
        tone: 'success',
        title: t('wechat_oa_onboarding.assistant.bound_title'),
        description: t(
          result.created_personal_space
            ? 'wechat_oa_onboarding.assistant.bound_created_desc'
            : 'wechat_oa_onboarding.assistant.bound_desc',
          { namespace }
        ),
      };
    }
    if (assistant.status === 'select' || assistant.status === 'create') {
      return {
        tone: 'warning',
        title: t('wechat_oa_onboarding.assistant.pending_title'),
        description: t(
          assistant.status === 'select'
            ? 'wechat_oa_onboarding.assistant.select_desc'
            : 'wechat_oa_onboarding.assistant.create_desc'
        ),
      };
    }
    if (assistant.status === 'blocked') {
      return {
        tone: 'warning',
        title: t('wechat_oa_onboarding.assistant.unbound_title'),
        description: t('wechat_oa_onboarding.assistant.blocked_desc'),
      };
    }
    return {
      tone: assistant.reason === 'openid_bound_elsewhere' ? 'error' : 'warning',
      title: t('wechat_oa_onboarding.assistant.unbound_title'),
      description: t(
        assistant.reason === 'openid_bound_elsewhere'
          ? 'wechat_oa_onboarding.assistant.elsewhere_desc'
          : 'wechat_oa_onboarding.assistant.paused_desc'
      ),
    };
  };

  const showCard = Boolean(result || failure);

  return (
    <WrapperPage useCard={false}>
      <div className="flex w-full max-w-sm flex-col items-center gap-6 text-center">
        {showCard && (
          <h1 className="text-2xl font-semibold">{t(titleKey(result))}</h1>
        )}
        {showCard ? (
          <div className="w-full divide-y rounded-xl border">
            <StatusRow {...wechatRow()} />
            <StatusRow {...assistantRow()} />
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2">
            <Spinner />
            {t('wechat_oa_onboarding.loading')}
          </div>
        )}
        <div className="flex w-full flex-col items-center gap-2">
          <Button
            className="w-full"
            type="button"
            onClick={() => closeWechatWindow()}
          >
            {t('wechat_oa_onboarding.return_button')}
          </Button>
          <p className="text-xs text-muted-foreground">
            {miniProgram
              ? t('wechat_oa_onboarding.return_hint_mp')
              : t('wechat_oa_onboarding.return_hint')}
          </p>
        </div>
      </div>
    </WrapperPage>
  );
}
