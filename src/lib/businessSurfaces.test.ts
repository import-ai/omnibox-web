/** @jest-environment jsdom */

import posthog, { type CaptureResult } from 'posthog-js';
import { PostHogCaptureOnViewed } from 'posthog-js/react';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { observeBusinessSurfaces } from './businessSurfaces';
import {
  buttonExposureId,
  prepareViewedEvent,
  useWebExposure,
} from './webExposures';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(),
  getPageViewId: jest.fn(() => 'view-1'),
}));
jest.mock('./pageViews', () => ({
  currentPageResourceId: () => 'resource-a',
  currentProductPage: () => 'resource_detail_page',
  pageNames: { resource_detail_page: '资源详情页' },
}));

test('uses the SDK observer for all fourteen controls and links clicks to the visible entry in this pageview', async () => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const callbacks = new Map<Element, IntersectionObserverCallback>();
  window.IntersectionObserver = class {
    private element?: Element;
    constructor(private callback: IntersectionObserverCallback) {}
    observe(el: Element) {
      this.element = el;
      callbacks.set(el, this.callback);
    }
    unobserve(el: Element) {
      callbacks.delete(el);
    }
    disconnect() {
      if (this.element) callbacks.delete(this.element);
    }
  } as unknown as typeof IntersectionObserver;

  const sent: CaptureResult[] = [];
  jest.mocked(posthog.capture).mockImplementation((event, properties) => {
    const outgoing = prepareViewedEvent({
      event,
      properties: properties ?? {},
      uuid: 'uuid',
    });
    if (outgoing) sent.push(outgoing);
    return outgoing ?? undefined;
  });
  const roots: Root[] = [];
  function mount(entry: string, placement: string, button?: string) {
    const host = document.createElement('div');
    if (placement === 'copilot_panel') host.dataset.productPanel = '';
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    const composer = entry === 'ai_composer';
    function Control() {
      const name = composer
        ? placement === 'copilot_panel'
          ? 'copilot_ai_input'
          : 'conversation_ai_input'
        : buttonExposureId(entry, placement, button);
      const exposure = useWebExposure(name);
      if (!exposure) throw Error('Exposure disabled in test');
      const control = composer
        ? createElement('textarea', { 'data-business-target': 'ai_composer' })
        : createElement('button', {
            'data-business-entry': entry,
            'data-business-placement': placement,
            'data-business-button': button,
            'data-business-type': entry === 'duplicate' ? 'doc' : undefined,
          });
      return createElement(PostHogCaptureOnViewed, {
        ...exposure,
        children: control,
      });
    }
    act(() => root.render(createElement(Control)));
    return host.querySelector<HTMLElement>('textarea,button')!;
  }
  const upload = mount('upload_file', 'home');
  mount('add_link', 'home');
  for (const entry of [
    'upload_file',
    'add_link',
    'create_file',
    'create_folder',
    'create_smart_folder',
    'create_rss_folder',
  ])
    mount(entry, 'root_menu');
  mount('batch_folder', 'sidebar_toolbar');
  mount('duplicate', 'resource_menu', 'duplicate');
  mount('upload_file', 'resource_menu', 'folder_upload');
  mount('add_link', 'resource_menu', 'add_link');
  mount('ai_composer', 'page_main');
  mount('ai_composer', 'copilot_panel');
  const assistant = document.createElement('div');
  Object.assign(assistant.dataset, {
    businessTarget: 'application_binding',
    businessApp: 'wechat',
  });
  document.body.append(assistant);
  let hit: Element | null = assistant;
  jest
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ left: 0, right: 100, top: 0, bottom: 100 } as DOMRect);
  document.elementFromPoint = () => hit;
  const intersect = (el: Element, visible = true) => {
    const marker = el.parentElement!;
    const cb = callbacks.get(marker);
    expect(cb).toBeDefined();
    cb!(
      [
        {
          target: marker,
          isIntersecting: visible,
          boundingClientRect: marker.getBoundingClientRect(),
          intersectionRect: marker.getBoundingClientRect(),
          intersectionRatio: visible ? 1 : 0,
          rootBounds: null,
          time: performance.now(),
        },
      ],
      {} as IntersectionObserver
    );
  };
  const rescan = async () => {
    await act(async () => {
      await Promise.resolve();
      jest.advanceTimersByTime(40);
    });
  };
  let stop: (() => void) | undefined;
  const exposures = () =>
    sent.filter(
      x =>
        x.event === '$element_viewed' &&
        ['button', 'input'].includes(x.properties.element_type)
    );
  try {
    await act(async () => {
      stop = observeBusinessSurfaces();
    });
    expect(exposures()).toHaveLength(0);
    const elements = document.querySelectorAll(
      '[data-business-entry],textarea'
    );
    for (const el of elements) {
      hit = el;
      intersect(el, false);
      intersect(el);
      intersect(el, false);
      intersect(el);
    }
    expect(
      exposures()
        .map(e => e.properties.element_id)
        .sort()
    ).toEqual(
      [
        'chat_home_page_local_upload_button',
        'chat_home_page_add_link_button',
        'sidebar_file_upload_button',
        'sidebar_link_open_button',
        'sidebar_file_create_button',
        'sidebar_folder_create_button',
        'sidebar_smart_folder_create_button',
        'sidebar_rss_folder_create_button',
        'sidebar_batch_create_button',
        'resource_menu_duplicate_button',
        'resource_menu_folder_upload_button',
        'resource_menu_add_link_button',
        'conversation_ai_input',
        'copilot_ai_input',
      ].sort()
    );
    expect(
      exposures().every(
        e =>
          e.properties.$pageview_id === 'view-1' &&
          e.properties.exposure_id &&
          e.properties.page_name &&
          e.properties.event_name === '元素曝光' &&
          !!e.properties.element_name &&
          e.properties.origin_platform === 'web'
      )
    ).toBe(true);
    expect(
      exposures().find(
        e => e.properties.element_id === 'resource_menu_duplicate_button'
      )?.properties
    ).toMatchObject({
      element_name: '资源菜单_创建副本',
      element_type: 'button',
      button_id: 'resource_detail_page_duplicate_button',
      resource_type: 'doc',
    });
    expect(
      exposures().find(e => e.properties.element_id === 'copilot_ai_input')
        ?.properties
    ).toMatchObject({
      element_name: 'Copilot 面板_AI 输入框',
      element_type: 'input',
      resource_id: 'resource-a',
      surface: 'copilot',
      placement: 'copilot_panel',
    });
    const id = exposures()[0].properties.exposure_id;
    act(() => roots.shift()!.unmount());
    expect(upload.isConnected).toBe(false);
    const reopened = mount('upload_file', 'home');
    await rescan();
    hit = reopened;
    intersect(reopened);
    expect(exposures()).toHaveLength(14);
    reopened.click();
    expect(reopened.childElementCount).toBe(0);
    expect(sent[sent.length - 1]?.properties.exposure_id).toBe(id);
    expect(sent.at(-1)?.event).toBe('resource_add_entry_clicked');
    const reopenedAssistant = assistant.cloneNode() as HTMLElement;
    assistant.replaceWith(reopenedAssistant);
    hit = reopenedAssistant;
    await rescan();
    expect(
      sent.filter(
        e =>
          e.event === '$element_viewed' &&
          e.properties.element_id === 'assistant_surface' &&
          e.properties.app_id === 'wechat'
      )
    ).toHaveLength(2);
    jest.mocked(posthog.getPageViewId).mockReturnValue('view-2');
    window.dispatchEvent(new Event('product-view-captured'));
    await rescan();
    expect(exposures()).toHaveLength(14);
    hit = reopened;
    window.dispatchEvent(new Event('focus'));
    await rescan();
    expect(exposures()).toHaveLength(15);
    expect(exposures()[exposures().length - 1]?.properties).toMatchObject({
      $pageview_id: 'view-2',
      exposure_id: expect.not.stringMatching(id),
    });
    const task = document.createElement('button');
    Object.assign(task.dataset, {
      businessTarget: 'referral_task',
      productValue: 'file_uploaded',
      taskModule: 'gift',
    });
    document.body.append(task);
    hit = task;
    await rescan();
    expect(exposures().at(-1)?.properties).toMatchObject({
      element_id: 'referral_task',
      task_module: 'gift',
      exposure_id: task.dataset.exposureId,
    });
    task.dataset.taskModule = 'tasks';
    await rescan();
    expect(exposures().at(-1)?.properties.task_module).toBe('tasks');

    const toolbar = document.createElement('div');
    toolbar.dataset.businessConversation = 'chat';
    toolbar.style.opacity = '0';
    const pair = document.createElement('div');
    pair.dataset.businessTarget = 'answer_feedback_entry';
    pair.dataset.feedbackMessage = 'answer';
    toolbar.append(pair);
    document.body.append(toolbar);
    hit = pair;
    await rescan();
    expect(pair.dataset.exposureId).toBeUndefined();
    toolbar.style.opacity = '1';
    toolbar.dispatchEvent(
      Object.assign(new Event('transitionend'), { propertyName: 'opacity' })
    );
    expect(pair.dataset.exposureId).toBeTruthy();
    pair.click();
    pair.click();
    const feedback = sent.filter(
      e => e.properties.element_id === 'answer_feedback_entry'
    );
    expect(feedback).toHaveLength(1);
    expect(feedback[0].properties).toMatchObject({
      exposure_id: pair.dataset.exposureId,
      chat_id: 'chat',
      message_id: 'answer',
    });
  } finally {
    await act(async () => stop?.());
    act(() => roots.forEach(root => root.unmount()));
    document.body.replaceChildren();
    window.dispatchEvent(new Event('product-view-leaving'));
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  }
});

