const TOAST_KEY = 'wechat-clip-account-switch';
interface AccountSwitch {
  userId: string;
  nickname: string;
  path: string;
  expiresAt: number;
}

export function rememberClipAccountSwitch(
  notice: Omit<AccountSwitch, 'expiresAt'>
) {
  try {
    sessionStorage.setItem(
      TOAST_KEY,
      JSON.stringify({ ...notice, expiresAt: Date.now() + 30_000 })
    );
  } catch {
    // Storage can be disabled; the successful sign-in should still navigate.
  }
}

export function takeClipAccountSwitch(path: string, userId: string | null) {
  try {
    const raw = sessionStorage.getItem(TOAST_KEY);
    if (!raw || !userId) return null;
    const notice = JSON.parse(raw) as AccountSwitch;
    if (notice.expiresAt <= Date.now()) {
      sessionStorage.removeItem(TOAST_KEY);
    } else if (notice.path === path && notice.userId === userId) {
      sessionStorage.removeItem(TOAST_KEY);
      return notice.nickname;
    }
  } catch {
    return null;
  }
  return null;
}
