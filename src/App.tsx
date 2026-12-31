import { type ComponentType, lazy, type ReactElement, Suspense } from 'react';
import {
  createBrowserRouter,
  isRouteErrorResponse,
  RouterProvider,
} from 'react-router-dom';

import Loading from '@/components/loading';
import PageView from '@/components/PageView';
import { PaywallProvider } from '@/components/paywall';
import { PricingProvider } from '@/components/pricing';
import CoreApp from '@/hooks/app.class';
import AppContext from '@/hooks/appContext';
import { AuthConfigProvider } from '@/hooks/AuthConfigContext';
import {
  type HostContent,
  HostContentContext,
} from '@/hooks/hostContentContext';
import { PublicSiteOriginContext } from '@/hooks/publicSiteContext';
import Layout from '@/layout';
import Error from '@/layout/ErrorPage';
import { lazyRoute } from '@/lib/lazyRoute';
import type { PageId } from '@/lib/pageViews';
import { captureProductException } from '@/lib/productAnalytics';
import ChatPage from '@/page/chat';
import ChatHomePage from '@/page/chat/ChatHomePage';
import { CurrentDeviceContext } from '@/page/localRuntime/runtime';
import NamespacePage from '@/page/namespace';
import {
  type SettingsExtension,
  SettingsExtensionsContext,
} from '@/page/settings/settingsExtensionsContext';

const LoginPage = lazy(() => import('@/page/user/login'));
const InvitePage = lazy(() => import('@/page/user/InvitePage'));
const RegisterPage = lazy(() => import('@/page/user/register'));
const VerifyOtpPage = lazy(() => import('@/page/user/VerifyOtpPage'));
const CaptchaPage = lazy(() => import('@/page/captcha/CaptchaPage'));
const AcceptInvitePage = lazy(() => import('@/page/user/AcceptInvitePage'));
const InviteRedirectPage = lazy(() => import('@/page/invite-redirect'));
const AccountDeleteConfirmPage = lazy(
  () => import('@/page/user/AccountDeleteConfirm')
);
const WechatAuthConfirmPage = lazy(
  () => import('@/page/user/wechat/AuthConfirmPage')
);
const WechatMiniProgramAuthPage = lazy(
  () => import('@/page/user/wechat/MiniProgramAuthPage')
);
const LoginLinkPage = lazy(() => import('@/page/user/LoginLinkPage'));
const ReminderDetailPage = lazy(() => import('@/page/user/ReminderDetailPage'));
const WechatOaCompletePage = lazy(
  () => import('@/page/user/WechatOaCompletePage')
);
const GoogleAuthConfirmPage = lazy(
  () => import('@/page/user/google/AuthConfirmPage')
);
const AgentAuthorizePage = lazy(
  () => import('@/page/oauth/AgentAuthorizePage')
);
const OAuthAuthorizePage = lazy(
  () => import('@/page/oauth/OAuthAuthorizePage')
);

const SharePage = lazy(() => import('@/page/share'));
const SharedResourcePage = lazy(() => import('@/page/shared-resource'));
const SharedChatHomePage = lazy(
  () => import('@/page/shared-chat/SharedChatHomePage')
);
const SharedChatConversationPage = lazy(
  () => import('@/page/shared-chat/SharedChatConversationPage')
);

const WelcomePage = lazy(() => import('@/page/welcome'));

function trackedPage(page: PageId, element: ReactElement) {
  return <PageView page={page}>{element}</PageView>;
}

function trackedLazyRoute(
  page: PageId,
  load: () => Promise<{ default: ComponentType }>
) {
  return async () => {
    const { default: Component } = await load();
    return {
      Component: () => trackedPage(page, <Component />),
    };
  };
}

const loadResourcePage = lazyRoute(() => import('@/page/resource'));
const loadRssItemRedirect = lazyRoute(
  () => import('@/page/resource/RssItemRedirect')
);
const loadChatConversationsPage = trackedLazyRoute(
  'chat_history_page',
  () => import('@/page/chat/conversations')
);
const loadChatConversationPage = trackedLazyRoute(
  'chat_detail_page',
  () => import('@/page/chat/conversation')
);
const loadInviteReferralPage = trackedLazyRoute(
  'invite_referral_page',
  () => import('@/page/inviteReferral')
);

function reportRouteError(error: unknown) {
  if (!isRouteErrorResponse(error)) captureProductException(error);
}

