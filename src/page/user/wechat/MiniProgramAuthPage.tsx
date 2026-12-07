import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Spinner } from '@/components/ui/Spinner';

import {
  isMiniProgramEnvironment,
  reopenMiniProgramClip,
} from '../wechatOaComplete';
import WrapperPage from '../WrapperPage';
import { completeClipSignIn } from './clipSignIn';
import { completeMiniProgramSignIn } from './miniProgramSignIn';

function getHashParams(): URLSearchParams {
  return new URLSearchParams(window.location.hash.replace(/^#/, ''));
}

export default function MiniProgramAuthPage() {
  const { t } = useTranslation();

  const started = useRef(false);
  const retryEntry = useRef<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const [clipFailed, setClipFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = getHashParams();
    if (params.has('clip_code')) {
      const clipCode = params.get('clip_code');
      const wxCode = params.get('wx_code');
      if (clipCode && /^v3\.[A-Za-z0-9_-]{43}$/.test(clipCode))
        retryEntry.current = clipCode;
      history.replaceState(
        history.state,
        '',
        location.pathname + location.search
      );
      if (!clipCode) {
        setClipFailed(true);
        return;
      }
      void completeClipSignIn(clipCode, wxCode)
        .then(target => location.replace(target))
        .catch(() => setClipFailed(true));
      return;
    }

    const uid = params.get('uid');
    const token = params.get('token');
    const redirect = params.get('redirect');

    if (!uid || !token) {
      location.replace('/user/login');
      return;
    }

    void completeMiniProgramSignIn(uid, token, redirect)
      .then(target => {
        location.replace(target);
      })
      .catch(() => {
        location.replace('/user/login');
      });
  }, []);

  if (clipFailed) {
    return (
      <WrapperPage useCard={false}>
        <p className="text-center text-sm" role="status">
          {t('login.clip_login_failed')}
        </p>
        {retryEntry.current && isMiniProgramEnvironment() && (
          <button
            type="button"
            disabled={retrying}
            className="text-center text-sm underline"
            onClick={() => {
              const entry = retryEntry.current;
              if (!entry || retrying) return;
              setRetrying(true);
              setRetryFailed(false);
              void reopenMiniProgramClip(entry).catch(() => {
                setRetryFailed(true);
                setRetrying(false);
              });
            }}
          >
            {t('login.clip_reopen')}
          </button>
        )}
        {retryFailed && <p role="status">{t('login.clip_reopen_failed')}</p>}
        <a className="text-center text-sm underline" href="/">
          {t('login.product_name')}
        </a>
      </WrapperPage>
    );
  }

  return (
    <WrapperPage useCard={false}>
      <div className="flex font-bold gap-2 justify-center items-center">
        <Spinner />
        {t('login.authorizing')}
      </div>
    </WrapperPage>
  );
}
