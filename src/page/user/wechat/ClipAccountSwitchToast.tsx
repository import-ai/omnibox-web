import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { takeClipAccountSwitch } from './clipAccountSwitch';

export default function ClipAccountSwitchToast({
  pathname,
  userId,
}: {
  pathname: string;
  userId: string | null;
}) {
  const { t } = useTranslation();
  const [nickname, setNickname] = useState<string | null>(null);

  const seen = useRef<string | undefined>(undefined);
  useEffect(() => {
    const key = JSON.stringify([pathname, userId]);
    if (seen.current === key) return;
    seen.current = key;
    const next = takeClipAccountSwitch(pathname, userId);
    setNickname(next);
  }, [pathname, userId]);

  useEffect(() => {
    if (!nickname) return;
    const timer = window.setTimeout(() => setNickname(null), 2000);
    return () => window.clearTimeout(timer);
  }, [nickname]);

  if (!nickname) return null;
  return (
    <div
      role="status"
      className="pointer-events-none fixed top-1/2 left-1/2 z-50 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-foreground px-4 py-2 text-center text-sm break-words text-background shadow-md"
    >
      {t('login.clip_account_switched', { nickname })}
    </div>
  );
}
