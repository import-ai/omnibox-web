import { MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { BehaviorExposure } from '@/components/BehaviorExposure';
import { FolderNameDialog } from '@/components/FolderNameDialog';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { SidebarMenuAction } from '@/components/ui/Sidebar';
import { Spinner } from '@/components/ui/Spinner';
import { useIsTouch } from '@/hooks/useIsTouch';
import { onOverlayClose, trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import MoveTo from '@/page/resource/actions/move';
import type { UseNodeActionsReturn } from '@/page/sidebar/hooks/useNodeActions';
import { useNodeMenu } from '@/page/sidebar/hooks/useNodeMenu';
import type { TreeNode } from '@/page/sidebar/store/types';

import { DisabledMenuTooltip } from './DisabledMenuTooltip';
import { useMenuTriggerPress } from './menuTriggerPress';
import { menuIconClass, menuItemClass } from './shared';

interface NodeActionsContentProps {
  nodeId: string;
  namespaceId: string;
  node: TreeNode;
  actions: UseNodeActionsReturn;
  upload?: string;
  onRename?: () => void;
}

export function NodeActionsContent({
  nodeId,
  namespaceId,
  node,
  actions,
  upload,
  onRename,
}: NodeActionsContentProps) {
  const { t } = useTranslation();
  const isTouch = useIsTouch();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerPress = useMenuTriggerPress();

  const menu = useNodeMenu(actions, () => {
    setMenuOpen(false);
    window.setTimeout(() => {
      onRename?.();
    }, 150);
  });

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild {...menuTriggerPress.triggerProps}>
          {upload !== undefined ? (
            <>
              {upload ? (
                <TooltipProvider>
                  <Tooltip delayDuration={0}>
                    <TooltipTrigger asChild>
                      <SidebarMenuAction className="pointer-events-none right-2 size-4 focus-visible:outline-hidden focus-visible:ring-transparent group-hover/sidebar-item:pointer-events-auto peer-data-[size=default]/menu-button:top-1/2 -translate-y-1/2">
                        <Spinner />
                      </SidebarMenuAction>
                    </TooltipTrigger>
                    <TooltipContent>{upload}</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              ) : (
                <SidebarMenuAction className="pointer-events-none right-2 size-4 focus-visible:outline-hidden focus-visible:ring-transparent group-hover/sidebar-item:pointer-events-auto peer-data-[size=default]/menu-button:top-1/2 -translate-y-1/2">
                  <Spinner />
                </SidebarMenuAction>
              )}
            </>
          ) : (
            <SidebarMenuAction
              asChild
              className={cn(
                sidebarToolbarIconButtonClassName,
                'right-2 size-4 cursor-pointer focus-visible:outline-hidden focus-visible:ring-transparent peer-data-[size=default]/menu-button:top-1/2 -translate-y-1/2 active:translate-y-[calc(-50%+1px)] select-none',
                isTouch
                  ? 'pointer-events-auto opacity-100'
                  : 'pointer-events-none opacity-0 group-hover/sidebar-item:pointer-events-auto group-hover/sidebar-item:opacity-100'
              )}
            >
              <button
                onClick={() => trackButtonClick('sidebar_resource_open')}
                type="button"
              >
                <MoreHorizontal />
              </button>
            </SidebarMenuAction>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          onPointerDownOutside={onOverlayClose(
            'sidebar_overlay_close',
            'resource_menu'
          )}
          side="right"
          align="start"
          sideOffset={10}
          className="w-auto! min-w-36"
          {...menuTriggerPress.contentProps}
        >
          {menu.items.map(item => {
            if (item.separator) {
              return <DropdownMenuSeparator key={item.key} />;
            }

            const Icon = item.icon;
            const menuItem = (
              <BehaviorExposure
                key={item.key}
                target="resource_creation_entry"
                active={[
                  'create_file',
                  'create_folder',
                  'create_rss_folder',
                  'upload_file',
                  'add_link',
                ].includes(item.key)}
                props={{
                  entry: item.key,
                  space_type: node.spaceType,
                  location: 'child_menu',
                }}
              >
                <DropdownMenuItem
                  key={item.key}
                  data-business-entry={
                    item.key === 'batch_create' ? 'batch_folder' : item.key
                  }
                  data-business-placement="child_menu"
                  variant={item.destructive ? 'destructive' : 'default'}
                  className={cn(
                    menuItemClass,
                    item.disabled &&
                      'cursor-not-allowed text-muted-foreground opacity-50'
                  )}
                  onClick={item.disabled ? undefined : item.onClick}
                  onSelect={item.onSelect}
                  disabled={item.disabled && !item.disabledTip}
                  aria-disabled={item.disabled}
                >
                  <Icon className={menuIconClass} />
                  {item.label}
                </DropdownMenuItem>
              </BehaviorExposure>
            );

            if (item.disabled && item.disabledTip) {
              return (
                <DisabledMenuTooltip key={item.key} content={item.disabledTip}>
                  {menuItem}
                </DisabledMenuTooltip>
              );
            }

            return menuItem;
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      {actions.moveTo && (
        <MoveTo
          open={true}
          resourceIds={[nodeId]}
          onOpenChange={actions.setMoveTo}
          namespaceId={namespaceId}
          sourceResourceType={node.resourceType}
          onFinished={actions.handleMoveFinished}
        />
      )}
      {node.resourceType === 'folder' && (
        <FolderNameDialog
          cancelTrackName="sidebar_folder_cancel"
          confirmTrackName="sidebar_folder_save"
          open={actions.folderEditOpen}
          resourceId={nodeId}
          initialName={node.name || ''}
          title={t('folder.edit_dialog.title')}
          confirmText={t('folder.edit_dialog.submit')}
          onOpenChange={actions.setFolderEditOpen}
          onConfirm={actions.handleRenameFolder}
        />
      )}
    </>
  );
}
