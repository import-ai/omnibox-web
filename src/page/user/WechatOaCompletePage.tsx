import { AlertCircle, Check, XCircle } from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import { Button } from '@/components/Button';
import { Spinner } from '@/components/ui/Spinner';

import { establishServerSession } from './session';
import { CREDENTIAL_CHANGED_EVENT } from './util';
import {
  buildNativeResultKey,
  buildNativeResultPath,
  clearCredentialAndRequireLogin,
  clearNativeResultRedirectKey,
  closeWechatWindow,
  completePageError,
  completeWechatOaOnboarding,
  completionFailure,
  dropHandoffParam,
  hasStoredCredential,
  isHandoffRedeemed,
  isMiniProgramEnvironment,
  isNativeSuccessResult,
  isUnauthorized,
  markHandoffRedeemed,
  markNativeResultRedirectKey,
  normalizeResultLanguage,
  prepareMiniProgramReturn,
  prepareWechatCloseWindow,
  readHandoffFromHistory,
  readHandoffToken,
  readNativeResultRedirectKey,
  readRecoverableHandoff,
  rebindWechatOaOnboarding,
  redeemWechatOaHandoff,
  redirectToMiniProgramResult,
  rememberCurrentHandoff,
  restartWechatOaOnboarding,
  returnToWechatChat,
  storeHandoffToken,
  switchAccountToOnboarding,
  type WechatOaCompleteError,
  type WechatOaCompleteResult,
  type WechatOaCompletionFailure,
} from './wechatOaComplete';
import WrapperPage from './WrapperPage';

type PageFailure = WechatOaCompleteError | WechatOaCompletionFailure;
type RowTone = 'success' | 'warning' | 'error';

const RETURN_REDIRECT_COOLDOWN_MS = 1000;

interface Row {
  tone: RowTone;
  title: string;
  description: ReactNode;
}

