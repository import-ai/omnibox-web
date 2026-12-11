import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { Arrow } from '@/assets/icons/Arrow';
import { Button } from '@/components/Button';
import ResourceTypeIcon from '@/components/ResourceTypeIcon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/Collapsible';
import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  useSidebar,
} from '@/components/ui/Sidebar';
import { Spinner } from '@/components/ui/Spinner';
import { useIsMobile } from '@/hooks/useMobile';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { getShareResourceNavigationTarget } from '@/page/share/sidebar/navigation';
import type { TreeNode } from '@/page/share/sidebar/store';
import { useSidebarStore } from '@/page/share/sidebar/store';

import Action from './NodeActions';
import ContextMenuMain from './NodeContextMenu';
import ResourceNode from './ResourceNode';
import { ResourceTreeProps } from './ResourceNode';

interface ResourceNodeContentProps extends ResourceTreeProps {
  depth?: number;
  node: TreeNode;
  nodeId: string;
  renderChildren?: boolean;
}

// One nested SidebarMenuSub: mx-3.5 + border-l + px-2.5. mr-0/pr-0 keep the left side.
const SHARE_SUBMENU_INSET = 25;

export function ResourceNodeContent({
  node,
  nodeId,
  shareId,
  showChat,
  isChatActive,
  isResourceActive,
  onAddToContext,
  canBrowseResources,
  depth = 0,
  renderChildren = true,
}: ResourceNodeContentProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { setOpenMobile } = useSidebar();

  const nodeUI = useSidebarStore(s => s.ui[nodeId]);
  const canRenderChildren = canBrowseResources && node.children.length > 0;
  const canExpand = node.hasChildren && canBrowseResources;
  const isExpanded = canExpand && nodeUI?.expanded === true;
  const isActive = isResourceActive(nodeId);
  const navigationTarget = getShareResourceNavigationTarget({
    id: node.id,
    parentId: node.parentId,
    attrs: node.attrs,
  });

  const handleNavigate = (id: string, edit?: boolean, activeKey?: string) => {
    const state = {
      fromSidebar: true,
      ...(activeKey ? { sidebarActiveKey: activeKey } : {}),
    };

    if (edit) {
      navigate(`/s/${shareId}/${id}`, { state });
    } else if (id === 'chat') {
      navigate(`/s/${shareId}/chat`);
    } else {
      navigate(`/s/${shareId}/${id}`, { state });
    }
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  const handleExpand = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (isExpanded) {
      useSidebarStore.getState().collapse(nodeId);
    } else {
      useSidebarStore.getState().expand(nodeId);
    }
  };

  const handleActive = () => {
    trackButtonClick('share_resource_select', { id: nodeId });
    if (canExpand) {
      if (isActive) {
        handleExpand();
      } else {
        handleNavigate(
          navigationTarget.resourceId,
          false,
          navigationTarget.sidebarActiveKey
        );
        useSidebarStore.getState().activate(nodeId);
        if (!isExpanded) {
          useSidebarStore.getState().expand(nodeId);
        }
      }
    } else {
      handleNavigate(
        navigationTarget.resourceId,
        false,
        navigationTarget.sidebarActiveKey
      );
      useSidebarStore.getState().activate(nodeId);
    }
  };

  return (
    <SidebarMenuItem>
      <Collapsible open={isExpanded} className="group/collapsible">
        <CollapsibleTrigger asChild>
          <ContextMenuMain
            nodeId={nodeId}
            shareId={shareId}
            showChat={showChat}
            isChatActive={isChatActive}
            onAddToContext={onAddToContext}
          >
            <div
              className="group/sidebar-item relative my-px rounded-md hover:bg-sidebar-accent"
              style={
                depth > 0
                  ? { marginLeft: depth * SHARE_SUBMENU_INSET }
                  : undefined
              }
            >
              {Array.from({ length: depth }, (_, level) => (
                <span
                  key={level}
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 w-px bg-sidebar-border"
                  style={{
                    left: (level - depth) * SHARE_SUBMENU_INSET + 14,
                  }}
                />
              ))}
              <Tooltip delayDuration={0} disableHoverableContent>
                <TooltipTrigger asChild>
                  <SidebarMenuButton
                    asChild
                    className="h-auto gap-1 py-1.5 transition-none group-hover/sidebar-item:pr-[30px]! group-has-data-[sidebar=menu-action]/menu-item:pr-1 data-[active=true]:bg-sidebar-accent data-[active=true]:font-normal"
                    onClick={handleActive}
                    isActive={isActive}
                  >
                    <div
                      data-resource-id={nodeId}
                      className={cn('list flex cursor-pointer', {
                        'pl-1': canExpand,
                        'pl-7': !canExpand,
                      })}
                    >
                      {canExpand &&
                        (nodeUI?.loading ? (
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-5 cursor-pointer border-none bg-transparent shadow-none hover:bg-transparent dark:hover:bg-transparent"
                          >
                            <Spinner />
                          </Button>
                        ) : (
                          <Button
                            trackName="share_node_toggle"
                            size="icon"
                            variant="ghost"
                            className="size-5 cursor-pointer border-none bg-transparent text-muted-foreground shadow-none hover:bg-transparent dark:hover:bg-transparent"
                            onClick={event => {
                              event.preventDefault();
                              event.stopPropagation();
                              handleExpand();
                            }}
                          >
                            <Arrow
                              className={cn(
                                'transition-transform',
                                isExpanded && 'rotate-90'
                              )}
                            />
                          </Button>
                        ))}
                      <ResourceTypeIcon
                        expand={isExpanded}
                        resource={{
                          id: node.id,
                          name: node.name,
                          parentId: node.parentId,
                          resourceType: node.resourceType,
                          hasChildren: canExpand,
                          attrs: node.attrs,
                        }}
                      />
                      <span className="flex-1 truncate">
                        {node.name || t('untitled')}
                      </span>
                    </div>
                  </SidebarMenuButton>
                </TooltipTrigger>
                <TooltipContent
                  side="right"
                  sideOffset={8}
                  className="max-w-xs break-all"
                >
                  {node.name || t('untitled')}
                </TooltipContent>
              </Tooltip>
              {showChat && (
                <Action
                  nodeId={nodeId}
                  shareId={shareId}
                  isChatActive={isChatActive}
                  onAddToContext={onAddToContext}
                />
              )}
            </div>
          </ContextMenuMain>
        </CollapsibleTrigger>
        {renderChildren && (
          <CollapsibleContent>
            <SidebarMenuSub className="mr-0 gap-0 py-0 pr-0">
              {canRenderChildren &&
                isExpanded &&
                node.children.map(childId => (
                  <ResourceNode
                    nodeId={childId}
                    key={childId}
                    shareId={shareId}
                    showChat={showChat}
                    isChatActive={isChatActive}
                    isResourceActive={isResourceActive}
                    onAddToContext={onAddToContext}
                    canBrowseResources={canBrowseResources}
                  />
                ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        )}
      </Collapsible>
    </SidebarMenuItem>
  );
}
