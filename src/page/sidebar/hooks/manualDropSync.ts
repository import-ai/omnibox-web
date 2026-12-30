import { captureSidebarLocation } from '../sidebarLocation';
import { useSidebarStore } from '../store';
import type { PendingManualDrop } from '../store/types';
import {
  type AppEventBus,
  isActiveResource,
  syncSingleMoveResult,
} from './batchMoveSync';

export async function applyManualDropAndLocate(
  drop: PendingManualDrop,
  app: AppEventBus,
  onSortSyncFailure?: () => void,
  shouldLocate: () => boolean = captureSidebarLocation()
) {
  const before = useSidebarStore.getState();
  const { dragId } = drop;
  let previousParentId = before.nodes[dragId]?.parentId;
  // Either the drag source or its anchor can change parents in the queue.
  await before.applyManualDrop(drop, onSortSyncFailure, source => {
    previousParentId = source ?? null;
  });

  // Only follow a committed move between folders, not a sibling reorder.
  const after = useSidebarStore.getState();
  const parentId = after.nodes[dragId]?.parentId;
  if (
    shouldLocate() &&
    before.namespaceId === after.namespaceId &&
    previousParentId &&
    parentId &&
    previousParentId !== parentId &&
    before.activeId === after.activeId &&
    isActiveResource(after.activeId, dragId)
  ) {
    syncSingleMoveResult({
      app,
      currentResourceId: dragId,
      movedId: dragId,
      previousParentId,
      targetId: parentId,
    });
  }
}