function titleKey(result: WechatOaCompleteResult | null): string {
  if (!result) return 'wechat_oa_onboarding.title_failure';
  // Only a linked WeChat can produce a success screen; a login conflict keeps
  // its failure title even if the assistant row would otherwise be pending.
  if (result.wechat.status !== 'linked') {
    return 'wechat_oa_onboarding.title_failure';
  }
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
  action,
  onClick,
  disabled = false,
  children,
}: {
  action: 'retry' | 'bind_current' | 'switch_account';
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-product-button={action}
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
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  const urlError = completePageError(params.get('error'));
  // The one-time handoff code: the session token and the mini program proof
  // never travel in this page's URL (nginx logs full request URIs and
  // Referer headers). After a redeem the code is dropped from the address bar
  // but kept in the tab's history state, so a refresh still finds it, and in a
  // per-tab pointer so the return from the login page finds it too.
  const handoff =
    params.get('handoff') ??
    readHandoffFromHistory() ??
    readRecoverableHandoff() ??
    undefined;
  const miniProgram = params.get('mp') === '1' || isMiniProgramEnvironment();
  const language = normalizeResultLanguage(i18n?.language ?? params.get('lng'));
  const [token, setToken] = useState<string | null>(null);
  const [result, setResult] = useState<WechatOaCompleteResult | null>(null);
  const [failure, setFailure] = useState<PageFailure | null>(urlError);
  const [retrying, setRetrying] = useState(false);
  const [rebinding, setRebinding] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [retryAction, setRetryAction] = useState<
    'complete' | 'rebind' | 'switch' | 'session'
  >('complete');
  const started = useRef(false);
  const startedComplete = useRef(false);
  const exchangeAbortRef = useRef<AbortController | null>(null);
  const beginning = useRef(false);
  const mountedRef = useRef(false);
  const returningRef = useRef(false);
  const returnCooldownRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nativeResultAttemptedRef = useRef<string | null>(null);
  const nativeBoundResult =
    miniProgram && !failure && result && isNativeSuccessResult(result)
      ? result
      : null;
  const nativeResultPath = nativeBoundResult
    ? buildNativeResultPath(nativeBoundResult, language)
    : null;
  const nativeResultKey = nativeBoundResult
    ? buildNativeResultKey(nativeBoundResult, handoff, language)
    : null;

  const complete = useCallback(() => {
    if (!token) return Promise.resolve();
    setRetryAction('complete');
    return completeWechatOaOnboarding(token)
      .then(result => {
        if (!mountedRef.current) return;
        setResult(result);
      })
      .catch((error: unknown) => {
        if (!mountedRef.current) return;
        if (isUnauthorized(error)) clearCredentialAndRequireLogin();
        else setFailure(completionFailure(error));
      });
  }, [token]);

  const rebind = useCallback(() => {
    if (!token || rebinding) return;
    setRebinding(true);
    setFailure(null);
    setRetryAction('rebind');
    rebindWechatOaOnboarding(token)
      .then(result => {
        if (!mountedRef.current) return;
        setResult(result);
      })
      .catch((error: unknown) => {
        if (!mountedRef.current) return;
        if (isUnauthorized(error)) clearCredentialAndRequireLogin();
        else setFailure(completionFailure(error));
      })
      .finally(() => {
        if (!mountedRef.current) return;
        setRebinding(false);
      });
  }, [token, rebinding]);

  const switchAccount = useCallback(() => {
    if (!token || switching) return;
    setSwitching(true);
    setFailure(null);
    setRetryAction('switch');
    restartWechatOaOnboarding(token)
      .then(result => {
        if (!mountedRef.current) return;
        switchAccountToOnboarding(result.token, result.handoff);
      })
      .catch((error: unknown) => {
        if (!mountedRef.current) return;
        if (isUnauthorized(error)) clearCredentialAndRequireLogin();
        else setFailure(completionFailure(error));
      })
      .finally(() => {
        if (!mountedRef.current) return;
        setSwitching(false);
      });
  }, [token, switching]);

  const attemptMiniProgramRedirect = useCallback(
    (
      run: (onFail: () => void) => Promise<boolean>,
      onFail?: () => void
    ): boolean => {
      if (returningRef.current) return false;
      returningRef.current = true;
      let failed = false;
      const release = () => {
        if (returnCooldownRef.current !== null) {
          clearTimeout(returnCooldownRef.current);
          returnCooldownRef.current = null;
        }
        returningRef.current = false;
      };
      void run(() => {
        failed = true;
        release();
        onFail?.();
      })
        .catch(() => false)
        .then(invoked => {
          if (!mountedRef.current) return;
          if (!invoked) {
            release();
            return;
          }
          if (failed) return;
          returnCooldownRef.current = setTimeout(() => {
            returnCooldownRef.current = null;
            if (!mountedRef.current) return;
            returningRef.current = false;
          }, RETURN_REDIRECT_COOLDOWN_MS);
        });
      return true;
    },
    []
  );

  useEffect(() => {
    if (miniProgram) void prepareMiniProgramReturn();
    else void prepareWechatCloseWindow();
  }, [miniProgram]);

  useEffect(() => {
    if (!nativeBoundResult || !nativeResultPath || !nativeResultKey) return;
    if (nativeResultAttemptedRef.current === nativeResultKey) return;
    if (readNativeResultRedirectKey() === nativeResultKey) return;
    nativeResultAttemptedRef.current = nativeResultKey;
    markNativeResultRedirectKey(nativeResultKey);
    attemptMiniProgramRedirect(
      onFail =>
        redirectToMiniProgramResult(nativeBoundResult, language, { onFail }),
      () => {
        clearNativeResultRedirectKey(nativeResultKey);
        if (nativeResultAttemptedRef.current === nativeResultKey) {
          nativeResultAttemptedRef.current = null;
        }
      }
    );
  }, [
    attemptMiniProgramRedirect,
    language,
    nativeBoundResult,
    nativeResultKey,
    nativeResultPath,
  ]);

  const begin = useCallback(async () => {
    if (!mountedRef.current) return;
    if (beginning.current) return;
    if (!handoff) {
      setFailure('expired');
      return;
    }
    if (!hasStoredCredential()) {
      clearCredentialAndRequireLogin();
      return;
    }
    beginning.current = true;
    exchangeAbortRef.current?.abort();
    const controller = new AbortController();
    exchangeAbortRef.current = controller;
    const bearerAtStart = localStorage.getItem('token');
    const isStillCurrent = () =>
      exchangeAbortRef.current === controller &&
      !controller.signal.aborted &&
      localStorage.getItem('token') === bearerAtStart;
    let exchangeError: unknown = null;
    try {
      // The onboarding endpoints read the session cookie before the bearer,
      // so an old account's cookie must be replaced before redeem or complete
      // can run; only this awaited exchange can set the new cookie.
      await establishServerSession(controller.signal);
    } catch (error) {
      exchangeError = error;
    }
    beginning.current = false;
    if (!mountedRef.current) return;
    if (!isStillCurrent()) {
      // The credential changed in this tab or another one while the exchange
      // was in flight: its outcome belongs to the previous session.
      exchangeAbortRef.current = null;
      setRetryAction('session');
      setFailure('unavailable');
      return;
    }
    exchangeAbortRef.current = null;
    if (exchangeError) {
      if (isUnauthorized(exchangeError)) {
        clearCredentialAndRequireLogin();
        return;
      }
      setRetryAction('session');
      setFailure('unavailable');
      return;
    }
    const cached = readHandoffToken(handoff);
    if (cached && isHandoffRedeemed(handoff)) {
      dropHandoffParam(handoff);
      setToken(cached);
      return;
    }
    redeemWechatOaHandoff(handoff)
      .then(result => {
        // The server may have consumed the code even if the page unmounted
        // before this response; keep the per-code recovery record so a
        // same-tab return can resume.
        storeHandoffToken(handoff, result.token);
        markHandoffRedeemed(handoff);
        if (!mountedRef.current) return;
        dropHandoffParam(handoff);
        setToken(result.token);
      })
      .catch((error: unknown) => {
        if (isUnauthorized(error)) {
          // A stale JWT makes redeem 401; the handoff is still in the URL (or
          // the tab pointer), so clear the credential and let the login return
          // redeem it.
          if (!mountedRef.current) return;
          clearCredentialAndRequireLogin();
          return;
        }
        if (cached) {
          // The code was not consumed in time to be useful here, but the
          // cached session token is; do not retry a dead code on a reload.
          markHandoffRedeemed(handoff);
          if (!mountedRef.current) return;
          dropHandoffParam(handoff);
          setToken(cached);
          return;
        }
        if (!mountedRef.current) return;
        setFailure('expired');
      });
  }, [handoff]);

  useLayoutEffect(() => {
    // A layout cleanup runs in the mutation phase of the unmount commit, so
    // this flag is false before any promise continuation can observe the old
    // mount state; a passive cleanup would run after the commit.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      exchangeAbortRef.current?.abort();
      exchangeAbortRef.current = null;
      if (returnCooldownRef.current !== null) {
        clearTimeout(returnCooldownRef.current);
        returnCooldownRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (urlError) return;
    if (!handoff) {
      setFailure('expired');
      return;
    }
    rememberCurrentHandoff(handoff);
    void begin();
  }, [begin, handoff, urlError]);

  useEffect(() => {
    // A credential change in this tab or another one makes the session being
    // exchanged belong to the previous account. Abort it; the bearer snapshot
    // in begin() drops any response that still arrives.
    const abortExchange = () => {
      exchangeAbortRef.current?.abort();
      exchangeAbortRef.current = null;
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'uid' || event.key === 'token') abortExchange();
    };
    window.addEventListener(CREDENTIAL_CHANGED_EVENT, abortExchange);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(CREDENTIAL_CHANGED_EVENT, abortExchange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    if (!token || startedComplete.current) return;
    startedComplete.current = true;
    void complete();
  }, [token, complete]);

  // The pending row asks the user to bind from the service account; when they
  // come back, re-ask the server so the row reflects the new binding. Conflict
  // screens (conflict_account / conflict_wechat) never become bindable this
  // way, so they do not re-post.
  const assistantPending = Boolean(
    result &&
    (result.assistant.status === 'select' ||
      result.assistant.status === 'create' ||
      result.assistant.status === 'blocked')
  );

  useEffect(() => {
    if (!assistantPending || !token) return;
    const refresh = () => {
      // The listener is removed by a passive cleanup that a transition commit
      // can defer; an event dispatched after the unmount commit must not start
      // a request.
      if (!mountedRef.current) return;
      if (document.visibilityState !== 'visible') return;
      completeWechatOaOnboarding(token)
        .then(result => {
          if (!mountedRef.current) return;
          setResult(result);
        })
        .catch((error: unknown) => {
          if (!mountedRef.current) return;
          if (isUnauthorized(error)) clearCredentialAndRequireLogin();
          // A background refresh keeps the last result on other errors.
        });
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [assistantPending, token]);

  const retry = () => {
    if (retryAction === 'rebind') {
      rebind();
      return;
    }
    if (retryAction === 'switch') {
      switchAccount();
      return;
    }
    if (retryAction === 'session') {
      if (retrying) return;
      setRetrying(true);
      setFailure(null);
      void begin().finally(() => {
        if (!mountedRef.current) return;
        setRetrying(false);
      });
      return;
    }
    if (!token || retrying) return;
    setRetrying(true);
    setFailure(null);
    void complete().finally(() => {
      if (!mountedRef.current) return;
      setRetrying(false);
    });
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
                  action="retry"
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
            <InlineAction
              action="bind_current"
              onClick={rebind}
              disabled={rebinding}
            >
              {t('wechat_oa_onboarding.wechat.bind_current')}
            </InlineAction>{' '}
            {t('wechat_oa_onboarding.wechat.or')}{' '}
            <InlineAction
              action="switch_account"
              onClick={switchAccount}
              disabled={switching}
            >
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
          <InlineAction
            action="switch_account"
            onClick={switchAccount}
            disabled={switching}
          >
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
            <InlineAction action="retry" onClick={retry} disabled={retrying}>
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

  const returnToChat = () => {
    if (!miniProgram) {
      closeWechatWindow();
      return;
    }
    if (nativeBoundResult && nativeResultPath && nativeResultKey) {
      nativeResultAttemptedRef.current = nativeResultKey;
      markNativeResultRedirectKey(nativeResultKey);
      attemptMiniProgramRedirect(
        onFail =>
          redirectToMiniProgramResult(nativeBoundResult, language, { onFail }),
        () => {
          clearNativeResultRedirectKey(nativeResultKey);
          if (nativeResultAttemptedRef.current === nativeResultKey) {
            nativeResultAttemptedRef.current = null;
          }
        }
      );
      return;
    }
    attemptMiniProgramRedirect(() => returnToWechatChat());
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
          <Button className="w-full" type="button" onClick={returnToChat}>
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
