/** @jest-environment jsdom */
import {
  buttonTraceHeaders,
  installButtonTracking,
  prepareProductAction,
  trackProductAction,
} from './buttonInteraction';
import { capturePageView } from './pageViews';
import { resolveProductButton } from './productButtons';

jest.mock('posthog-js', () => ({ __loaded: true, capture: jest.fn() }));
const capture = jest.fn();
beforeAll(() => installButtonTracking(resolveProductButton, capture));
beforeEach(() => {
  jest.useFakeTimers();
  capture.mockClear();
  capturePageView('resource_detail_page', {}, location.pathname);
});
afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
  document.body.replaceChildren();
});

function render(markup: string) {
  document.body.innerHTML = markup;
  return document.querySelector<HTMLElement>('#control')!;
}

it('reports the local upload button on chat home', () => {
  capturePageView('chat_home_page', {}, location.pathname);
  const button = render('<button id="control"></button>');
  button.onclick = () => trackProductAction('chat_file_upload');
  button.click();
  jest.runOnlyPendingTimers();
  expect(capture).toHaveBeenCalledWith(
    expect.objectContaining({
      button_id: 'chat_home_page_local_upload_button',
      button_name: '对话首页_本地上传',
    })
  );
});

it('uses the catalog button in a docked conversation and attributes it to the host page', () => {
  const button = render(
    '<div data-product-panel><div data-product-surface="chat_detail_page"><button id="control" data-product-button="send"></button></div></div>'
  );
  button.onclick = () =>
    trackProductAction('chat_message_send', { content: 'private' });
  button.click();
  jest.runOnlyPendingTimers();
  expect(capture.mock.calls).toEqual([
    [
      {
        button_id: 'chat_detail_page_send_button',
        button_name: '对话详情页_发送消息',
        page_id: 'resource_detail_page',
        page_name: '资源详情页',
        placement: 'copilot_panel',
      },
    ],
  ]);
});

it('keeps resource actions inside the docked resource panel attributed to the resource', () => {
  const button = render(
    '<div data-product-panel data-comment-id="c1"><button id="control" data-product-button="comment_edit"></button></div>'
  );
  button.click();
  jest.runOnlyPendingTimers();
  expect(capture).toHaveBeenCalledWith(
    expect.objectContaining({
      button_id: 'resource_detail_page_comment_edit_button',
      comment_id: 'c1',
    })
  );
});

it('shares a W3C trace across requests for one activation and isolates subsequent activations', () => {
  const button = render(
    '<aside data-slot="sidebar"><button id="control" data-product-button="sidebar_refresh_resources_button"></button></aside>'
  );
  const traces: string[] = [];
  button.onclick = () => {
    const header = buttonTraceHeaders()!.traceparent;
    expect(buttonTraceHeaders()!.traceparent).toBe(header);
    traces.push(header);
  };
  button.click();
  button.click();
  expect(buttonTraceHeaders()).toBeUndefined();
  jest.runOnlyPendingTimers();
  expect(capture).toHaveBeenCalledTimes(2);
  expect(traces[0]).not.toBe(traces[1]);
  for (const [i, header] of traces.entries()) {
    expect(header).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    expect(capture.mock.calls[i][0].trace_id).toBe(header.split('-')[1]);
  }
});

it('records only a committed deferred sidebar selection and only its resource_id', () => {
  const button = render(
    '<aside data-slot="sidebar"><button id="control"></button></aside>'
  );
  let commit: (() => void) | undefined;
  button.onclick = () => {
    commit = prepareProductAction('sidebar_resource_select', {
      resource_id: 'r1',
      content: 'private',
    });
  };
  button.click();
  jest.runOnlyPendingTimers();
  expect(capture).not.toHaveBeenCalled();
  commit?.();
  jest.runOnlyPendingTimers();
  expect(capture.mock.calls[0][0]).toEqual({
    button_id: 'sidebar_resource_item',
    button_name: '侧边栏_资源项',
    page_id: 'resource_detail_page',
    page_name: '资源详情页',
    placement: 'sidebar',
    resource_id: 'r1',
  });
});

it.each([
  '<div role="dialog"><button id="control" data-product-button="sidebar_resource_item"></button></div>',
  '<div role="dialog"><button aria-controls="menu"></button></div><div role="menu" id="menu"><button id="control" data-product-button="sidebar_resource_item"></button></div>',
  '<a href="https://external.example" id="control" data-product-button="sidebar_resource_item"></a>',
])(
  'skips dialog controls, their portalled menus and external links',
  markup => {
    const button = render(markup);
    button.onclick = e => e.preventDefault();
    button.click();
    jest.runOnlyPendingTimers();
    expect(capture).not.toHaveBeenCalled();
  }
);

it.each(['gift', 'tasks'])(
  'retains %s attribution on the task click',
  task_module => {
    capturePageView('invite_referral_page', {}, location.pathname);
    const button = render(
      `<button id="control" data-product-button="task" data-product-value="phone_bound" data-business-target="referral_task" data-exposure-id="e" data-task-module="${task_module}"></button>`
    );
    button.click();
    jest.runOnlyPendingTimers();
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({
        task_module,
        task_code: 'phone_bound',
        exposure_id: 'e',
      })
    );
  }
);
