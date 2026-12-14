import { captureDialogOpen } from './dialogAnalytics';

// Apple owns the cross-origin window. Count only a window the browser actually
// opened during the SDK call. A blocked or unobservable popup is not an open.
export function observeAppleAuthorization<T>(
  mode: 'login' | 'register' | 'bind',
  signIn: () => T
): T {
  const open = window.open;
  let observed = false;
  window.open = function (...args) {
    const popup = open.apply(window, args);
    if (!observed && popup && popup !== window && !popup.closed) {
      observed = true;
      captureDialogOpen('apple_authorization_dialog', { mode });
    }
    return popup;
  };
  try {
    return signIn();
  } finally {
    window.open = open;
  }
}
