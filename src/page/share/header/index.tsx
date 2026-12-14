import { useTranslation } from 'react-i18next';

import { SidebarTriggerButton } from '@/components/SidebarTriggerButton';
import { LanguageToggle } from '@/components/toggle/LanguageToggle';
import { ThemeToggle } from '@/components/toggle/ThemeToggle';
import { useSidebar } from '@/components/ui/Sidebar';
import { PathItem } from '@/interface';
import { cn } from '@/lib/utils';
import { ResourceCommentsToggleButton } from '@/page/resource/comments/ResourceCommentsToggleButton';
import { getTime } from '@/page/resource/utils';

import Actions from './ShareActions';
import ShareBreadcrumb from './ShareBreadcrumb';

interface ShareHeaderProps {
  resource?: {
    id: string;
    name?: string;
    resource_type: string;
    updated_at?: string;
    created_at?: string;
    path?: PathItem[];
  } | null;
  wide?: boolean;
  onWide?: (wide: boolean) => void;
  showSidebarTrigger?: boolean;
  showComments?: boolean;
}

export default function ShareHeader({
  resource,
  wide,
  onWide,
  showSidebarTrigger = true,
  showComments = false,
}: ShareHeaderProps) {
  const { i18n } = useTranslation();
  const { open } = useSidebar();

  const timeText = resource ? getTime(resource as any, i18n) : '';

  return (
    <header
      data-share-header=""
      className="flex min-h-[48px] min-w-0 shrink-0 items-center gap-2 overflow-hidden rounded-[16px] bg-background"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 px-3 sm:gap-2">
        {showSidebarTrigger && <SidebarTriggerButton collapse />}
        <ShareBreadcrumb
          path={resource?.path}
          fallbackId={resource?.id}
          fallbackName={resource?.name}
          className={cn('min-w-0', {
            'ml-2': open,
          })}
        />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2 pr-3 text-sm">
        {timeText && (
          <div className="hidden font-medium text-muted-foreground md:inline-block">
            {timeText}
          </div>
        )}
        <LanguageToggle />
        <ThemeToggle />
        {resource && (
          <Actions resource={resource} wide={wide} onWide={onWide} />
        )}
        {showComments && <ResourceCommentsToggleButton hideWhenOpen />}
      </div>
    </header>
  );
}
