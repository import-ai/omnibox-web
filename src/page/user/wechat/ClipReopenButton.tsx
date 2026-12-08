import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  isMiniProgramEnvironment,
  reopenMiniProgramClip,
} from '../wechatOaComplete';
import { readClipReopenEntry } from './clipReopenEntry';

export default function ClipReopenButton() {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const code = isMiniProgramEnvironment() ? readClipReopenEntry() : null;
  if (!code) return null;

  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2">
      {failed && <p role="status">{t('login.clip_reopen_failed')}</p>}
      <button
        type="button"
        disabled={pending}
        className="rounded-md border bg-background px-3 py-2 text-sm shadow"
        onClick={() => {
          setPending(true);
          setFailed(false);
          void reopenMiniProgramClip(code)
            .catch(() => setFailed(true))
            .finally(() => setPending(false));
        }}
      >
        {t('login.clip_reopen')}
      </button>
    </div>
  );
}
