/** @jest-environment jsdom */
import {
  buttonTraceHeaders,
  installButtonTracking,
  trackProductAction,
  trackProductLink,
} from './buttonInteraction';
import { capturePageView } from './pageViews';
import { resolveProductButton } from './productButtons';
import { resolveProductLink } from './productLinks';

jest.mock('posthog-js', () => ({ __loaded: true, capture: jest.fn() }));

const links = jest.fn();
const buttons = jest.fn();
beforeAll(() =>
  installButtonTracking(
    resolveProductButton,
    buttons,
    (action, href, target, id) => {
      const properties = resolveProductLink(action, href, target, id);
      if (!properties) return false;
      links(properties);
      return true;
    }
  )
);
beforeEach(() => {
  links.mockClear();
  buttons.mockClear();
  jest.useFakeTimers();
  capturePageView('login_page', {}, location.pathname);
});
afterEach(() => {
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
  document.body.replaceChildren();
});

function clickAnchor(markup: string, type = 'click', button = 0) {
  document.body.innerHTML = markup;
  const anchor = document.querySelector('a')!;
  anchor.addEventListener(type, event => event.preventDefault());
  (anchor.firstElementChild ?? anchor).dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, button })
  );
  jest.runOnlyPendingTimers();
}

it('classifies the same agreement control by its resolved destination', () => {
  clickAnchor(
    '<a data-product-button="terms" href="//other.example/agreement?q=private"><span>Terms</span></a>'
  );
  expect(links.mock.calls).toEqual([
    [
      {
        page_id: 'login_page',
        page_name: '登录页',
        link_id: 'login_page_terms_link',
        link_name: '登录页_阅读用户协议',
      },
    ],
  ]);
  expect(buttons).not.toHaveBeenCalled();
  clickAnchor('<a data-product-button="terms" href="/agreement">Terms</a>');
  expect(links).toHaveBeenCalledTimes(1);
  expect(buttons).toHaveBeenCalledWith(
    expect.objectContaining({ button_id: 'login_page_terms_button' })
  );
});

it('attributes a new-tab click in a docked chat to the current resource page', () => {
  capturePageView('resource_detail_page', {}, location.pathname);
  const markup =
    '<main data-product-surface="chat_detail_page"><a data-product-button="citation_source" href="https://other.example/cited">Source</a></main>';
  clickAnchor(markup, 'auxclick', 1);
  clickAnchor(markup, 'auxclick', 2);
  expect(links.mock.calls).toEqual([
    [
      {
        page_id: 'resource_detail_page',
        page_name: '资源详情页',
        link_id: 'chat_detail_page_citation_source_link',
        link_name: '对话详情页_引用来源（外链）',
      },
    ],
  ]);
  expect(buttons).not.toHaveBeenCalled();
});

it('limits rich text, image and desktop links to their defined destinations and pages', () => {
  capturePageView('shared_resource_detail_page', {}, location.pathname);
  clickAnchor(
    '<div class="resource-readonly-editor"><div class="ProseMirror"><a href="https://other.example/x">Read</a></div></div>'
  );
  clickAnchor('<a href="https://other.example/">Untracked</a>');
  clickAnchor(
    '<a data-product-link="original_image" href="https://other.example/image">Image</a>'
  );
  expect(links).toHaveBeenCalledTimes(1);
  expect(links).toHaveBeenCalledWith(
    expect.objectContaining({
      link_id: 'shared_resource_detail_page_content_link',
    })
  );
  capturePageView('oauth_authorize_page', {}, location.pathname);
  for (const href of [
    'mailto:a@example.com',
    '#fragment',
    'https://other.example/',
  ]) {
    clickAnchor(
      '<a data-product-link="return_to_app" href="' + href + '">Return</a>'
    );
  }
  clickAnchor(
    '<a data-product-link="return_to_app" href="omnibox://callback?code=secret">Return</a>'
  );
  expect(links).toHaveBeenCalledTimes(2);
  expect(links.mock.lastCall![0]).toEqual({
    page_id: 'oauth_authorize_page',
    page_name: 'OAuth 授权页',
    link_id: 'oauth_authorize_page_return_to_app_link',
    link_name: 'OAuth 授权页_打开桌面客户端',
  });
});

it.each([
  [
    'workspace_settings_dialog_open_github_repo',
    'workspace_settings_dialog',
    '工作空间设置弹窗',
    '工作空间设置弹窗_打开 OmniBox GitHub 仓库',
    'https://github.com/import-ai/omnibox',
  ],
  [
    'workspace_settings_dialog_open_discord',
    'workspace_settings_dialog',
    '工作空间设置弹窗',
    '工作空间设置弹窗_打开 Discord',
    '/links/discord',
  ],
  [
    'app_bind_code_dialog_open_telegram_bot',
    'app_bind_code_dialog',
    '应用绑定码弹窗',
    '应用绑定码弹窗_打开 Telegram 机器人',
    'https://t.me/example',
  ],
])(
  'attributes %s to its owning dialog on the current page',
  (action, dialog, dialogName, linkName, href) => {
    capturePageView('resource_detail_page', {}, location.pathname);
    const anchor = `<a data-product-link="${action}" href="${href}"><span>Open</span></a>`;
    clickAnchor(
      `<div data-product-dialog="notification_center_dialog">${anchor}</div>`
    );
    clickAnchor(`<div data-product-dialog="${dialog}">${anchor}</div>`);
    expect(links.mock.calls).toEqual([
      [
        {
          page_id: 'resource_detail_page',
          page_name: '资源详情页',
          dialog_id: dialog,
          dialog_name: dialogName,
          link_id: action + '_link',
          link_name: linkName,
        },
      ],
    ]);
    expect(buttons).not.toHaveBeenCalled();
  }
);

it('ignores other same-origin Discord destinations', () => {
  capturePageView('chat_home_page', {}, location.pathname);
  clickAnchor(
    '<div data-product-dialog="workspace_settings_dialog"><a data-product-link="workspace_settings_dialog_open_discord" href="/another-path">Internal</a></div>'
  );
  expect(links).not.toHaveBeenCalled();
});

it('emits one external notification link with its ID and preserves the internal selection button', () => {
  capturePageView('chat_home_page', {}, location.pathname);
  document.body.innerHTML =
    '<div role="dialog" data-product-dialog="notification_center_dialog"><button data-dialog-button="select_item">Notification</button></div>';
  const button = document.querySelector('button')!;
  let href = 'https://other.example/notice?token=secret';
  button.onclick = () => {
    trackProductLink(
      'notification_center_dialog_open_notification',
      href,
      'n1'
    );
    trackProductAction('notification_item_open', { id: 'n1' });
    if (href.startsWith('https:')) expect(buttonTraceHeaders()).toBeUndefined();
  };
  button.click();
  jest.runOnlyPendingTimers();
  expect(buttons).not.toHaveBeenCalled();
  expect(links.mock.calls).toEqual([
    [
      {
        page_id: 'chat_home_page',
        page_name: '对话首页',
        dialog_id: 'notification_center_dialog',
        dialog_name: '通知中心弹窗',
        link_id: 'notification_center_dialog_open_notification_link',
        link_name: '通知中心弹窗_打开通知外链',
        notification_id: 'n1',
      },
    ],
  ]);
  href = '/inbox/n1';
  button.click();
  jest.runOnlyPendingTimers();
  expect(links).toHaveBeenCalledTimes(1);
  expect(buttons).toHaveBeenCalledWith(
    expect.objectContaining({
      button_id: 'notification_center_dialog_select_item_button',
      notification_id: 'n1',
    })
  );
});
