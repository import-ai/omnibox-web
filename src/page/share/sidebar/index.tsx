import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { ChatIcon } from '@/assets/icons/ChatIcon';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/tooltip';
import {
  Sidebar,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/Sidebar';
import { ResourceMeta } from '@/interface';
import { cn } from '@/lib/utils';

import ResourceTree from './components';
import { useSidebarInit } from './hooks/useSidebarInit';

interface IProps {
  shareId: string;
  rootResource?: ResourceMeta;
  username: string;
  showChat: boolean;
  isChatActive: boolean;
  currentResourceId?: string;
  currentResourcePath?: Array<{ id: string }>;
  isResourceActive: (resourceId: string) => boolean;
  onAddToContext: (resource: ResourceMeta, type: 'resource' | 'folder') => void;
  canBrowseResources: boolean;
  showResources?: boolean;
}

export default function ShareSidebar(props: IProps) {
  const {
    shareId,
    rootResource,
    username,
    showChat,
    isChatActive,
    currentResourceId,
    currentResourcePath,
    isResourceActive,
    onAddToContext,
    canBrowseResources,
    showResources = true,
  } = props;
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { open, isMobile } = useSidebar();

  useSidebarInit({
    shareId,
    rootResource,
    currentResourceId,
    currentResourcePath,
    canBrowseResources,
    showResources,
  });

  return (
    <Sidebar className="border-none">
      <SidebarHeader className="pt-[16px] gap-[10px] pr-0">
        <SidebarMenu>
          <SidebarMenuItem
            className={cn({
              'flex justify-between items-center': open,
            })}
          >
            <SidebarMenuButton className="gap-[6px] w-full px-1.5 h-auto">
              <div className="flex shrink-0 rounded-[8px] size-[24px] text-[12px] items-center justify-center bg-primary text-primary-foreground dark:bg-accent dark:text-accent-foreground">
                {username.charAt(0).toUpperCase()}
              </div>
              <span className="truncate">
                {t('share.share.user_share', { username })}
              </span>
            </SidebarMenuButton>
            {open && !isMobile && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <SidebarTrigger
                      data-product-button="share_sidebar_collapse_button"
                      className={sidebarToolbarIconButtonClassName}
                    />
                  </TooltipTrigger>
                  <TooltipContent>{t('sidebar.collapse')}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
          </SidebarMenuItem>
        </SidebarMenu>
        {showChat && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={isChatActive}
                className="h-auto py-1.5 pr-1"
              >
                <div
                  className="flex cursor-pointer items-center gap-2"
                  data-product-button="share_sidebar_chat_button"
                  onClick={() => navigate(`/s/${shareId}/chat`)}
                >
                  <ChatIcon className="size-4" />
                  <span className="font-normal">{t('chat.title')}</span>
                </div>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
      </SidebarHeader>
      <ResourceTree
        shareId={shareId}
        showChat={showChat}
        isChatActive={isChatActive}
        isResourceActive={isResourceActive}
        onAddToContext={onAddToContext}
        canBrowseResources={canBrowseResources}
        showResources={showResources}
      />
      <SidebarRail className="opacity-0" />
    </Sidebar>
  );
}
