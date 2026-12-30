import type { Resource } from '@/interface';
import { isReservedWorkspaceSegment } from '@/page/resource/resourceNavigation';
import { getSmartFolderParentIdFromChildKey } from '@/page/sidebar/components/smart-folder';

import type { TreeNode } from '../store';
import { useSidebarStore } from '../store';
import type { PendingManualDrop } from '../store/types';
import { buildNodePath, isDescendant } from '../store/utils';

interface AppEventBus {
  fire: (...args: any[]) => void;
}

export function getCurrentResourceId(pathname: string, namespaceId: string) {
  const prefix = `/${namespaceId}/`;
  if (!pathname.startsWith(prefix)) {
    return undefined;
  }

  const [resourceId] = pathname.slice(prefix.length).split('/');
  if (!resourceId || isReservedWorkspaceSegment(resourceId)) {
    return undefined;
  }

  return resourceId;
}

export function getPreviousParentIds(
  nodes: Record<string, TreeNode>,
  ids: string[]
) {
  const parentIds: Record<string, string | null> = {};
  for (const id of ids) {
    if (nodes[id]) {
      parentIds[id] = nodes[id].parentId;
    }
  }
  return parentIds;
}

export function syncMoveResult(options: {
  app: AppEventBus;
  currentResourceId?: string;
  previousParentIds: Record<string, string | null>;
  movedIds: string[];
  targetId: string;
}) {
  const { app, currentResourceId, movedIds, previousParentIds, targetId } =
    options;
  const store = useSidebarStore.getState();
  const affectedParentIds = new Set<string>();

  for (const movedId of movedIds) {
    const previousParentId = previousParentIds[movedId];
    if (previousParentId) {
      affectedParentIds.add(previousParentId);
    }
  }
  affectedParentIds.add(targetId);

  for (const parentId of affectedParentIds) {
    app.fire('batch_move_resource_children_changed', parentId);
  }
  app.fire('refresh_loaded_smart_folders');

  // A chat preview can be the active resource even without a resource route.
  const activeId = store.activeId;
  const selected = movedIds.find(
    id =>
      activeId &&
      (activeId === id || getSmartFolderParentIdFromChildKey(activeId, id))
  );
  const visibleId = selected || currentResourceId;
  if (!visibleId) {
    return;
  }

  const currentNode = store.nodes[visibleId];
  if (!currentNode) {
    return;
  }

  const movedCurrentResource = movedIds.some(
    id => id === visibleId || isDescendant(store.nodes, id, visibleId)
  );
  if (!movedCurrentResource) {
    return;
  }

  const path = buildNodePath(store.nodes, visibleId);
  if (!path) {
    return;
  }

  app.fire(
    'update_resource',
    {
      id: visibleId,
      parent_id: currentNode.parentId ?? '',
      space_type: currentNode.spaceType,
      path,
    } as Resource,
    { sidebarSynced: true }
  );

  if (
    selected &&
    previousParentIds[selected] !== targetId &&
    currentNode.parentId === targetId
  ) {
    app.fire('scroll_to_resource', selected, undefined, 'instant');
  }
}

export function syncSingleMoveResult(options: {
  app: AppEventBus;
  currentResourceId?: string;
  movedId: string;
  previousParentId: string | null;
  targetId: string;
}) {
  const { app, currentResourceId, movedId, previousParentId, targetId } =
    options;
  syncMoveResult({
    app,
    currentResourceId,
    previousParentIds: {
      [movedId]: previousParentId,
    },
    movedIds: [movedId],
    targetId,
  });
}

// A sort must wait for all previously accepted manual drops, including their folder reads.
const pendingDrops = new WeakMap<object, Promise<void>>();

export function waitForManualDrops() {
  return pendingDrops
    .get(useSidebarStore.getState().rootIds)
    ?.catch(() => undefined);
}

export function applyManualDropAndSync(
  drop: PendingManualDrop,
  app: AppEventBus,
  onFailure: () => void
) {
  const { rootIds, activeId } = useSidebarStore.getState();
  const apply = async () => {
    const before = useSidebarStore.getState();
    if (before.rootIds !== rootIds) return;
    const previousParentId = before.nodes[drop.dragId]?.parentId;
    await before.applyManualDrop(drop, onFailure);
    const after = useSidebarStore.getState();
    const targetId = after.nodes[drop.dragId]?.parentId;
    if (
      after.rootIds !== rootIds ||
      !previousParentId ||
      !targetId ||
      previousParentId === targetId ||
      after.activeId !== activeId
    )
      return;
    syncSingleMoveResult({
      app,
      previousParentId,
      movedId: drop.dragId,
      targetId,
    });
  };
  const previous = pendingDrops.get(rootIds);
  const task = (previous ? previous.then(apply, apply) : apply()).finally(
    () => {
      if (pendingDrops.get(rootIds) === task) pendingDrops.delete(rootIds);
    }
  );
  pendingDrops.set(rootIds, task);
  return task;
}
