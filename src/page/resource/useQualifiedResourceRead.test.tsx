/** @jest-environment jsdom */

import posthog from 'posthog-js';
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useQualifiedResourceRead } from './useQualifiedResourceRead';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(),
  getPageViewId: jest.fn(),
}));
jest.mock('@/lib/pageViews', () => ({
  currentProductPage: () => 'resource_detail_page',
  currentPageResourceId: () => 'resource-a',
  pageNames: { resource_detail_page: '资源详情页' },
}));

describe('qualified resource reads', () => {
  const body = { current: document.createElement('div') };
  let root: Root;
  let view = 0;
  function Reader({ type }: { type?: string }) {
    useQualifiedResourceRead(body, 'resource-a', type);
    return null;
  }
  function render(type?: string) {
    act(() =>
      root.render(
        <StrictMode>
          <Reader type={type} />
        </StrictMode>
      )
    );
  }
  beforeEach(() => {
    jest.useFakeTimers({ now: Date.parse('2026-12-04T12:00:00+08:00') });
    jest.mocked(posthog.getPageViewId).mockReturnValue(String(++view));
    jest.spyOn(document, 'hasFocus').mockReturnValue(true);
    jest.spyOn(body.current, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 100,
      left: 0,
      right: 100,
    } as DOMRect);
    document.elementFromPoint = jest.fn(() => body.current);
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    root = createRoot(document.createElement('div'));
  });
  afterEach(() => {
    act(() => root.unmount());
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.useRealTimers();
  });
  it('reports only after 10,000 active ms, once across rerenders and focus changes', () => {
    render('doc');
    jest.advanceTimersByTime(6000);
    jest.mocked(document.hasFocus).mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    jest.advanceTimersByTime(20_000);
    jest.mocked(document.hasFocus).mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    jest.advanceTimersByTime(4000);
    expect(posthog.capture).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(posthog.capture).toHaveBeenCalledWith(
      'resource_read_qualified',
      {
        event_name: '资源有效阅读',
        page_id: 'resource_detail_page',
        page_name: '资源详情页',
        resource_id: 'resource-a',
        resource_type: 'doc',
        active_duration_ms: 10_001,
        origin_platform: 'web',
        business_date: '2026-12-04',
        action_id: expect.any(String),
      },
      undefined
    );
    render();
    render('doc');
    jest.advanceTimersByTime(25_000);
    expect(posthog.capture).toHaveBeenCalledTimes(1);
  });
  it('does not count time without eligible content, behind an overlay, or after leaving early', () => {
    render();
    jest.advanceTimersByTime(15_000);
    jest.mocked(document.elementFromPoint).mockReturnValue(document.body);
    render('doc');
    jest.advanceTimersByTime(15_000);
    jest.mocked(document.elementFromPoint).mockReturnValue(body.current);
    jest.advanceTimersByTime(8000);
    render();
    jest.advanceTimersByTime(12_000);
    expect(posthog.capture).not.toHaveBeenCalled();
  });
  it('starts a fresh count on the next business day and on a new visit', () => {
    jest.setSystemTime(new Date('2026-12-04T23:59:45+08:00'));
    render('doc');
    jest.advanceTimersByTime(25_000);
    expect(posthog.capture).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(posthog.capture).toHaveBeenLastCalledWith(
      'resource_read_qualified',
      expect.objectContaining({
        business_date: '2026-12-05',
        active_duration_ms: 10_001,
      }),
      undefined
    );
    render();
    jest.mocked(posthog.getPageViewId).mockReturnValue('another-visit');
    render('doc');
    jest.advanceTimersByTime(10_001);
    expect(posthog.capture).toHaveBeenCalledTimes(3);
  });
});
