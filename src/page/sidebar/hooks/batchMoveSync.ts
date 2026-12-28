import type { Resource } from '@/interface';
import {
  getCopilotWorkspace,
  useCopilotStore,
} from '@/page/copilot/copilotStore';
import { isReservedWorkspaceSegment } from '@/page/resource/resourceNavigation';
import { getSmartFolderParentIdFromChildKey } from '@/page/sidebar/components/smart-folder';

import type { TreeNode } from '../store';
import { useSidebarStore } from '../store';
import { buildNodePath, isDescendant } from '../store/utils';

export interface AppEventBus {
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

export function getMoveResourceId(pathname: string, namespaceId: string) {
  const { previewResourceId } = getCopilotWorkspace(
    useCopilotStore.getState(),
    namespaceId
  );
  return previewResourceId || getCurrentResourceId(pathname, namespaceId);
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

export function isActiveResource(activeId: string | null, resourceId: string) {
  return (
    !!activeId &&
    (activeId === resourceId ||
      !!getSmartFolderParentIdFromChildKey(activeId, resourceId))
  );
}

export function syncMoveResult(options: {
  app: AppEventBus;
  currentResourceId?: string;
  previousParentIds: Record<string, string | null>;
  movedIds: string[];
  targetId: string;
  skipLocate?: boolean;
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

  if (!currentResourceId) {
    return;
  }

  const currentNode = store.nodes[currentResourceId];
  if (!currentNode) {
    return;
  }

  const movedCurrentResource = movedIds.some(
    id =>
      id === currentResourceId ||
      isDescendant(store.nodes, id, currentResourceId)
  );
  if (!movedCurrentResource) {
    return;
  }

  const path = buildNodePath(store.nodes, currentResourceId);
  if (!path) {
    return;
  }

  // The move has already updated the tree. Only notify other consumers of the new path.
  app.fire(
    'update_resource',
    {
      id: currentResourceId,
      parent_id: currentNode.parentId ?? '',
      space_type: currentNode.spaceType,
      path,
    } as Resource,
    { sidebarSynced: true }
  );

  // The user may have opened another resource while the move was pending.
  const { activeId } = useSidebarStore.getState();
  if (
    !options.skipLocate &&
    movedIds.includes(currentResourceId) &&
    previousParentIds[currentResourceId] !== targetId &&
    currentNode.parentId === targetId &&
    isActiveResource(activeId, currentResourceId)
  ) {
    // A smart-folder refresh can remove the old virtual row while the
    // source path is opening. Follow the source from the start of the move.
    if (activeId !== currentResourceId) store.activate(currentResourceId);
    app.fire('scroll_to_resource', currentResourceId);
  }
}

export function syncSingleMoveResult(options: {
  app: AppEventBus;
  currentResourceId?: string;
  movedId: string;
  previousParentId: string | null;
  targetId: string;
  skipLocate?: boolean;
}) {
  const { movedId, previousParentId, ...rest } = options;
  syncMoveResult({
    ...rest,
    previousParentIds: { [movedId]: previousParentId },
    movedIds: [movedId],
  });
}
