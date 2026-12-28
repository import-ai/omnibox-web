import { ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { CrownIcon } from '@/assets/icons/CrownIcon';
import { UpgradeIcon } from '@/assets/icons/UpgradeIcon';
import { Button } from '@/components/Button';
import { usePricing } from '@/components/pricing/pricingContext';
import { SidebarTriggerButton } from '@/components/SidebarTriggerButton';
import { Avatar } from '@/components/ui/Avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/Sidebar';
// import useFeaturePreviews from '@/hooks/useFeaturePreviews';
import { Namespace } from '@/interface';
import { resetChatForNamespaceSwitch } from '@/lib/chatBridge';
import { onOverlayClose } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { SettingButton } from '@/page/settings/SettingButton';
import { useSidebarStore } from '@/page/sidebar/store';
import { Logout } from '@/page/user/Logout';

import { canCreateNamespace, getPricingEntryVariant } from '../pricingEntry';
import Generate from './Generate';
import { InviteButton } from './InviteButton';
import { NamespaceList } from './NamespaceList';
import NamespaceMember from './NamespaceMember';
import { NamespaceVersionBadge } from './NamespaceVersionBadge';

interface IProps {
  commercial?: boolean;
  namespaceId: string;
  namespaces: Namespace[];
}

export function Switcher(props: IProps) {
  const { commercial, namespaceId, namespaces } = props;
  const { open } = useSidebar();
  const { t } = useTranslation();
  const { showPricing } = usePricing();
  const navigate = useNavigate();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  // TODO: Re-enable feature preview loading when a new preview is available.
  // useFeaturePreviews();

  const current = useMemo(() => {
    const found = namespaces.find(item => item.id === namespaceId);
    return found || { name: 'Unknown', id: '' };
  }, [namespaceId, namespaces]);
  const pricingEntryVariant = commercial
    ? getPricingEntryVariant(current)
    : undefined;
  const handleNamespaceSelect = (item: Namespace) => {
    if (item.id === namespaceId) {
      return;
    }
    resetChatForNamespaceSwitch(namespaceId);
    useSidebarStore.getState().clear();
    navigate(`/${item.id}/chat`);
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem
        className={cn({
          'flex items-center justify-between': open,
        })}
      >
        <DropdownMenu open={dropdownOpen} onOpenChange={setDropdownOpen}>
          <DropdownMenuTrigger
            asChild
            data-product-button="sidebar_switch_workspace_button"
          >
            <SidebarMenuButton className="h-auto w-full cursor-pointer gap-1.5 px-1.5">
              <div className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-primary text-xs text-primary-foreground dark:bg-neutral-700 dark:text-white">
                {current.name?.charAt(0)?.toUpperCase() || '?'}
              </div>
              <span className="truncate">{current.name}</span>
              <ChevronDown className="opacity-50" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            onPointerDownOutside={onOverlayClose(
              'sidebar_overlay_close',
              'namespace'
            )}
            align="start"
            side="bottom"
            sideOffset={4}
            className="w-64 rounded-lg border border-border ring-0"
          >
            <DropdownMenuLabel>
              <div className="flex items-center gap-1 pt-1 text-left text-sm">
                <Avatar className="flex size-8 items-center justify-center rounded-lg bg-primary font-normal text-primary-foreground after:hidden dark:bg-neutral-700 dark:text-white">
                  {current.name?.charAt(0)?.toUpperCase() || '?'}
                </Avatar>
                <div className="grid min-w-0 flex-1 text-left text-sm leading-tight gap-0.5">
                  <span className="truncate font-semibold">{current.name}</span>
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <NamespaceMember namespaceId={namespaceId} />
                    <NamespaceVersionBadge namespace={current} />
                  </div>
                </div>
              </div>
            </DropdownMenuLabel>
            {pricingEntryVariant && (
              <DropdownMenuLabel className="p-0">
                <Button
                  data-product-button="sidebar_workspace_upgrade_button"
                  trackName="sidebar_plan_upgrade"
                  size="sm"
                  variant="ghost"
                  className="h-8 w-full justify-start gap-1 px-2 text-blue-500 hover:text-blue-500"
                  onClick={() => {
                    setDropdownOpen(false);
                    showPricing({
                      namespaceId,
                      tab: 'upgrade',
                      entry: 'namespace_switcher',
                    });
                  }}
                >
                  {pricingEntryVariant === 'upgrade' ? (
                    <UpgradeIcon className="size-4 shrink-0" />
                  ) : (
                    <CrownIcon className="size-4 shrink-0" />
                  )}
                  <span>{t(`namespace.${pricingEntryVariant}`)}</span>
                </Button>
              </DropdownMenuLabel>
            )}
            <DropdownMenuLabel className="p-0">
              <SettingButton onOpen={() => setDropdownOpen(false)} />
            </DropdownMenuLabel>
            <DropdownMenuLabel className="p-0">
              <InviteButton namespaceId={namespaceId} />
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="mx-0" />
            <DropdownMenuLabel className="py-2 text-xs font-medium text-muted-foreground">
              {t('namespace.name')}
            </DropdownMenuLabel>
            <div
              className="max-h-[35vh] overflow-y-auto overflow-x-hidden"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              <NamespaceList
                namespaces={namespaces}
                currentId={namespaceId}
                onSelect={handleNamespaceSelect}
              />
            </div>
            <DropdownMenuSeparator className="mx-0" />
            {canCreateNamespace(commercial) && (
              <DropdownMenuLabel className="p-0">
                <Generate onCloseDropdown={() => setDropdownOpen(false)} />
              </DropdownMenuLabel>
            )}
            <DropdownMenuLabel className="p-0">
              <Logout />
            </DropdownMenuLabel>
          </DropdownMenuContent>
        </DropdownMenu>
        <SidebarTriggerButton collapse={false} />
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
