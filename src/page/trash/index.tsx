import { ChevronRight, Trash } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDrop } from 'react-dnd';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import { TrashEmptyIcon } from '@/assets/icons/TrashEmptyIcon';
import { SearchField } from '@/components/search/SearchField';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/Popover';
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/Sidebar';
import { Spinner } from '@/components/ui/Spinner';
import useApp from '@/hooks/useApp';
import { deleteResource } from '@/lib/deleteResource';
import { onOverlayClose, trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import type { TreeNode } from '@/page/sidebar/store';

import { ConfirmPermanentDeleteDialog } from './ConfirmPermanentDeleteDialog';
import {
  getTrashPopoverPlacement,
  type TrashPopoverPlacement,
} from './getTrashPopoverPlacement';
import { TrashEmpty } from './TrashEmpty';
import { TrashFooter } from './TrashFooter';
import { TrashItemRow } from './TrashItemRow';
import { useTrash } from './useTrash';

export function TrashPanel() {
  const { t } = useTranslation();
  const app = useApp();
  const { namespace_id } = useParams();
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<TrashPopoverPlacement>({
    align: 'start',
    side: 'right',
  });
  const [systemOpen, setSystemOpen] = useState(true);
  const trashItemRef = useRef<HTMLLIElement | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteItemId, setDeleteItemId] = useState<string | null>(null);
  const [isClearAll, setIsClearAll] = useState(false);

  // Drag and drop to the trash can location
  const [{ isOver }, drop] = useDrop<TreeNode, void, { isOver: boolean }>(
    () => ({
      accept: 'card',
      drop: item => {
        if (!item?.id || !namespace_id) return;

        deleteResource({
          id: item.id,
          parentId: item.parentId,
          namespaceId: namespace_id,
          app,
          resourceType: item.resourceType,
        }).catch(() => {
          // Error handling is done by http interceptor
        });
      },
      collect: monitor => ({
        isOver: monitor.isOver({ shallow: true }),
      }),
    }),
    [app, namespace_id]
  );

  const setTrashDropRef = useCallback(
    (node: HTMLLIElement | null) => {
      trashItemRef.current = node;
      if (node) {
        drop(node);
      }
    },
    [drop]
  );

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (nextOpen && trashItemRef.current) {
      const rect = trashItemRef.current.getBoundingClientRect();
      setPlacement(
        getTrashPopoverPlacement({
          triggerLeft: rect.left,
          triggerRight: rect.right,
          viewportWidth: window.innerWidth,
        })
      );
    }
    setOpen(nextOpen);
  }, []);

  const {
    items,
    loading,
    total,
    searchValue,
    hasMore,
    setSearchValue,
    loadMore,
    restoreItem,
    permanentlyDelete,
    emptyTrash,
    fetchTrash,
    refresh,
    trashRetentionDays,
  } = useTrash();

  // Fetch trash on mount to determine icon state
  useEffect(() => {
    fetchTrash('', 0, false);
  }, [fetchTrash]);

  // Refresh the open list with the current keyword. An empty fetch here would
  // race a search request and put non-matching items back.
  useEffect(() => {
    if (open) {
      refresh();
    }
  }, [open, refresh]);

  // Disable scrolling of the entire page when opening the trash can
  useEffect(() => {
    if (!open) return;

    // Prevent all scrolling events
    const preventScroll = (e: WheelEvent | TouchEvent) => {
      const target = e.target as HTMLElement;
      const popoverContent = document.querySelector(
        '[data-radix-popper-content-wrapper]'
      );

      // If scrolling occurs within the Popover, it is allowed
      if (popoverContent?.contains(target)) {
        return;
      }

      e.preventDefault();
    };

    document.addEventListener('wheel', preventScroll, { passive: false });
    document.addEventListener('touchmove', preventScroll, { passive: false });

    return () => {
      document.removeEventListener('wheel', preventScroll);
      document.removeEventListener('touchmove', preventScroll);
    };
  }, [open]);

  const handleSystemToggle = useCallback(() => {
    trackButtonClick('trash_section_toggle');
    setSystemOpen(current => {
      const nextOpen = !current;
      if (!nextOpen) {
        setOpen(false);
      }
      return nextOpen;
    });
  }, []);

  const handleDelete = useCallback((id: string) => {
    setDeleteItemId(id);
    setIsClearAll(false);
    setDeleteDialogOpen(true);
  }, []);

  const handleClearAll = useCallback(() => {
    setDeleteItemId(null);
    setIsClearAll(true);
    setDeleteDialogOpen(true);
  }, []);

  const handleConfirmDelete = useCallback(() => {
    if (isClearAll) {
      emptyTrash();
    } else if (deleteItemId) {
      permanentlyDelete(deleteItemId);
    }
  }, [isClearAll, deleteItemId, emptyTrash, permanentlyDelete]);

  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      const target = e.target as HTMLDivElement;
      const bottom =
        target.scrollHeight - target.scrollTop === target.clientHeight;
      if (bottom && hasMore && !loading) {
        loadMore();
      }
    },
    [hasMore, loading, loadMore]
  );

  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel
          onClick={handleSystemToggle}
          className="h-8 cursor-pointer select-none gap-1 pl-4 font-normal leading-8 text-muted-foreground"
        >
          {t('trash.system')}
          <ChevronRight
            className={cn(
              'size-3! shrink-0 text-muted-foreground transition-transform',
              systemOpen && 'rotate-90'
            )}
          />
        </SidebarGroupLabel>
        {systemOpen && (
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem ref={setTrashDropRef}>
                <Popover open={open} onOpenChange={handleOpenChange}>
                  <PopoverTrigger asChild>
                    <SidebarMenuButton
                      data-product-button="sidebar_trash_open_button"
                      className={cn('h-(--sidebar-row-height)', {
                        'bg-sidebar-accent text-sidebar-accent-foreground':
                          isOver,
                      })}
                    >
                      {total > 0 ? (
                        <Trash className="size-4 text-muted-foreground" />
                      ) : (
                        <TrashEmptyIcon className="size-4 text-muted-foreground" />
                      )}
                      <span>{t('trash.title')}</span>
                    </SidebarMenuButton>
                  </PopoverTrigger>
                  <PopoverContent
                    data-product-dialog="trash_dialog"
                    onPointerDownOutside={onOverlayClose(
                      'trash_overlay_close',
                      'item'
                    )}
                    className="flex w-[min(20rem,calc(100vw-2rem))] max-h-(--radix-popover-content-available-height) flex-col overflow-hidden p-3"
                    side={placement.side}
                    align={placement.align}
                    sideOffset={8}
                    collisionPadding={16}
                    onOpenAutoFocus={e => e.preventDefault()}
                    onCloseAutoFocus={e => e.preventDefault()}
                    onWheel={e => e.stopPropagation()}
                    onTouchMove={e => e.stopPropagation()}
                  >
                    <div className="flex min-h-0 flex-1 flex-col gap-3">
                      <SearchField
                        value={searchValue}
                        onValueChange={setSearchValue}
                        placeholder={t('trash.search_placeholder')}
                        clearLabel={t('search.clear')}
                      />

                      <div
                        className="-mr-3 min-h-0 max-h-[300px] flex-1 overflow-y-auto overscroll-contain pr-3"
                        onScroll={handleScroll}
                      >
                        {loading && items.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
                            <Spinner className="size-6" />
                            <span className="mt-2 text-sm">
                              {t('trash.loading')}
                            </span>
                          </div>
                        ) : items.length === 0 ? (
                          <TrashEmpty />
                        ) : (
                          <div className="space-y-1">
                            {items.map(item => (
                              <TrashItemRow
                                key={item.id}
                                item={item}
                                onRestore={id =>
                                  restoreItem(id, () => setOpen(false))
                                }
                                onDelete={handleDelete}
                              />
                            ))}
                            {loading && items.length > 0 && (
                              <div className="flex items-center justify-center py-2">
                                <Spinner className="size-4" />
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <TrashFooter
                        onClearAll={handleClearAll}
                        hasItems={items.length > 0}
                        trashRetentionDays={trashRetentionDays}
                      />
                    </div>
                  </PopoverContent>
                </Popover>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        )}
      </SidebarGroup>
      <ConfirmPermanentDeleteDialog
        resourceId={deleteItemId}
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={handleConfirmDelete}
        isClearAll={isClearAll}
      />
    </>
  );
}