const app = new CoreApp();
const router = createBrowserRouter([
  {
    path: '/captcha',
    element: (
      <Suspense fallback={<Loading />}>
        <CaptchaPage />
      </Suspense>
    ),
    errorElement: <Error />,
  },
  {
    path: '/',
    element: (
      <AuthConfigProvider>
        <Layout />
      </AuthConfigProvider>
    ),
    errorElement: <Error />,
    children: [
      {
        path: 'user/login',
        element: trackedPage('login_page', <LoginPage />),
      },
      {
        path: 'user/auth/confirm',
        element: trackedPage(
          'wechat_auth_callback_page',
          <WechatAuthConfirmPage />
        ),
      },
      {
        path: 'user/auth/miniprogram',
        element: trackedPage(
          'wechat_miniprogram_auth_page',
          <WechatMiniProgramAuthPage />
        ),
      },
      {
        path: 'user/auth/login-link',
        element: trackedPage(
          'wechat_official_account_login_page',
          <LoginLinkPage />
        ),
      },
      {
        path: 'user/reminder/:token',
        element: <ReminderDetailPage />,
      },
      {
        path: 'user/auth/wechat-oa/complete',
        element: trackedPage(
          'wechat_oa_complete_page',
          <WechatOaCompletePage />
        ),
      },
      {
        path: 'user/auth/confirm/google',
        element: trackedPage(
          'google_auth_callback_page',
          <GoogleAuthConfirmPage />
        ),
      },
      {
        path: 'agent/authorize',
        element: trackedPage('agent_authorize_page', <AgentAuthorizePage />),
      },
      {
        path: 'oauth/authorize',
        element: trackedPage('oauth_authorize_page', <OAuthAuthorizePage />),
      },
      {
        path: 'welcome',
        element: trackedPage('namespace_welcome_page', <WelcomePage />),
      },
      {
        path: 'user/sign-up',
        element: trackedPage('register_page', <RegisterPage />),
      },
      {
        path: 'user/verify-otp',
        element: trackedPage('verification_code_page', <VerifyOtpPage />),
      },
      {
        path: 'user/accept-invite',
        element: trackedPage('accept_invite_page', <AcceptInvitePage />),
      },
      {
        path: 'user/account/delete/confirm',
        element: trackedPage(
          'account_deletion_confirm_page',
          <AccountDeleteConfirmPage />
        ),
      },
      {
        path: 'invite/confirm',
        element: trackedPage('invite_confirm_page', <InvitePage />),
      },
      {
        path: 'invite/:namespace_id/:invitation_id',
        element: trackedPage(
          'workspace_invitation_page',
          <InviteRedirectPage />
        ),
      },
      {
        path: ':namespace_id',
        element: <NamespacePage />,
        children: [
          {
            path: 'invite-referral',
            lazy: loadInviteReferralPage,
          },
          {
            path: ':resource_id?',
            lazy: loadResourcePage,
          },
          {
            // Legacy rss item links, now ordinary resources.
            path: ':resource_id/rss-items/:rss_item_id',
            lazy: loadRssItemRedirect,
          },
          {
            path: ':resource_id/edit',
            lazy: loadResourcePage,
          },
          {
            path: 'chat',
            element: <ChatPage />,
            children: [
              {
                index: true,
                element: trackedPage('chat_home_page', <ChatHomePage />),
              },
              {
                path: 'conversations',
                lazy: loadChatConversationsPage,
              },
              {
                path: ':conversation_id',
                lazy: loadChatConversationPage,
              },
            ],
          },
        ],
      },
      {
        path: 's/:share_id',
        element: <SharePage />,
        children: [
          {
            index: true,
            element: <SharedResourcePage />,
          },
          {
            path: ':resource_id',
            element: <SharedResourcePage />,
          },
          {
            // Legacy shared rss item links, now ordinary resources.
            path: ':resource_id/rss-items/:rss_item_id',
            lazy: loadRssItemRedirect,
          },
          {
            path: 'chat',
            element: trackedPage(
              'shared_chat_home_page',
              <SharedChatHomePage />
            ),
          },
          {
            path: 'chat/:conversation_id',
            element: trackedPage(
              'shared_chat_detail_page',
              <SharedChatConversationPage />
            ),
          },
        ],
      },
    ],
  },
]);

export interface AppProps {
  hostContent?: HostContent;
  publicSiteOrigin?: string | null;
  getCurrentDeviceId?: () => Promise<string | null>;
  settingsExtensions?: readonly SettingsExtension[];
}

export default function Main({
  hostContent,
  publicSiteOrigin,
  settingsExtensions = [],
  getCurrentDeviceId,
}: AppProps = {}) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <AppContext.Provider value={app}>
        <SettingsExtensionsContext.Provider value={settingsExtensions}>
          <CurrentDeviceContext.Provider value={getCurrentDeviceId}>
            <PublicSiteOriginContext.Provider value={publicSiteOrigin}>
              <HostContentContext.Provider value={hostContent}>
                <PricingProvider>
                  <PaywallProvider>
                    <RouterProvider
                      router={router}
                      onError={reportRouteError}
                    />
                  </PaywallProvider>
                </PricingProvider>
              </HostContentContext.Provider>
            </PublicSiteOriginContext.Provider>
          </CurrentDeviceContext.Provider>
        </SettingsExtensionsContext.Provider>
      </AppContext.Provider>
    </div>
  );
}

// Subscribe before RouterProvider mounts so the first product exposure is captured.
export function onRouteChange(listener: () => void) {
  return router.subscribe(listener);
}
