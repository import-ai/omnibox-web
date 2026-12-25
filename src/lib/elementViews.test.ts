/** @jest-environment jsdom */
import posthog from 'posthog-js';

import {
  endElementViews,
  resetElementViews,
  startElementView,
  sweepElementViews,
} from './elementViews';
import { capturePageView } from './pageViews';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(() => ({ uuid: 'u' })),
}));
const capture = posthog.capture as jest.Mock;
let report: (entries: Partial<IntersectionObserverEntry>[]) => void;
class Observer {
  constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {
    report = cb;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(globalThis, { IntersectionObserver: Observer });

let now = 1_000;
beforeEach(() => {
  capture.mockClear();
  resetElementViews();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  capturePageView('chat_home_page', {}, location.pathname);
  capture.mockClear();
});
afterEach(() => jest.restoreAllMocks());

it('ends a view when it scrolls out, is removed, or the page hides', () => {
  document.body.innerHTML = '<a id="a"></a><b id="b"></b><i id="c"></i>';
  const [a, b, c] = ['a', 'b', 'c'].map(id => document.getElementById(id)!);
  startElementView(a, 'referral_entry', 'exp-a', 'viewed-a');
  startElementView(b, 'paywall', 'exp-b');
  startElementView(c, 'assistant_surface', 'exp-c');
  startElementView(c, 'assistant_surface', 'exp-c2');
  now += 1_500;
  report([{ target: a, isIntersecting: true }]);
  report([{ target: a, isIntersecting: false }]);
  b.remove();
  sweepElementViews();
  now += 500;
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'hidden',
  });
  document.dispatchEvent(new Event('visibilitychange'));
  endElementViews();
  expect(
    capture.mock.calls.map(([event, props, options]) => [
      event,
      props.element_id,
      props.view_id,
      props.visible_ms,
      props.parent_event_id,
      options?.transport,
    ])
  ).toEqual([
    [
      'element_view_ended',
      'referral_entry',
      'exp-a',
      1_500,
      'viewed-a',
      undefined,
    ],
    ['element_view_ended', 'paywall', 'exp-b', 1_500, undefined, undefined],
    [
      'element_view_ended',
      'assistant_surface',
      'exp-c',
      2_000,
      undefined,
      'sendBeacon',
    ],
  ]);
});

it('reports the page the element was shown on after the page changes', () => {
  document.body.innerHTML = '<a id="a"></a>';
  const a = document.getElementById('a')!;
  startElementView(a, 'referral_entry', 'exp-a');
  history.pushState({}, '', '/next');
  a.remove();
  sweepElementViews();
  expect(capture.mock.calls[0][1]).toMatchObject({
    element_id: 'referral_entry',
    page_id: 'chat_home_page',
    page_name: '对话首页',
  });
});