test('retries covered feedback on scroll without another intersection', async () => {
  jest.useFakeTimers();
  const original = window.IntersectionObserver;
  const hit = document.elementFromPoint;
  let intersect!: IntersectionObserverCallback;
  window.IntersectionObserver = class {
    constructor(callback: IntersectionObserverCallback) {
      intersect = callback;
    }
    observe() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
  const toolbar = document.createElement('div');
  toolbar.dataset.businessConversation = 'chat';
  const pair = document.createElement('div');
  pair.dataset.businessTarget = 'answer_feedback_entry';
  pair.dataset.feedbackMessage = 'next';
  pair.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 80, bottom: 32 }) as DOMRect;
  toolbar.append(pair);
  document.body.append(toolbar);
  document.elementFromPoint = () => toolbar;
  jest.mocked(posthog.capture).mockClear();
  const stop = observeBusinessSurfaces();
  try {
    intersect(
      [
        {
          target: pair,
          isIntersecting: true,
          boundingClientRect: pair.getBoundingClientRect(),
          intersectionRect: pair.getBoundingClientRect(),
          intersectionRatio: 0.5,
          rootBounds: null,
          time: performance.now(),
        },
      ],
      {} as IntersectionObserver
    );
    expect(pair.dataset.exposureId).toBeUndefined();
    document.elementFromPoint = () => pair;
    toolbar.dispatchEvent(new Event('scroll'));
    jest.advanceTimersByTime(40);
    expect(pair.dataset.exposureId).toBeTruthy();
    toolbar.dispatchEvent(new Event('scroll'));
    jest.advanceTimersByTime(40);
    expect(
      jest
        .mocked(posthog.capture)
        .mock.calls.filter(([event]) => event === '$element_viewed')
    ).toHaveLength(1);

    const previous = pair.dataset.exposureId;
    document.elementFromPoint = () => toolbar;
    pair.dataset.feedbackMessage = 'another-answer';
    await jest.advanceTimersByTimeAsync(40);
    expect(pair.dataset.exposureId).toBeUndefined();
    document.elementFromPoint = () => pair;
    toolbar.dispatchEvent(new Event('scroll'));
    jest.advanceTimersByTime(40);
    expect(pair.dataset.exposureId).toBeTruthy();
    expect(pair.dataset.exposureId).not.toBe(previous);
  } finally {
    stop();
    toolbar.remove();
    window.IntersectionObserver = original;
    document.elementFromPoint = hit;
    jest.useRealTimers();
  }
});
