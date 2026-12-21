/** @jest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { captureBusiness } from './businessEvents';
import { startErrorAttempt } from './chatDisplay';
import { VisibleChatError } from './VisibleChatError';
jest.mock('./businessEvents', () => ({ captureBusiness: jest.fn() }));
test('only captures an intersecting error once and ignores stale callbacks', () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  let intersect!: (entries: Partial<IntersectionObserverEntry>[]) => void;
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
    act(() => root.render(view));
    intersect([{ isIntersecting: false, intersectionRatio: 0 }]);
    expect(captureBusiness).not.toHaveBeenCalled();
    intersect([{ isIntersecting: true, intersectionRatio: 1 }]);
    act(() => root.render(view));
    intersect([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(captureBusiness).toHaveBeenCalledTimes(1);
    expect(captureBusiness).toHaveBeenCalledWith(
      'chat_error',
      expect.objectContaining({
        display_message: host.textContent,
        error_code: 'ERR_NETWORK',
      })
    );
    const stale = intersect;
    startErrorAttempt('same', { action_id: 'attempt2' });
    act(() =>
      root.render(
        <VisibleChatError
          data={{
            surface: 'inline',
            requestId: 'same',
            messageId: 'visible',
            code: 'ERR_NETWORK',
            text: '不可接受',
          }}
        />
      )
    );
    stale([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(captureBusiness).toHaveBeenCalledTimes(1);
    intersect([{ isIntersecting: true, intersectionRatio: 1 }]);
    expect(captureBusiness).toHaveBeenCalledTimes(2);
    expect(captureBusiness).toHaveBeenLastCalledWith(
      'chat_error',
      expect.objectContaining({ action_id: 'attempt2' })
    );
  } finally {
    act(() => root.unmount());
    host.remove();
    globalThis.IntersectionObserver = original;
    env.IS_REACT_ACT_ENVIRONMENT = old;
  }
});
