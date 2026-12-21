/** @jest-environment jsdom */
import posthog from 'posthog-js';

import {
  atomicProperties,
  captureAtomic,
  httpRoute,
  isAtomicRequest,
  isPageUnloading,
  observePageActivity,
  requestOutcome,
} from './atomicEvents';
import { installButtonTracking } from './buttonInteraction';
import { capturePageView } from './pageViews';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(() => ({ uuid: 'atomic-uuid' })),
}));
const capture = posthog.capture as jest.Mock;

beforeEach(() => {
  capture.mockClear();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  capturePageView('chat_home_page', {}, location.pathname);
});
afterEach(() => jest.restoreAllMocks());

it('keeps only schema properties and valid enum values', () => {
  expect(
    atomicProperties('dialog_close', {
      dialog_id: 'paywall_dialog',
      reason: 'swipe' as never,
      // @ts-expect-error business fields are not part of the event
      scene: 'credits_limit',
    })
  ).toEqual({
    dialog_id: 'paywall_dialog',
    page_id: 'chat_home_page',
    page_name: '对话首页',
  });
  expect(
    atomicProperties('page_active_ended', {
      active_ms: 12.6,
      reason: 'blur',
      segment_id: '',
    })
  ).toMatchObject({ active_ms: 13, reason: 'blur' });
  expect(
    atomicProperties('element_value_changed', {
      element_id: 'x',
      value: 3 as never,
    })
  ).not.toHaveProperty('value');
});

it('allows only dictionary params on a skipped dialog', () => {
  expect(
    atomicProperties('element_display_skipped', {
      target_type: 'dialog',
      element_id: 'paywall_dialog',
      reason: 'priority',
      params: { scene: 'credits_limit', trigger: 'chat', namespace_id: 'n1' },
    })
  ).toEqual({
    target_type: 'dialog',
    element_id: 'paywall_dialog',
    reason: 'priority',
    scene: 'credits_limit',
    trigger: 'chat',
    page_id: 'chat_home_page',
    page_name: '对话首页',
  });
});

it('links to the synchronous click unless a parent is given', () => {
  document.body.innerHTML = '<button data-product-button="x" id="b">b</button>';
  installButtonTracking(
    () => ({ button_id: 'x', button_name: 'x' }),
    () => 'click-uuid'
  );
  document.getElementById('b')!.addEventListener('click', () => {
    captureAtomic('element_focused', { element_id: 'a' });
    captureAtomic(
      'element_focused',
      { element_id: 'b' },
      { parentEventId: null }
    );
    captureAtomic(
      'element_focused',
      { element_id: 'c' },
      { parentEventId: 'p' }
    );
  });
  document.getElementById('b')!.click();
  const parents = capture.mock.calls
    .filter(([event]) => event === 'element_focused')
    .map(([, props]) => props.parent_event_id);
  expect(parents).toEqual(['click-uuid', undefined, 'p']);
  expect(captureAtomic('element_focused', {}, { unload: true })).toBe(
    'atomic-uuid'
  );
  expect(capture.mock.calls.at(-1)[2]).toEqual({
    transport: 'sendBeacon',
    send_instantly: true,
  });
});

it('templates routes without IDs or query strings', () => {
  expect(httpRoute('/namespaces/DfteR9/resources/abc123?x=1')).toBe(
    '/namespaces/:id/resources/:id'
  );
  expect(httpRoute('/api/v1/namespaces/ns/resources/trash/r1')).toBe(
    '/namespaces/:id/resources/trash/:id'
  );
  expect(httpRoute('namespaces/abc/tasks/xyz/cancel')).toBe(
    '/namespaces/:id/tasks/:id/cancel'
  );
  expect(httpRoute('/user/account/delete/initiate')).toBe(
    '/user/account/delete/initiate'
  );
  expect(httpRoute('/api/v1/wizard/ask')).toBe('/wizard/ask');
});

it('covers writes only and classifies failures', () => {
  expect(isAtomicRequest('get', '/namespaces')).toBe(false);
  expect(isAtomicRequest('post', '/trace')).toBe(false);
  expect(isAtomicRequest('delete', '/api-keys/1')).toBe(true);
  expect(requestOutcome({ name: 'CanceledError' })).toEqual({
    outcome: 'aborted',
    error_type: 'aborted',
  });
  expect(requestOutcome({ code: 'ECONNABORTED' }).outcome).toBe('timeout');
  expect(requestOutcome({ code: 'ERR_NETWORK' })).toEqual({
    outcome: 'error',
    error_type: 'err_network',
  });
  expect(requestOutcome(new Error('x')).error_type).toBe('unknown');
});

it('treats requests cut off by leaving the page as aborted', () => {
  jest.useFakeTimers({ now: 1_000 });
  window.dispatchEvent(new Event('beforeunload'));
  expect(isPageUnloading()).toBe(true);
  expect(requestOutcome({ code: 'STREAM_READ_FAILED' })).toEqual({
    outcome: 'aborted',
    error_type: 'page_unload',
  });
  window.dispatchEvent(new Event('pageshow'));
  expect(isPageUnloading()).toBe(false);
  window.dispatchEvent(new Event('pagehide'));
  jest.advanceTimersByTime(10_000);
  expect(isPageUnloading()).toBe(false);
  expect(requestOutcome({ code: 'ERR_NETWORK' }).outcome).toBe('error');
  jest.useRealTimers();
});

it('records one active segment per visible, focused stretch', () => {
  jest.useFakeTimers({ now: 1_000 });
  jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  observePageActivity();
  jest.advanceTimersByTime(5_000);
  window.dispatchEvent(new Event('blur'));
  window.dispatchEvent(new Event('blur'));
  jest.advanceTimersByTime(60_000);
  window.dispatchEvent(new Event('focus'));
  jest.advanceTimersByTime(2_000);
  capturePageView('chat_history_page', {}, location.pathname);
  const segments = capture.mock.calls.filter(
    ([event]) => event === 'page_active_ended'
  );
  expect(
    segments.map(([, props]) => [props.page_id, props.active_ms, props.reason])
  ).toEqual([
    ['chat_home_page', 5_000, 'blur'],
    ['chat_home_page', 2_000, 'leave'],
  ]);
  expect(segments[0][1]).not.toHaveProperty('parent_event_id');
  jest.useRealTimers();
});
