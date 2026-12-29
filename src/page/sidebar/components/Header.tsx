import { Bell, BellDot, Gift, History, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useParams } from 'react-router-dom';

import { ChatIcon } from '@/assets/icons/ChatIcon';
import { Button } from '@/components/Button';
import ActionDialog from '@/components/invite-dialog/ActionDialog';
import Notification from '@/components/notification';
import { useNotificationUnreadCount } from '@/components/notification/hooks/useNotifications';
import { notificationDialogContentClassName } from '@/components/notification/utils';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/tooltip';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/Sidebar';
import { useIsTouch } from '@/hooks/useIsTouch';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { trackInviteReferralHomeEntryClick } from '@/page/inviteReferral/tracking';
import { useInviteReferralEntryExposure } from '@/page/inviteReferral/useInviteReferralEntryExposure';

import { CreatorSignupItem } from './CreatorSignupItem';

interface IProps {
  commercial?: boolean;
  onActiveKey: (activeKey: string) => void;
  onSearch: () => void;
}

export function Header(props: IProps) {
  const { onActiveKey } = props;
  const { isMobile, open, openMobile } = useSidebar();
  const pathname = useLocation().pathname;
  const inviteEntryRef = useInviteReferralEntryExposure(
    isMobile ? openMobile : open,
    pathname
  );
  const { conversation_id: conversationId } = useParams();
  const isChatActive = pathname.includes('/chat') && !conversationId;
  const inviteActive = pathname.includes('/invite-referral');
  const { t } = useTranslation();
  // const downloadAppHref = `/${i18n.language.startsWith('zh') ? 'zh-cn' : 'en'}/download/`;
  const isTouch = useIsTouch();
  const unreadCount = useNotificationUnreadCount();
  const onChat = () => {
    trackButtonClick('sidebar_chat_open');
    onActiveKey('chat');
  };
  const onChatHistory = () => {
    onActiveKey('chat/conversations');
  };

  const onInviteReferral = () => {
    trackInviteReferralHomeEntryClick();
    onActiveKey('invite-referral');
  };

  return (
    <SidebarMenu className="mb-2 gap-1">
      <SidebarMenuItem className="group/chat">
        <SidebarMenuButton
          asChild
          isActive={isChatActive}
          className="h-(--sidebar-row-height) px-3 pr-8"
        >
          <div
            className="flex cursor-pointer items-center gap-2"
            onClick={onChat}
          >
            <ChatIcon className="size-4" />
            <span className="font-normal">{t('chat.title')}</span>
          </div>
        </SidebarMenuButton>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                trackName="sidebar_history_open"
                size="icon"
                variant="ghost"
                onClick={onChatHistory}
                className={cn(
                  sidebarToolbarIconButtonClassName,
                  'absolute right-2 top-2 z-10 h-5 w-5 p-0 focus-visible:outline-hidden focus-visible:ring-transparent [&_svg]:size-4',
                  isTouch
                    ? 'pointer-events-auto opacity-100'
                    : 'pointer-events-none opacity-0 group-hover/chat:pointer-events-auto group-hover/chat:opacity-100'
                )}
              >
                <History className="focus-visible:outline-hidden focus-visible:ring-transparent" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('chat.conversations.history')}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <ActionDialog
          dialogAnalytics={{
            'data-product-dialog': 'notification_center_dialog',
          }}
          contentClassName={notificationDialogContentClassName}
          closeClassName="mr-2"
          titleClassName="text-card-foreground pb-2 pl-2"
          title={t('notification_modal.title')}
          contentProps={{
            outsideCloseTrackName: 'notification_overlay_close',
            outsideCloseTarget: 'list',
          }}
          trigger={
            <SidebarMenuButton
              asChild
              className="h-(--sidebar-row-height) px-3"
            >
              <div
                className="flex cursor-pointer items-center gap-2"
                onClick={() => trackButtonClick('notification_list_open')}
              >
                {unreadCount > 0 ? (
                  <BellDot className="size-4 text-muted-foreground" />
                ) : (
                  <Bell className="size-4 text-muted-foreground" />
                )}
                <span>{t('notification')}</span>
                {unreadCount > 0 ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-medium leading-none text-white">
                    {unreadCount}
                  </span>
                ) : null}
              </div>
            </SidebarMenuButton>
          }
        >
          {close => <Notification onClose={close} />}
        </ActionDialog>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton asChild className="h-(--sidebar-row-height) px-3">
          <a
            href="/community/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 text-sidebar-foreground! hover:text-sidebar-accent-foreground!"
            onClick={() => trackButtonClick('sidebar_community_open')}
          >
            <Users className="size-4 text-muted-foreground" />
            <span>{t('notification_modal.tags.community')}</span>
          </a>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          isActive={inviteActive}
          className="h-(--sidebar-row-height) px-3"
        >
          <div
            className="flex cursor-pointer items-center gap-2"
            data-business-target="invite_referral"
            ref={inviteEntryRef}
            data-product-button="sidebar_referral_button"
            onClick={onInviteReferral}
          >
            <Gift className="size-4 text-blue-500" />
            <span className="font-normal">{t('inviteReferral.homeEntry')}</span>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
      {props.commercial === true && (isMobile ? openMobile : open) && (
        <CreatorSignupItem />
      )}
    </SidebarMenu>
  );
}
