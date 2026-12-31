/** @jest-environment jsdom */
import {
  captureButtonRequestContext,
  currentClickId,
  installButtonTracking,
  trackProductAction,
} from './buttonInteraction';
import { observeDialogs } from './dialogAnalytics';
import { capturePageView } from './pageViews';
import { resolveProductButton } from './productButtons';

jest.mock('posthog-js', () => ({ __loaded: true, capture: jest.fn() }));
const clicks = jest.fn().mockReturnValue('sdk-dialog-click'),
  opens = jest.fn();
let stop: () => void;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
beforeAll(() => installButtonTracking(resolveProductButton, clicks));
beforeEach(() => {
  capturePageView('chat_home_page', {}, location.pathname);
  clicks.mockClear();
  opens.mockClear();
  stop = observeDialogs(opens);
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
});

it('records each opening, including a nested dialog, without repeating on content changes', async () => {
  document.body.innerHTML =
    '<section data-product-dialog="workspace_settings_dialog" data-dialog-params=\'{"initial_tab":"profile"}\'></section>';
  await settle();
  const root = document.querySelector('section')!;
  root.innerHTML =
    '<div role="dialog" data-product-dialog="profile_password_dialog"><button data-dialog-button="cancel">cancel</button></div>';
  await settle();
  const inner = root.firstElementChild!;
  inner.querySelector('button')!.click();
  await settle();
  inner.setAttribute('data-state', 'closed');
  await settle();
  inner.setAttribute('data-state', 'open');
  await settle();
  expect(opens.mock.calls.map(([p]) => p.dialog_id)).toEqual([
    'workspace_settings_dialog',
    'profile_password_dialog',
    'profile_password_dialog',
  ]);
  expect(opens.mock.calls[0][0]).toMatchObject({
    page_id: 'chat_home_page',
    initial_tab: 'profile',
  });
  expect(clicks.mock.calls).toEqual([
    [
      {
        page_id: 'chat_home_page',
        page_name: '对话首页',
        dialog_id: 'profile_password_dialog',
        dialog_name: '修改密码弹窗',
        button_id: 'profile_password_dialog_cancel_button',
        button_name: expect.any(String),
      },
    ],
  ]);
});

it('follows a portalled menu to its dialog, allowlists params and reuses the click event ID after validation', async () => {
  document.body.innerHTML =
    '<section data-product-dialog="resource_share_dialog"><button id="trigger"></button></section><div role="menu" aria-labelledby="trigger"><button id="choice">select</button></div>';
  const button = document.querySelector<HTMLButtonElement>('#choice')!;
  let delayed: ReturnType<typeof captureButtonRequestContext> | undefined;
  button.onclick = () => {
    trackProductAction('resource_permission_select', {
      role: 'can_edit',
      content: 'private',
    });
    delayed = captureButtonRequestContext();
  };
  button.click();
  await settle();
  expect(delayed!(currentClickId)).toBe('sdk-dialog-click');
  expect(clicks).toHaveBeenCalledTimes(1);
  expect(clicks.mock.calls[0][0]).toMatchObject({
    button_id: 'resource_share_dialog_select_permission_button',
    role: 'can_edit',
  });
  expect(clicks.mock.calls[0][0]).not.toHaveProperty('content');
  expect(currentClickId()).toBeUndefined();
});

it('includes only the modal presentation of a responsive panel and preserves the resource selected', async () => {
  document.body.innerHTML =
    '<section><button data-product-button="sidebar_resource_item" data-product-value="resource1"></button></section>';
  const root = document.querySelector('section')!,
    button = root.querySelector('button')!;
  button.click();
  await settle();
  root.dataset.productDialog = 'mobile_sidebar_dialog';
  button.click();
  await settle();
  expect(opens).toHaveBeenCalledTimes(1);
  expect(clicks.mock.calls.map(([p]) => [p.button_id, p.resource_id])).toEqual([
    ['sidebar_resource_item', 'resource1'],
    ['mobile_sidebar_dialog_workspace_resource_item_button', 'resource1'],
  ]);
});

it('associates the submitter with the same click after async form validation', async () => {
  document.body.innerHTML =
    '<section data-product-dialog="chat_rename_dialog"><form><input value="new name"><button type="submit" data-dialog-button="save">save</button></form></section>';
  const form = document.querySelector('form')!;
  let actualHeader: string | undefined;
  form.onsubmit = event => {
    event.preventDefault();
    const withTrace = captureButtonRequestContext();
    void Promise.resolve().then(() =>
      withTrace(() => {
        actualHeader = currentClickId();
      })
    );
  };
  form.querySelector('button')!.click();
  await settle();
  expect(clicks).toHaveBeenCalledTimes(1);
  expect(actualHeader).toBe('sdk-dialog-click');
  expect(clicks.mock.calls[0][0]).toMatchObject({
    button_id: 'chat_rename_dialog_save_button',
    has_value: true,
  });
});

describe('dialog_close', () => {
  const closes = jest.fn();
  beforeEach(() => {
    stop();
    closes.mockClear();
    opens.mockReturnValue('open-uuid');
    stop = observeDialogs(opens, closes);
  });
  afterEach(() => opens.mockReset());
  const open = async (id = 'paywall_dialog') => {
    document.body.innerHTML = `<div id="outside"></div><div role="dialog" data-product-dialog="${id}"><button>ok</button><span>text</span></div>`;
    await settle();
    return document.querySelector('[role="dialog"]')!;
  };

  it('explains each close and links it to the opening', async () => {
    let dialog = await open();
    dialog
      .querySelector('button')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    dialog.setAttribute('data-state', 'closed');
    await settle();
    dialog = await open();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    dialog.remove();
    await settle();
    dialog = await open();
    document
      .getElementById('outside')!
      .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    dialog.setAttribute('data-state', 'closed');
    await settle();
    await settle();
    expect(closes.mock.calls.map(([p, parent]) => [p.reason, parent])).toEqual([
      ['button', 'open-uuid'],
      ['escape', 'open-uuid'],
      ['outside', 'open-uuid'],
    ]);
    expect(closes.mock.calls[0][0]).toMatchObject({
      dialog_id: 'paywall_dialog',
      dialog_name: '套餐权益提示弹窗',
      page_id: 'chat_home_page',
    });
  });

  it('separates replacement from a programmatic close', async () => {
    let now = 10_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const dialog = await open();
    now += 5_000;
    dialog.remove();
    await settle();
    await settle();
    await open();
    now += 5_000;
    document.body.innerHTML =
      '<div role="dialog" data-product-dialog="workspace_settings_dialog"></div>';
    await settle();
    await settle();
    expect(closes.mock.calls.map(([p]) => p.reason)).toEqual([
      'programmatic',
      'replaced',
    ]);
    jest.restoreAllMocks();
  });
});

it('links an opening to the event that caused it', async () => {
  document.body.innerHTML =
    '<div data-product-dialog="paywall_dialog" data-dialog-params=\'{"scene":"storage_limit"}\' data-dialog-parent-event="request-1"></div>' +
    '<div data-product-dialog="profile_password_dialog"></div>';
  await settle();
  expect(opens.mock.calls[0][0]).toMatchObject({
    dialog_id: 'paywall_dialog',
    scene: 'storage_limit',
    parent_event_id: 'request-1',
  });
  expect(opens.mock.calls[1][0]).not.toHaveProperty('parent_event_id');
});
