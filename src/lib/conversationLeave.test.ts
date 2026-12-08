/** @jest-environment jsdom */

import posthog from 'posthog-js';

import { observeConversationLeaves } from './conversationLeave';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(),
  getPageViewId: () => 'view',
}));

test('captures conversation exits once without emitting foreground duration events', async () => {
  jest.useFakeTimers();
  try {
    document.body.innerHTML =
      '<aside data-product-panel><div data-business-conversation="a"></div></aside>';
    const chat = document.querySelector<HTMLElement>(
      '[data-business-conversation]'
    )!;
    observeConversationLeaves();
    const view = () =>
      window.dispatchEvent(
        new CustomEvent('product-view-captured', {
          detail: { page: 'resource_detail_page' },
        })
      );
    view();
    jest.advanceTimersByTime(60000);
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    expect(posthog.capture).not.toHaveBeenCalled();
    chat.dataset.businessConversation = 'b';
    await Promise.resolve();
    window.dispatchEvent(new Event('blur'));
    chat.removeAttribute('data-business-conversation');
    await Promise.resolve();
    chat.dataset.businessConversation = 'c';
    await Promise.resolve();
    window.dispatchEvent(new Event('product-view-leaving'));
    view();
    window.dispatchEvent(new Event('pagehide'));
    expect(
      jest
        .mocked(posthog.capture)
        .mock.calls.map(([name, props]) => [
          name,
          props?.conversation_id,
          props?.surface,
          props?.leave_reason,
        ])
    ).toEqual([
      ['conversation_left', 'a', 'copilot', 'switch_conversation'],
      ['conversation_left', 'b', 'copilot', 'close_copilot'],
      ['conversation_left', 'c', 'copilot', 'navigation'],
      ['conversation_left', 'c', 'copilot', 'page_exit'],
    ]);
    expect(jest.mocked(posthog.capture).mock.lastCall?.[2]).toMatchObject({
      transport: 'sendBeacon',
    });
  } finally {
    jest.useRealTimers();
  }
});
