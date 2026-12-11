import { dialogDefinitions } from './dialogDefinitions';
import { currentProductPage, type PageId, pageNames } from './pageViews';

const auth: PageId[] = [
  'register_page',
  'login_page',
  'verification_code_page',
  'accept_invite_page',
];
const chats: PageId[] = ['chat_detail_page', 'shared_chat_detail_page'];
const resources: PageId[] = [
  'resource_detail_page',
  'shared_resource_detail_page',
];
const sidebar: PageId[] = [
  'chat_home_page',
  'chat_history_page',
  'chat_detail_page',
  'workspace_home_page',
  'resource_detail_page',
  'resource_edit_page',
  'invite_referral_page',
  'resource_access_denied_page',
  'resource_not_found_page',
];

const definitions: Record<
  string,
  {
    name: string;
    pages: PageId[];
    dialog?: string;
    // Names for pages whose catalog entry differs from the shared name.
    pageNames?: Partial<Record<PageId, string>>;
  }
> = {
  terms: {
    name: '服务协议（外链）',
    pages: auth,
    pageNames: { register_page: '阅读用户协议', login_page: '阅读用户协议' },
  },
  privacy: {
    name: '隐私政策（外链）',
    pages: auth,
    pageNames: { register_page: '阅读隐私政策', login_page: '阅读隐私政策' },
  },
  return_to_app: { name: '打开桌面客户端', pages: ['oauth_authorize_page'] },
  message_content: { name: '消息正文链接（外链）', pages: chats },
  citation_source: { name: '引用来源（外链）', pages: chats },
  rule_reference: {
    name: '活动说明链接（外链）',
    pages: ['invite_referral_page'],
  },
  source_url: { name: '资源原文（外链）', pages: resources },
  content: { name: '正文链接（外链）', pages: resources },
  original_image: {
    name: '打开外部原图',
    pages: ['chat_detail_page', 'resource_detail_page', 'resource_edit_page'],
  },
  workspace_settings_dialog_open_github_repo: {
    name: '工作空间设置弹窗_打开 OmniBox GitHub 仓库',
    pages: sidebar,
    dialog: 'workspace_settings_dialog',
  },
  workspace_settings_dialog_open_discord: {
    name: '工作空间设置弹窗_打开 Discord',
    pages: sidebar,
    dialog: 'workspace_settings_dialog',
  },
  app_bind_code_dialog_open_telegram_bot: {
    name: '应用绑定码弹窗_打开 Telegram 机器人',
    pages: sidebar,
    dialog: 'app_bind_code_dialog',
  },
  notification_center_dialog_open_notification: {
    name: '通知中心弹窗_打开通知外链',
    pages: sidebar,
    dialog: 'notification_center_dialog',
  },
};

export function resolveProductLink(
  action: string,
  href: string,
  target: Element,
  notificationId?: string
) {
  const page = currentProductPage();
  if (!page || !href) return;
  const definition = definitions[action];
  if (!definition) return;
  const { dialog } = definition;
  if (
    dialog &&
    target
      .closest('[data-product-dialog]')
      ?.getAttribute('data-product-dialog') !== dialog
  )
    return;
  const surface = target.closest<HTMLElement>('[data-product-surface]')?.dataset
    .productSurface as PageId | undefined;
  const owner = dialog ? page : (surface ?? page);
  if (!definition.pages.includes(owner)) return;
  let url: URL;
  try {
    url = new URL(href, document.baseURI);
  } catch {
    return;
  }
  if (action === 'return_to_app') {
    if (url.protocol !== 'omnibox:') return;
  } else {
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if (
      url.origin === location.origin &&
      !(
        action === 'workspace_settings_dialog_open_discord' &&
        url.pathname === '/links/discord'
      )
    )
      return;
  }

  return {
    page_id: page,
    page_name: pageNames[page],
    ...(dialog && {
      dialog_id: dialog,
      dialog_name: dialogDefinitions[dialog].name,
    }),
    link_id: (dialog ? action : owner + '_' + action) + '_link',
    link_name: dialog
      ? definition.name
      : pageNames[owner] +
        '_' +
        (definition.pageNames?.[owner] ?? definition.name),
    ...(action === 'notification_center_dialog_open_notification' &&
    notificationId
      ? { notification_id: notificationId }
      : {}),
  };
}
