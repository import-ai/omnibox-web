import {
  ChevronRight,
  FilePlus,
  FileUp,
  FolderPlus,
  Link,
  MoreHorizontal,
} from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { RssFolderDefaultIcon } from '@/assets/icons/RssFolderDefaultIcon';
import { SmartFolderDefaultIcon } from '@/assets/icons/SmartFolderDefaultIcon';
import { BehaviorExposure } from '@/components/BehaviorExposure';
import { ContextMenuContent } from '@/components/ContextMenuContent';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import { usePaywall } from '@/components/paywall/paywallContext';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/tooltip';
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/ContextMenu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/Sidebar';
import { Spinner } from '@/components/ui/Spinner';
import { type Namespace, SpaceType } from '@/interface';
import { isStorageQuotaError } from '@/lib/paywallErrors';
import { requestErrorEventId } from '@/lib/requestErrorEvent';
import { onOverlayClose, trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { newFileEditorLocationState } from '@/page/resource/editor/focusNewFileTitle';
import { navigateToResource } from '@/page/resource/resourceNavigation';
import type { SmartFolderOwnerScope } from '@/page/sidebar/components/smart-folder';
import { useExpiredNamespaceGate } from '@/page/sidebar/hooks/useExpiredNamespaceGate';
import { useSpaceDrop } from '@/page/sidebar/hooks/useSpaceDrop';
import type { RssFolderQuotaExhausted } from '@/page/sidebar/rssFolderQuota';
import type { TreeNode } from '@/page/sidebar/store';
import { useSidebarStore } from '@/page/sidebar/store';
import { isManagedChildrenNode } from '@/page/sidebar/store/utils';
import { useGuideAnchor } from '@/page/sidebar/uploadGuide';
import {
  locateSidebarResource,
  triggerGlobalFileUpload,
} from '@/page/sidebar/utils';
import { flattenExpandedResources } from '@/page/sidebar/virtualResourceTree';
import type { ResourceSortOptions } from '@/service/resource';

import { useMenuTriggerPress } from './menuTriggerPress';
import ResourceNode from './ResourceNode';
import { ResourceSortMenu } from './ResourceSortMenu';
import { menuIconClass, menuItemClass } from './shared';
import {
  VirtualEmptyFolderRow,
  VirtualResourceRows,
} from './VirtualResourceRows';

interface SpaceSectionContentProps {
  rootNode: TreeNode;
  spaceType: SpaceType;
  namespaceId: string;
  rootId: string;
  isOpen: boolean;
  hasTeamspace: boolean;
  currentNamespace?: Namespace;
  onBatchDelete: () => void;
  onBatchMove: () => void;
  onBatchCreate: () => void;
  onAddToChat: () => void;
  onCreateSmartFolder: (ownerScope: SmartFolderOwnerScope) => void;
  onCreateRssFolder: (spaceType: SpaceType) => void;
  smartFolderQuotaExhausted: Partial<Record<SmartFolderOwnerScope, boolean>>;
  rssFolderQuotaExhausted: RssFolderQuotaExhausted;
  resourceSort: ResourceSortOptions;
  sorting: boolean;
  onResourceSortChange: (sort: ResourceSortOptions) => void;
}

export function SpaceSectionContent({
  rootNode,
  spaceType,
  namespaceId,
  rootId,
  isOpen,
  hasTeamspace,
  currentNamespace,
  onBatchDelete,
  onBatchMove,
  onBatchCreate,
  onAddToChat,
  onCreateSmartFolder,
  onCreateRssFolder,
  smartFolderQuotaExhausted,
  rssFolderQuotaExhausted,
  resourceSort,
  sorting,
  onResourceSortChange,
}: SpaceSectionContentProps) {
  const { t } = useTranslation();
  const { showPaywall } = usePaywall();
  const blockExpired = useExpiredNamespaceGate(namespaceId, currentNamespace);
  const navigate = useNavigate();
  const menuTriggerPress = useMenuTriggerPress();

  const upload = useSidebarStore(s => s.dialogs.upload[rootId]);
  const { buttonRef, guide, onMenuChange } = useGuideAnchor(
    namespaceId,
    spaceType,
    upload !== undefined
  );
  const nodes = useSidebarStore(s => s.nodes);
  const nodeUI = useSidebarStore(s => s.ui);
  const activeId = useSidebarStore(s => s.activeId);
  const rows = useMemo(
    () =>
      flattenExpandedResources(
        rootNode.children,
        nodes,
        id => nodeUI[id]?.expanded === true,
        id => {
          const node = nodes[id];
          const ui = nodeUI[id];
          return (
            !!node && !!ui?.loaded && !ui.loading && isManagedChildrenNode(node)
          );
        }
      ),
    [nodeUI, nodes, rootNode.children]
  );

  const entryTrackProps = { space_type: spaceType, entry: 'space_menu' };
  const handleCreateFolder = () => {
    if (blockExpired('sidebar_folder_create')) return;
    trackButtonClick('sidebar_folder_create', entryTrackProps);
    useSidebarStore.getState().openCreateFolderDialog(rootId);
  };

  const handleCreateLink = () => {
    if (blockExpired('sidebar_link_open')) return;
    trackButtonClick('sidebar_link_open', entryTrackProps);
    useSidebarStore.getState().openCreateLinkDialog(rootId);
  };

  const smartFolderDisabled = smartFolderQuotaExhausted[spaceType] === true;
  const rssFolderDisabled = rssFolderQuotaExhausted[spaceType] === true;

  const {
    ref: dropRef,
    isOver,
    canDrop,
    isFileDragOver,
  } = useSpaceDrop({
    spaceId: rootId,
    namespaceId,
  });

  const handleHeaderToggle = () => {
    trackButtonClick('sidebar_section_toggle');
    useSidebarStore.getState().toggleSpace(spaceType);
  };

  const handleUploadClick = (guideId?: string) => {
    trackButtonClick('sidebar_file_upload', entryTrackProps);
    if (blockExpired('sidebar_upload')) return;
    triggerGlobalFileUpload(rootId, guideId);
  };

  const handleCreateFile = () => {
    if (blockExpired('sidebar_file_create')) return;
    trackButtonClick('sidebar_file_create', entryTrackProps);
    useSidebarStore
      .getState()
      .create(rootId, 'doc', undefined, {
        muteCodes: ['storage_quota_exceeded'],
      })
      .then(async id => {
        navigateToResource(navigate, `/${namespaceId}/${id}/edit`, {
          state: newFileEditorLocationState(),
        });
        await locateSidebarResource(id);
      })
      .catch(error => {
        if (!isStorageQuotaError(error)) return;
        showPaywall(
          currentNamespace?.expired ? 'namespace_expired' : 'storage_limit',
          {
            namespaceId,
            tier: currentNamespace?.tier,
            isOwner: currentNamespace?.is_owner,
            trigger: 'sidebar_file_create',
            parentEventId: requestErrorEventId(error),
          }
        );
      });
  };

  const handleCreateSmartFolder = () => {
    if (blockExpired('sidebar_smart_folder_create')) return;
    if (smartFolderDisabled) {
      showPaywall('smart_folder_limit', {
        namespaceId,
        tier: currentNamespace?.tier,
        isOwner: currentNamespace?.is_owner,
        trigger: 'sidebar_smart_folder_create',
      });
      return;
    }
    trackButtonClick('sidebar_smart_folder_create', entryTrackProps);
    onCreateSmartFolder(spaceType);
  };

  const handleCreateRssFolder = () => {
    if (blockExpired('sidebar_rss_folder_create')) return;
    if (rssFolderDisabled) {
      showPaywall('rss_folder_limit', {
        namespaceId,
        tier: currentNamespace?.tier,
        isOwner: currentNamespace?.is_owner,
        trigger: 'sidebar_rss_folder_create',
      });
      return;
    }
    trackButtonClick('sidebar_feed_create', entryTrackProps);
    onCreateRssFolder(spaceType);
  };

  return (
    <SidebarGroup
      ref={dropRef}
      className={cn('md:pr-0', {
        'bg-sidebar-border text-sidebar-accent-foreground':
          isFileDragOver || (canDrop && isOver),
      })}
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <SidebarMenuButton
            asChild
            className="group/sidebar-header h-(--sidebar-row-height) py-0"
          >
            <div className="relative size-full">
              <SidebarGroupLabel
                onClick={handleHeaderToggle}
                className="mr-6 flex h-full cursor-pointer items-center gap-1 font-normal leading-none text-muted-foreground"
              >
                {spaceType ? t(spaceType) : ''}
                <ChevronRight
                  className={cn(
                    'size-3! shrink-0 text-muted-foreground transition-transform',
                    isOpen && 'rotate-90'
                  )}
                />
              </SidebarGroupLabel>
              <DropdownMenu onOpenChange={onMenuChange}>
                <TooltipProvider>
                  <Tooltip open={guide?.phase === 'visible'}>
                    <TooltipTrigger asChild>
                      <DropdownMenuTrigger
                        asChild
                        {...menuTriggerPress.triggerProps}
                      >
                        {upload !== undefined ? (
                          <SidebarMenuAction
                            asChild
                            className="pointer-events-none right-2 top-1/2 -translate-y-1/2 size-4 text-muted-foreground focus-visible:outline-hidden focus-visible:ring-transparent group-hover/sidebar-header:pointer-events-auto"
                          >
                            <span>
                              {upload ? (
                                <TooltipProvider>
                                  <Tooltip delayDuration={0}>
                                    <TooltipTrigger asChild>
                                      <span className="[&>svg]:size-4">
                                        <Spinner />
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent>{upload}</TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              ) : (
                                <span>
                                  <Spinner />
                                </span>
                              )}
                            </span>
                          </SidebarMenuAction>
                        ) : (
                          <SidebarMenuAction
                            asChild
                            className={cn(
                              sidebarToolbarIconButtonClassName,
                              'right-2 top-1/2 size-4 -translate-y-1/2 cursor-pointer focus-visible:outline-hidden focus-visible:ring-transparent active:translate-y-[calc(-50%+1px)] select-none'
                            )}
                          >
                            <button
                              aria-label={t(spaceType)}
                              ref={buttonRef}
                              data-upload-guide-anchor={guide?.id}
                              onClick={() =>
                                trackButtonClick('sidebar_section_open', {
                                  space_type: spaceType,
                                  guide_id: guide?.id,
                                })
                              }
                              type="button"
                            >
                              <MoreHorizontal />
                            </button>
                          </SidebarMenuAction>
                        )}
                      </DropdownMenuTrigger>
                    </TooltipTrigger>
                    {guide?.phase === 'visible' && (
                      <TooltipContent
                        side="right"
                        sideOffset={8}
                        data-business-target="invite_referral_upload_guide"
                        data-task-module={guide.taskModule}
                        data-guide-id={guide.id}
                      >
                        {t('inviteReferral.tasks.uploadGuide')}
                      </TooltipContent>
                    )}
                  </Tooltip>
                </TooltipProvider>
                <DropdownMenuContent
                  onPointerDownOutside={onOverlayClose(
                    'sidebar_overlay_close',
                    'space_menu'
                  )}
                  side="right"
                  sideOffset={10}
                  align="start"
                  className="w-auto! min-w-36"
                  {...menuTriggerPress.contentProps}
                >
                  <BehaviorExposure
                    target="resource_creation_entry"
                    props={{
                      entry: 'create_file',
                      space_type: spaceType,
                      location: 'root_menu',
                    }}
                  >
                    <DropdownMenuItem
                      data-business-entry="create_file"
                      data-business-placement="root_menu"
                      className={menuItemClass}
                      onClick={handleCreateFile}
                    >
                      <FilePlus className={menuIconClass} />
                      {t('actions.create_file')}
                    </DropdownMenuItem>
                  </BehaviorExposure>
                  <BehaviorExposure
                    target="resource_creation_entry"
                    props={{
                      entry: 'create_folder',
                      space_type: spaceType,
                      location: 'root_menu',
                    }}
                  >
                    <DropdownMenuItem
                      data-business-entry="create_folder"
                      data-business-placement="root_menu"
                      className={menuItemClass}
                      onClick={handleCreateFolder}
                    >
                      <FolderPlus className={menuIconClass} />
                      {t('actions.create_folder')}
                    </DropdownMenuItem>
                  </BehaviorExposure>
                  <BehaviorExposure
                    target="resource_creation_entry"
                    props={{
                      entry: 'create_rss_folder',
                      space_type: spaceType,
                      location: 'root_menu',
                    }}
                  >
                    <DropdownMenuItem
                      data-business-entry="create_rss_folder"
                      data-business-placement="root_menu"
                      className={menuItemClass}
                      onClick={handleCreateRssFolder}
                    >
                      <RssFolderDefaultIcon className={menuIconClass} />
                      {t('actions.create_rss_folder')}
                    </DropdownMenuItem>
                  </BehaviorExposure>
                  <BehaviorExposure
                    target="resource_creation_entry"
                    props={{
                      entry: 'create_smart_folder',
                      space_type: spaceType,
                      location: 'root_menu',
                    }}
                  >
                    <DropdownMenuItem
                      data-business-entry="create_smart_folder"
                      data-business-placement="root_menu"
                      className={menuItemClass}
                      onClick={handleCreateSmartFolder}
                    >
                      <SmartFolderDefaultIcon className={menuIconClass} />
                      {t('actions.create_smart_folder')}
                    </DropdownMenuItem>
                  </BehaviorExposure>
                  <BehaviorExposure
                    target="resource_creation_entry"
                    props={{
                      entry: 'upload_file',
                      space_type: spaceType,
                      location: 'root_menu',
                    }}
                  >
                    <DropdownMenuItem
                      data-business-entry="upload_file"
                      data-business-placement="root_menu"
                      className={menuItemClass}
                      data-guide-id={guide?.id}
                      onClick={() => handleUploadClick(guide?.id)}
                    >
                      <FileUp className={menuIconClass} />
                      {t('actions.upload_file')}
                    </DropdownMenuItem>
                  </BehaviorExposure>
                  <BehaviorExposure
                    target="resource_creation_entry"
                    props={{
                      entry: 'add_link',
                      space_type: spaceType,
                      location: 'root_menu',
                    }}
                  >
                    <DropdownMenuItem
                      data-business-entry="add_link"
                      data-business-placement="root_menu"
                      className={menuItemClass}
                      onClick={handleCreateLink}
                    >
                      <Link className={menuIconClass} />
                      {t('actions.add_link')}
                    </DropdownMenuItem>
                  </BehaviorExposure>
                  <ResourceSortMenu
                    value={resourceSort}
                    disabled={sorting}
                    onChange={onResourceSortChange}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </SidebarMenuButton>
        </ContextMenuTrigger>
        <ContextMenuContent
          onPointerDownOutside={onOverlayClose(
            'sidebar_overlay_close',
            'space_menu'
          )}
        >
          <BehaviorExposure
            target="resource_creation_entry"
            props={{
              entry: 'create_file',
              space_type: spaceType,
              location: 'root_menu',
            }}
          >
            <ContextMenuItem
              data-business-entry="create_file"
              data-business-placement="root_menu"
              className={menuItemClass}
              onClick={handleCreateFile}
            >
              <FilePlus className={menuIconClass} />
              {t('actions.create_file')}
            </ContextMenuItem>
          </BehaviorExposure>
          <BehaviorExposure
            target="resource_creation_entry"
            props={{
              entry: 'create_folder',
              space_type: spaceType,
              location: 'root_menu',
            }}
          >
            <ContextMenuItem
              data-business-entry="create_folder"
              data-business-placement="root_menu"
              className={menuItemClass}
              onClick={handleCreateFolder}
            >
              <FolderPlus className={menuIconClass} />
              {t('actions.create_folder')}
            </ContextMenuItem>
          </BehaviorExposure>
          <BehaviorExposure
            target="resource_creation_entry"
            props={{
              entry: 'create_rss_folder',
              space_type: spaceType,
              location: 'root_menu',
            }}
          >
            <ContextMenuItem
              data-business-entry="create_rss_folder"
              data-business-placement="root_menu"
              className={menuItemClass}
              onClick={handleCreateRssFolder}
            >
              <RssFolderDefaultIcon className={menuIconClass} />
              {t('actions.create_rss_folder')}
            </ContextMenuItem>
          </BehaviorExposure>
          <BehaviorExposure
            target="resource_creation_entry"
            props={{
              entry: 'create_smart_folder',
              space_type: spaceType,
              location: 'root_menu',
            }}
          >
            <ContextMenuItem
              data-business-entry="create_smart_folder"
              data-business-placement="root_menu"
              className={menuItemClass}
              onClick={handleCreateSmartFolder}
            >
              <SmartFolderDefaultIcon className={menuIconClass} />
              {t('actions.create_smart_folder')}
            </ContextMenuItem>
          </BehaviorExposure>
          <BehaviorExposure
            target="resource_creation_entry"
            props={{
              entry: 'upload_file',
              space_type: spaceType,
              location: 'root_menu',
            }}
          >
            <ContextMenuItem
              data-business-entry="upload_file"
              data-business-placement="root_menu"
              className={menuItemClass}
              onClick={() => handleUploadClick()}
            >
              <FileUp className={menuIconClass} />
              {t('actions.upload_file')}
            </ContextMenuItem>
          </BehaviorExposure>
          <BehaviorExposure
            target="resource_creation_entry"
            props={{
              entry: 'add_link',
              space_type: spaceType,
              location: 'root_menu',
            }}
          >
            <ContextMenuItem
              data-business-entry="add_link"
              data-business-placement="root_menu"
              className={menuItemClass}
              onClick={handleCreateLink}
            >
              <Link className={menuIconClass} />
              {t('actions.add_link')}
            </ContextMenuItem>
          </BehaviorExposure>
          <ResourceSortMenu
            variant="context"
            value={resourceSort}
            disabled={sorting}
            onChange={onResourceSortChange}
          />
        </ContextMenuContent>
      </ContextMenu>
      {isOpen && (
        <SidebarGroupContent>
          <SidebarMenu className="gap-0.5">
            {rootNode.children.length > 0 ? (
              <VirtualResourceRows
                listId={rootId}
                publishSpans
                revealId={activeId}
                rows={rows}
                renderEmpty={({ depth, parentId }) => (
                  <VirtualEmptyFolderRow depth={depth} parentId={parentId} />
                )}
                renderNode={({ depth, id }) => (
                  <ResourceNode
                    nodeId={id}
                    depth={depth}
                    renderChildren={false}
                    hasTeamspace={hasTeamspace}
                    currentNamespace={currentNamespace}
                    onBatchDelete={onBatchDelete}
                    onBatchMove={onBatchMove}
                    onBatchCreate={onBatchCreate}
                    onAddToChat={onAddToChat}
                  />
                )}
              />
            ) : (
              <SidebarMenuItem>
                <div className="my-px flex h-8 cursor-not-allowed items-center pl-7 pr-2 text-sm text-muted-foreground">
                  {t('notification_modal.empty')}
                </div>
              </SidebarMenuItem>
            )}
          </SidebarMenu>
        </SidebarGroupContent>
      )}
    </SidebarGroup>
  );
}
