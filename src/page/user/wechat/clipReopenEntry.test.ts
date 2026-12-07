/** @jest-environment jsdom */

import {
  readClipReopenEntry,
  rememberClipReopenEntry,
} from './clipReopenEntry';

it('retains only the reusable entry across page navigation, not a WeChat proof', () => {
  const code = 'v3.' + 'A'.repeat(43);
  rememberClipReopenEntry(code);
  expect(readClipReopenEntry()).toBe(code);
  rememberClipReopenEntry(code + '&wx_code=old-proof');
  expect(readClipReopenEntry()).toBeNull();
  rememberClipReopenEntry('v2.' + 'A'.repeat(43));
  expect(readClipReopenEntry()).toBeNull();
});
