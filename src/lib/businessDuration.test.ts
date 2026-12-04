/** @jest-environment jsdom */

import posthog from 'posthog-js';

import { observeBusinessDuration } from './businessDuration';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(),
  getPageViewId: () => 'view',
}));
jest.mock('./pageViews', () => ({
  currentProductPage: () => 'resource_detail_page',
  pageNames: { resource_detail_page: '资源详情页' },
}));

test('counts foreground segments across midnight and reports a Copilot exit once even while backgrounded', async () => {
  jest.useFakeTimers({ now: new Date('2026-12-04T23:59:58+08:00') });
  let focused = true;
  jest.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  document.body.innerHTML =
    '<aside data-product-panel><div data-business-conversation="chat"></div></aside>';
  const chat = document.querySelector<HTMLElement>(
    '[data-business-conversation]'
  )!;
  jest
    .spyOn(chat, 'getBoundingClientRect')
    .mockReturnValue({ top: 0, left: 0, right: 100, bottom: 100 } as DOMRect);
  document.elementFromPoint = () => chat;
  observeBusinessDuration();
  window.dispatchEvent(
    new CustomEvent('product-view-captured', {
      detail: { page: 'resource_detail_page' },
    })
  );
  jest.advanceTimersByTime(5000);
  focused = false;
  window.dispatchEvent(new Event('blur'));
  jest.advanceTimersByTime(20_000);
  chat.removeAttribute('data-business-conversation');
  await Promise.resolve();
  window.dispatchEvent(new Event('pagehide'));
  const calls = jest.mocked(posthog.capture).mock.calls;
  const global = calls.filter(
    ([event, props]) => event === 'active_duration' && props?.scope === 'global'
  );
  expect(
    global.map(([, props]) => [props?.business_date, props?.duration_ms])
  ).toEqual([
    ['2026-12-04', 2000],
    ['2026-12-05', 3000],
  ]);
  const parts = calls.filter(
    ([event, props]) =>
      event === 'active_duration' && props?.scope === 'conversation'
  );
  expect(parts.map(([, p]) => p?.duration_ms)).toEqual([2000, 3000]);
  const exits = calls.filter(([event]) => event === 'conversation_left');
  expect(exits).toHaveLength(1);
  expect(exits[0][1]).toMatchObject({
    conversation_id: 'chat',
    surface: 'copilot',
    leave_reason: 'close_copilot',
  });
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});
