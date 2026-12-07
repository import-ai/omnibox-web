const KEY = 'omnibox.miniProgram.clipEntry';
const ENTRY = /^v3\.[A-Za-z0-9_-]{43}$/;

export function rememberClipReopenEntry(code: string | null) {
  try {
    if (code && ENTRY.test(code)) sessionStorage.setItem(KEY, code);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage may be unavailable in the embedding browser.
  }
}

export function readClipReopenEntry(): string | null {
  try {
    const code = sessionStorage.getItem(KEY);
    return code && ENTRY.test(code) ? code : null;
  } catch {
    return null;
  }
}
