/** @jest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { toast } from 'sonner';

import { captureBusiness } from './businessEvents';
import { startErrorAttempt } from './chatDisplay';
import { chatErrorToast, VisibleChatError } from './VisibleChatError';
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('./businessEvents', () => ({ captureBusiness: jest.fn(() => ({})) }));
beforeEach(() => {
  jest.clearAllMocks();
});

type ObserverCallback = (entries: Partial<IntersectionObserverEntry>[]) => void;
function withObserver(
  run: (
    render: (node: React.ReactNode) => void,
    notify: () => ObserverCallback,
    host: HTMLDivElement
  ) => void
) {
  let intersect!: ObserverCallback;
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const original = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = jest.fn(cb => {
    intersect = cb;
    return { observe: jest.fn(), disconnect: jest.fn() };
  }) as unknown as typeof IntersectionObserver;
  const env = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
  };
  const old = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    run(
      node => act(() => root.render(node)),
      () => intersect,
      host
    );
  } finally {
    act(() => root.unmount());
    host.remove();
    globalThis.IntersectionObserver = original;
    env.IS_REACT_ACT_ENVIRONMENT = old;
  }
}

test('only captures an intersecting error once and ignores stale callbacks', () => {
  withObserver((render, notify, host) => {
    startErrorAttempt('same', { action_id: 'attempt1' });
    const view = (
      <VisibleChatError
        data={{
          surface: 'inline',
          code: 'ERR_NETWORK',
          text: '不可接受',
          messageId: 'visible',
          requestId: 'same',
        }}
      />
    );
    render(view);
    notify()([{ isIntersecting: false, intersectionRatio: 0 }]);
    expect(captureBusiness).not.toHaveBeenCalled();
    notify()([{ isIntersecting: true, intersectionRatio: 1 }]);
    render(view);
    notify()([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(captureBusiness).toHaveBeenCalledTimes(1);
    expect(captureBusiness).toHaveBeenCalledWith(
      'chat_error',
      expect.objectContaining({
        display_message: host.textContent,
        error_code: 'ERR_NETWORK',
      })
    );
    const stale = notify();
    startErrorAttempt('same', { action_id: 'attempt2' });
    render(
      <VisibleChatError
        data={{
          surface: 'inline',
          requestId: 'same',
          messageId: 'visible',
          code: 'ERR_NETWORK',
          text: '不可接受',
        }}
      />
    );
    stale([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(captureBusiness).toHaveBeenCalledTimes(1);
    notify()([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(captureBusiness).toHaveBeenCalledTimes(2);
    expect(captureBusiness).toHaveBeenLastCalledWith(
      'chat_error',
      expect.objectContaining({ action_id: 'attempt2' })
    );
  });
});

test('a delayed queued toast keeps the original attempt and redacts raw errors', () => {
  withObserver((render, notify) => {
    startErrorAttempt('queue', { action_id: 'original' });
    chatErrorToast(
      'raw server message',
      { code: 'ERR_NETWORK' },
      {
        chatId: 'c',
        requestId: 'queue',
      },
      true
    );
    startErrorAttempt('queue', { action_id: 'retry' });
    render(jest.mocked(toast.error).mock.calls[0][0] as React.ReactElement);
    expect(captureBusiness).not.toHaveBeenCalled();
    notify()([{ isIntersecting: true, intersectionRatio: 1 }]);
    notify()([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(captureBusiness).toHaveBeenCalledTimes(1);
    expect(captureBusiness).toHaveBeenCalledWith('chat_error', {
      action_id: 'original',
      chat_id: 'c',
      error_code: 'ERR_NETWORK',
      error_surface: 'toast',
      display_message: '[redacted]',
      user_visible: true,
      stage: 'display',
    });
  });
});

test('hidden Sonner rows and unavailable SDK do not consume a display', () => {
  withObserver((render, notify, host) => {
    render(
      <div data-sonner-toast="" data-visible="false" style={{ opacity: 0 }}>
        <VisibleChatError data={{ surface: 'toast', text: 'safe' }} />
      </div>
    );
    const visible = () =>
      notify()([{ isIntersecting: true, intersectionRatio: 1 }]);
    const row = host.firstElementChild as HTMLElement;
    visible();
    row.dataset.expanded = 'true';
    visible();
    expect(captureBusiness).not.toHaveBeenCalled();
    row.style.opacity = '1';
    row.dispatchEvent(new Event('transitionend'));
    jest.mocked(captureBusiness).mockReturnValueOnce(undefined);
    visible();
    window.dispatchEvent(new Event('chat-analytics-ready'));
    visible();
    visible();
    expect(captureBusiness).toHaveBeenCalledTimes(2);
  });
});
