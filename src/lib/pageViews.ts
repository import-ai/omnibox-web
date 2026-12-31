import posthog from 'posthog-js';

import type { ResourceMeta } from '@/interface';
import { safeParseURL } from '@/lib/utils';

export const pageNames = {
  chat_home_page: '对话首页',
  chat_history_page: '对话历史页',
  chat_detail_page: '对话详情页',
  workspace_home_page: '工作空间首页',
  resource_detail_page: '资源详情页',
  resource_edit_page: '资源编辑页',
  invite_referral_page: '邀请有奖页',
  shared_resource_detail_page: '分享资源详情页',
  shared_chat_home_page: '分享对话首页',
  shared_chat_detail_page: '分享对话详情页',
  register_page: '注册页',
  login_page: '登录页',
  verification_code_page: '验证码验证页',
  namespace_welcome_page: '创建空间欢迎页',
  captcha_page: '人机验证页',
  oauth_authorize_page: 'OAuth 授权页',
  wechat_oa_complete_page: '微信服务号授权完成页',
  wechat_auth_callback_page: '微信授权回调页',
  google_auth_callback_page: 'Google 授权回调页',
  wechat_miniprogram_auth_page: '微信小程序授权页',
  wechat_official_account_login_page: '微信公众号链接登录页',
  account_deletion_confirm_page: '账号注销确认页',
  invite_confirm_page: '指定用户邀请确认页',
  workspace_invitation_page: '空间邀请链接页',
  accept_invite_page: '自动接受邀请页',
  share_password_page: '分享密码验证页',
  resource_access_denied_page: '资源无权限页',
  resource_not_found_page: '资源不存在页',
  not_found_page: '页面未找到页',
  route_error_page: '页面加载异常页',
} as const;

export type PageId = keyof typeof pageNames;
export type PageResource = Pick<
  ResourceMeta,
  'id' | 'resource_type' | 'attrs'
> & { url?: string };

export function resourcePageType(resource: PageResource) {
  const { attrs, resource_type: type } = resource;
  if (
    type === 'file' &&
    (attrs?.mimetype === 'application/pdf' ||
      /\.pdf$/i.test(attrs?.original_name ?? ''))
  )
    return 'pdf';
  if (type === 'link' || type === 'rss_item') {
    const url = resource.url || attrs?.url;
    const host = typeof url === 'string' && safeParseURL(url)?.hostname;
    if (host) {
      if (host === 'github.com' || host.endsWith('.github.com'))
        return 'github';
      if (host === 'zhihu.com' || host.endsWith('.zhihu.com')) return 'zhihu';
    }
  }
  return type;
}

let lastView: { page: PageId; pathname: string; captured: boolean } | undefined;

let activePage:
  | { page: PageId; pathname: string; params: Record<string, string> }
  | undefined;

export function currentPageResourceId() {
  const page = currentProductPage();
  if (
    page &&
    [
      'resource_edit_page',
      'resource_detail_page',
      'shared_resource_detail_page',
    ].includes(page)
  )
    return activePage?.params.resource_id;
}

export function leaveProductForCaptcha() {
  if (activePage) window.dispatchEvent(new Event('product-view-leaving'));
  activePage = undefined;
  lastView = undefined;
}

export function currentProductPage() {
  return activePage?.pathname === window.location.pathname
    ? activePage.page
    : undefined;
}

export function currentCapturedProductPage() {
  if (
    lastView?.captured &&
    lastView.pathname === window.location.pathname &&
    lastView.page === currentProductPage()
  )
    return lastView.page;
}

export function capturePageView(
  page: PageId,
  params: Record<string, string>,
  pathname: string
) {
  const changed = activePage?.page !== page || activePage.pathname !== pathname;
  if (changed) {
    window.dispatchEvent(new Event('product-view-leaving'));
    lastView = undefined;
  }
  activePage = { page, pathname, params };
  if (changed) window.dispatchEvent(new Event('product-page-ready'));
  if (
    !posthog.__loaded ||
    (lastView?.page === page && lastView.pathname === pathname)
  )
    return;
  try {
    const result = posthog.capture('$pageview', {
      page_id: page,
      page_name: pageNames[page],
      ...params,
    });
    lastView = { page, pathname, captured: !!result };
    window.dispatchEvent(
      new CustomEvent('product-view-captured', { detail: { page, params } })
    );
  } catch (error) {
    console.error('Unable to capture PostHog pageview', error);
  }
}
