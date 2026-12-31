import { buttonDefinitions } from './buttonDefinitions';
import type { ClickProps } from './buttonInteraction';
import { resolveDialogButton } from './dialogAnalytics';
import { currentProductPage, type PageId, pageNames } from './pageViews';
import { productButtonSignals } from './productButtonSignals';

const menuActions: Record<string, string> = {
  rename: 'sidebar_resource_rename_button',
  edit: 'sidebar_resource_edit_button',
  locate_source_resource: 'sidebar_locate_source_button',
  add_it_to_context: 'sidebar_context_add_button',
  add_all_to_context: 'sidebar_context_add_all_button',
  batch_add_to_chat: 'sidebar_batch_context_add_button',
  batch_move: 'sidebar_batch_move_button',
};

function resolveAction(
  signal: string,
  props: ClickProps,
  sidebar: boolean,
  shareHeader: boolean,
  page: string
) {
  if (signal.startsWith('product:')) return signal.slice(8);
  if (props.entry === 'resource_menu' && menuActions[String(props.item)])
    return menuActions[String(props.item)];
  switch (signal) {
    case 'sidebar_settings_open':
      return 'sidebar_settings_button';
    case 'chat_history_navigate':
      return 'pagination';
    case 'sidebar_feed_create':
      return 'sidebar_rss_folder_create_button';
    case 'sidebar_tab_select':
      return props.tab === 'chats'
        ? 'sidebar_chat_tab'
        : 'sidebar_resource_tab';
    case 'sidebar_language_toggle':
      return shareHeader ? 'language' : 'auth_header_language_button';
    case 'sidebar_theme_toggle':
      return shareHeader ? 'theme' : 'auth_header_theme_button';
    case 'chat_conversation_create':
      return sidebar ? 'sidebar_chat_new_button' : 'new_chat';
    case 'chat_search_open':
      return sidebar ? 'sidebar_chat_search_button' : 'search';
    case 'chat_conversation_select':
      return sidebar ? 'sidebar_chat_item_button' : 'open_conversation';
    case 'share_chat_select':
      return props.item === 'add_all_to_context'
        ? 'share_sidebar_context_add_all_button'
        : props.item
          ? 'share_sidebar_context_add_button'
          : 'share_sidebar_chat_button';
    case 'user_login_navigate':
      return page === 'invite_confirm_page' ? 'login' : 'back_to_login';
    case 'user_namespace_submit':
      return page === 'invite_confirm_page' ? 'accept' : 'create';
    default:
      return productButtonSignals[signal];
  }
}

// Menus can be portalled into document.body. Follow their trigger back to the
// panel it belongs to, including submenus opened from a dialog.
function owners(target: Element) {
  const elements = [target];
  let menu = target.closest(
    '[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]'
  );
  while (menu) {
    const label = menu.getAttribute('aria-labelledby');
    const trigger =
      (label && document.getElementById(label)) ||
      (menu.id &&
        Array.from(document.querySelectorAll('[aria-controls]')).find(
          el => el.getAttribute('aria-controls') === menu!.id
        ));
    if (!trigger || elements.includes(trigger)) break;
    elements.push(trigger);
    menu = trigger.closest('[role="menu"],[role="listbox"]');
  }
  return elements;
}

const itemIdFields = ['resource_id', 'chat_id', 'namespace_id'];

export function resolveProductButton(
  signal: string,
  props: ClickProps,
  target: Element
): ClickProps | undefined {
  const page = currentProductPage();
  if (!page) return;
  const context = owners(target);
  const inside = (selector: string) => context.some(el => el.closest(selector));
  const link = target.closest<HTMLAnchorElement>('a[href]');
  if (link && link.origin !== location.origin) return;
  const sidebar = inside('[data-slot="sidebar"],[data-sidebar="sidebar"]');
  const inPanel = inside('[data-product-panel]');
  const action = resolveAction(
    signal,
    props,
    sidebar,
    inside('[data-share-header]'),
    page
  );
  const boundary = context
    .map(el =>
      el.closest(
        '[data-product-dialog],[role="dialog"],[role="alertdialog"],[aria-modal="true"],[data-product-overlay]'
      )
    )
    .find(Boolean);
  if (boundary)
    return resolveDialogButton(
      boundary,
      signal,
      action,
      props,
      target,
      context
    );
  if (!action) return;
  const surface = context
    .map(el => el.closest<HTMLElement>('[data-product-surface]'))
    .find(Boolean);
  const panelPage =
    !buttonDefinitions[action]?.common && surface
      ? (surface.dataset.productSurface as PageId)
      : page;
  const definition =
    buttonDefinitions[panelPage + '_' + action] ?? buttonDefinitions[action];
  if (!definition || !definition.pages.includes(panelPage)) return;
  const properties: ClickProps = {
    page_id: page,
    page_name: pageNames[page],
    button_id: definition.common ? action : `${panelPage}_${action}_button`,
    button_name: definition.common
      ? definition.name
      : `${pageNames[panelPage]}_${definition.name}`,
    placement: inPanel ? 'copilot_panel' : sidebar ? 'sidebar' : 'page_main',
  };
  if (action === 'like' || action === 'dislike') {
    Object.assign(properties, {
      chat_id: props.chat_id,
      message_id: props.message_id,
      operation_id: props.operation_id,
      exposure_id: props.exposure_id,
      previous_state: props.previous_state,
      target_state: props.target_state,
    });
  }
  if (action === 'sidebar_section_menu_button') {
    properties.space_type = props.space_type;
    if (props.space_type === 'private' && props.guide_id)
      properties.guide_id = props.guide_id;
  }
  if (action === 'task') {
    const task = target.closest<HTMLElement>(
      '[data-business-target="referral_task"]'
    );
    if (task)
      Object.assign(properties, {
        exposure_id: task.dataset.exposureId,
        task_status: task.dataset.taskStatus,
        task_module: task.dataset.taskModule,
        campaign_version: Number(task.dataset.campaignVersion) || undefined,
        code_type: task.dataset.codeType,
      });
  }
  if (definition.params) {
    const key = definition.params;
    const owner = target.closest<HTMLElement>('[data-product-value]');
    const itemId = itemIdFields.includes(key);
    let value =
      props[key] ??
      (itemId ? props.id : undefined) ??
      owner?.dataset.productValue;
    if (value === undefined && itemId)
      value =
        target.closest<HTMLElement>('[data-product-id]')?.dataset.productId;
    if (value === undefined && key === 'resource_id')
      value =
        target.closest<HTMLElement>('[data-resource-id]')?.dataset.resourceId;
    if (value === undefined && key === 'message_id')
      value = target.closest('[id^="message-"]')?.id.slice(8);
    if (value === undefined && key === 'comment_id')
      value =
        target.closest<HTMLElement>('[data-comment-id]')?.dataset.commentId ??
        target.closest<HTMLElement>('[data-thread-id]')?.dataset.threadId;
    if (value === undefined && key === 'sort' && props.sort_by)
      value = [props.sort_by, props.sort_order].filter(Boolean).join(':');
    if (value !== undefined) properties[key] = value;
  }
  return properties;
}
