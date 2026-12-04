/** @jest-environment jsdom */

import posthog from 'posthog-js';

import { observeBusinessSurfaces } from './businessSurfaces';
jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(),
  getPageViewId: jest.fn(() => 'view-1'),
}));
jest.mock('./pageViews', () => ({
  currentProductPage: () => 'workspace_home_page',
  pageNames: { workspace_home_page: '工作空间首页' },
}));
test('pairs a visible entry click with its once-per-view exposure and counts each assistant presentation', async () => {
  jest.useFakeTimers();
  window.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
  const enter = (html: string) => {
    const node = document.createElement('div');
    node.innerHTML = html;
    const el = node.firstElementChild as HTMLElement;
    document.body.append(el);
    return el;
  };
  const item = enter(
    '<button data-business-entry="create_folder" data-business-placement="root_menu">Folder</button>'
  );
  const bind = enter(
    '<div data-business-target="application_binding" data-business-app="wechat"></div>'
  );
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const left = this === item ? 0 : 100;
      return { left, right: left + 100, top: 0, bottom: 100 } as DOMRect;
    });
  document.elementFromPoint = x =>
    x < 100 ? item : document.querySelector('[data-business-app]');
  const stop = observeBusinessSurfaces();
  item.click();
  item.click();
  const calls = jest.mocked(posthog.capture).mock.calls;
  const exposed = calls.filter(([e]) => e === 'ui_exposure');
  expect(exposed).toHaveLength(1);
  const id = exposed[0][1]?.exposure_id;
  expect(
    calls
      .filter(([e]) => e === 'resource_add_entry_clicked')
      .map(([, p]) => p?.exposure_id)
  ).toEqual([id, id]);
  expect(
    calls.find(([e]) => e === 'assistant_surface_exposed')?.[1]
  ).toMatchObject({ app_id: 'wechat', target: 'application_binding' });
  bind.remove();
  enter(
    '<div data-business-target="application_binding" data-business-app="wechat"></div>'
  );
  await Promise.resolve();
  jest.advanceTimersByTime(30);
  expect(calls.filter(([e]) => e === 'assistant_surface_exposed')).toHaveLength(
    2
  );
  jest.mocked(posthog.getPageViewId).mockReturnValue('view-2');
  window.dispatchEvent(new Event('product-view-captured'));
  jest.advanceTimersByTime(30);
  expect(calls.filter(([e]) => e === 'ui_exposure')).toHaveLength(2);
  stop();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});
