import {
  Crosshair,
  FolderPlus,
  ListCheck,
  MessageSquarePlus,
  Move,
  RotateCw,
  Search,
  Trash,
  X,
} from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

import { Checkbox } from '@/components/Checkbox';
import { Separator } from '@/components/ui/Separator';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { useSelectedCount, useSidebarStore } from '@/page/sidebar/store';
import {
  type BatchMutatingAction,
  getBatchSelectionSummary,
  getBatchUnsupportedTipKey,
} from '@/page/sidebar/store/utils';

import { ToolbarButton } from './Tooltip';

interface IProps {
  selectionMode: boolean;
  toggleSelectionMode: () => void;
  onDeselectAll: () => void;
  onBatchDelete: () => void;
  onBatchMove: () => void;
  onBatchCreate: () => void;
  onAddToChat: () => void;
  onLocateResource: () => void;
  locateResourceDisabled: boolean;
  onRefreshResources: () => void;
  refreshingResources: boolean;
  onSearchResources: () => void;
}

export function Toolbar({
  selectionMode,
  toggleSelectionMode,
  onDeselectAll,
  onBatchDelete,
  onBatchMove,
  onBatchCreate,
  onAddToChat,
  onLocateResource,
  locateResourceDisabled,
  onRefreshResources,
  refreshingResources,
  onSearchResources,
}: IProps) {
  const { t } = useTranslation();
  const selectedCount = useSelectedCount();
  const selectedIds = useSidebarStore(state => state.selectedIds);
  const nodes = useSidebarStore(state => state.nodes);
  const rootIds = useSidebarStore(state => state.rootIds);
  const allTopLevelIds = Object.values(rootIds).flatMap(
    rootId => nodes[rootId]?.children ?? []
  );
  const selectedTopLevelCount = allTopLevelIds.filter(
    id => selectedIds[id]
  ).length;
  const checked =
    allTopLevelIds.length > 0 && selectedTopLevelCount === allTopLevelIds.length
      ? true
      : selectedCount > 0
        ? 'indeterminate'
        : false;
  const disabledLabel =
    selectedCount <= 0 ? t('batch.select_required') : undefined;
  const batchSelection = getBatchSelectionSummary(nodes, selectedIds);
  const unsupportedLabel = (action: BatchMutatingAction) => {
    const tipKey = getBatchUnsupportedTipKey(batchSelection, action);
    return tipKey ? t(tipKey) : undefined;
  };

  const handleCheckAll = () => {
    trackButtonClick('sidebar_selection_select');
    const store = useSidebarStore.getState();
    if (checked === true) {
      store.clearSelection();
    } else {
      store.selectAll();
    }
  };

  return (
    <div
      className={cn('flex items-center justify-end pl-4 pr-1 min-h-5', {
        'justify-between': selectionMode,
      })}
    >
      {selectionMode && (
        <div className="flex items-center gap-2">
          <Checkbox
            checked={checked}
            onClick={handleCheckAll}
            aria-label={t('batch.multi_select')}
          />
          <span
            className={cn(
              'text-sm',
              selectedCount <= 0 ? 'text-muted-foreground' : 'text-foreground'
            )}
          >
            {t('batch.selected_count', { count: selectedCount })}
          </span>
        </div>
      )}
      <React.Fragment key={selectionMode ? 'batch' : 'default'}>
        {selectionMode ? (
          <div className="flex items-center gap-1">
            <ToolbarButton
              icon={FolderPlus}
              onClick={onBatchCreate}
              label={t('batch.create_tooltip')}
              disabledLabel={disabledLabel || unsupportedLabel('create')}
              businessEntry="batch_folder"
              trackName="sidebar_batch_create"
            />
            <ToolbarButton
              icon={Move}
              onClick={onBatchMove}
              label={t('batch.move_tooltip')}
              disabledLabel={disabledLabel || unsupportedLabel('move')}
              data-product-button="sidebar_batch_move_button"
              trackName="sidebar_move_open"
            />
            <ToolbarButton
              icon={MessageSquarePlus}
              onClick={onAddToChat}
              label={t('batch.add_to_chat_tooltip')}
              disabledLabel={disabledLabel}
              data-product-button="sidebar_batch_context_add_button"
              trackName="sidebar_chat_select"
            />
            <ToolbarButton
              icon={Trash}
              onClick={onBatchDelete}
              destructive
              label={t('batch.delete_tooltip')}
              disabledLabel={disabledLabel || unsupportedLabel('delete')}
              trackName="sidebar_batch_delete"
            />
            <Separator orientation="vertical" className="h-4 bg-border" />
            <ToolbarButton
              icon={X}
              onClick={onDeselectAll}
              label={t('batch.exit_tooltip')}
              trackName="sidebar_selection_cancel"
            />
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <ToolbarButton
              icon={Search}
              onClick={onSearchResources}
              label={t('search.search_resources')}
              trackName="sidebar_search_open"
            />
            <ToolbarButton
              icon={Crosshair}
              onClick={onLocateResource}
              label={t('actions.locate_resource')}
              disabledLabel={
                locateResourceDisabled
                  ? t('actions.locate_resource_unavailable')
                  : undefined
              }
              trackName="sidebar_resource_navigate"
            />
            <ToolbarButton
              icon={RotateCw}
              onClick={onRefreshResources}
              label={t('actions.refresh')}
              loading={refreshingResources}
              trackName="sidebar_tree_refresh"
            />
            <ToolbarButton
              icon={ListCheck}
              onClick={toggleSelectionMode}
              label={t('batch.multi_select')}
              trackName="sidebar_selection_toggle"
            />
          </div>
        )}
      </React.Fragment>
    </div>
  );
}
