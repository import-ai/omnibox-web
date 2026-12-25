import { useSidebarStore } from '../store';
import type { PendingManualDrop } from '../store/types';
import { locateSidebarResource } from '../utils';

export async function applyManualDropAndLocate(
  drop: PendingManualDrop,
  onSortSyncFailure?: () => void
) {
  const before = useSidebarStore.getState();
  const { dragId, targetId, position } = drop;
  const previousParentId = before.nodes[dragId]?.parentId;
  const parentId =
    position === 'inside' ? targetId : before.nodes[targetId]?.parentId;

  await before.applyManualDrop(drop, onSortSyncFailure);

  // Only follow a committed move between folders, not a sibling reorder.
  const after = useSidebarStore.getState();
  if (
    previousParentId &&
    parentId &&
    previousParentId !== parentId &&
    after.nodes[dragId]?.parentId === parentId &&
    after.namespaceId === before.namespaceId &&
    before.activeId === dragId &&
    after.activeId === dragId
  ) {
    await locateSidebarResource(dragId);
  }
}
