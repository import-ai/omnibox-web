import { moveResource, updateManualSort } from '@/service/resource';

import {
  pendingChildRead,
  refreshSortedChildren,
} from '../refreshSortedChildren';
import type {
  PendingManualDrop,
  SidebarActions,
  SidebarGet,
  SidebarSet,
  TreeNode,
} from '../types';
import { collapseEmptyNode, isDescendant, traverseDescendants } from '../utils';

function getRootId(node: TreeNode, rootIds: ReturnType<SidebarGet>['rootIds']) {
  return rootIds[node.spaceType];
}

export function buildManualOrder(
  children: string[],
  dragId: string,
  targetId: string,
  position: 'before' | 'after'
) {
  const ordered = children.filter(id => id !== dragId);
  const targetIndex = ordered.indexOf(targetId);
  if (targetIndex < 0) return children;
  ordered.splice(targetIndex + (position === 'after' ? 1 : 0), 0, dragId);
  return ordered;
}

// A manual drop writes both complete sibling lists. Compute the next order
// only after the previous drop commits, even if it was waiting for a folder.
function serializeDrops(
  get: SidebarGet,
  apply: (
    drop: PendingManualDrop,
    isLive: () => boolean,
    onSortSyncFailure?: () => void
  ) => Promise<string | undefined>
): SidebarActions['applyManualDrop'] {
  const pending = new Map<string, Promise<void>>();
  return (drop, onSortSyncFailure, onSettled) => {
    const { namespaceId, rootIds, resourceSorts } = get();
    // A reset or sort switch replaces these immutable objects. Never write
    // a freshly sorted list as the manual order of an earlier tree.
    const isLive = () => {
      const current = get();
      return (
        current.namespaceId === namespaceId &&
        current.rootIds === rootIds &&
        current.resourceSorts === resourceSorts
      );
    };
    const run = async () => {
      const source = isLive()
        ? await apply(drop, isLive, onSortSyncFailure)
        : undefined;
      onSettled?.(isLive() ? source : undefined);
    };
    const previous = pending.get(namespaceId);
    // Queue the same promise returned to the caller so it can observe the
    // committed parent before the next drop moves the same document again.
    const task = (previous ? previous.then(run, run) : run()).finally(() => {
      if (pending.get(namespaceId) === task) pending.delete(namespaceId);
    });
    pending.set(namespaceId, task);
    return task;
  };
}

export function buildManualSortActions(set: SidebarSet, get: SidebarGet) {
  return {
    setPendingManualDrop: (drop: PendingManualDrop | null) => {
      set(state => {
        state.dialogs.pendingManualDrop = drop;
      });
    },

    applyManualDrop: serializeDrops(get, async (drop, isLive, onError) => {
      if (drop.dragId === drop.targetId) {
        return;
      }

      let state = get();
      // A newer read may supersede a snapshot, never the user's drop. Wait
      // for its result without expanding the folder or changing selection.
      while (drop.position === 'inside' && !state.ui[drop.targetId]?.loaded) {
        const target = state.nodes[drop.targetId];
        if (!target || !state.nodes[drop.dragId]?.parentId) return;
        const children = await (pendingChildRead(target.children) ??
          refreshSortedChildren(get, target.id, {
            sort: { sort_by: 'manual', sort_order: 'asc' },
            mute: false,
          }));
        state = get();
        if (!isLive()) return;
        if (children) break;
      }

      const currentDragNode = state.nodes[drop.dragId];
      const currentTargetNode = state.nodes[drop.targetId];
      if (!currentDragNode || !currentTargetNode || !currentDragNode.parentId) {
        return;
      }
      if (isDescendant(state.nodes, drop.dragId, drop.targetId)) return;

      const sourceParent = state.nodes[currentDragNode.parentId];
      const targetParentId =
        drop.position === 'inside'
          ? currentTargetNode.id
          : currentTargetNode.parentId;
      const targetParent = targetParentId
        ? state.nodes[targetParentId]
        : undefined;
      if (!sourceParent || !targetParent) return;

      const permission = targetParent.currentPermission || 'full_access';
      if (permission !== 'can_edit' && permission !== 'full_access') return;

      const sourceChildren = sourceParent.children.filter(
        id => id !== currentDragNode.id
      );
      const targetChildren =
        sourceParent.id === targetParent.id
          ? sourceChildren
          : targetParent.children.filter(id => id !== currentDragNode.id);
      const nextTargetChildren =
        drop.position === 'inside'
          ? [...targetChildren, currentDragNode.id]
          : buildManualOrder(
              targetChildren,
              currentDragNode.id,
              currentTargetNode.id,
              drop.position
            );

      const rootId = getRootId(currentDragNode, state.rootIds);
      const targetRootId = getRootId(currentTargetNode, state.rootIds);
      if (!rootId || !targetRootId) return;
      const sourceSpaceType = currentDragNode.spaceType;
      const targetSpaceType = currentTargetNode.spaceType;

      const orders =
        sourceParent.id === targetParent.id
          ? [{ parent_id: sourceParent.id, resource_ids: nextTargetChildren }]
          : [
              { parent_id: sourceParent.id, resource_ids: sourceChildren },
              {
                parent_id: targetParent.id,
                resource_ids: nextTargetChildren,
              },
            ];

      const commitMove = () => {
        set(current => {
          const currentDrag = current.nodes[currentDragNode.id];
          const currentSource = current.nodes[sourceParent.id];
          const currentTarget = current.nodes[targetParent.id];
          if (!currentDrag || !currentSource || !currentTarget) return;

          if (currentSource.id !== currentTarget.id) {
            currentSource.children = sourceChildren;
            collapseEmptyNode(current, currentSource.id);
            currentDrag.parentId = currentTarget.id;
            traverseDescendants(current.nodes, currentDrag.id, node => {
              node.spaceType = currentTarget.spaceType;
            });
          }
          currentTarget.children = nextTargetChildren;
          currentTarget.hasChildren = nextTargetChildren.length > 0;
        });
      };

      if (rootId === targetRootId) {
        await updateManualSort(state.namespaceId, {
          root_resource_id: rootId,
          ...(sourceParent.id !== targetParent.id
            ? {
                resource_id: currentDragNode.id,
                target_parent_id: targetParent.id,
              }
            : {}),
          orders,
        });
        if (!isLive()) return;
        commitMove();
      } else {
        await moveResource(
          state.namespaceId,
          currentDragNode.id,
          targetParent.id
        );
        if (!isLive()) return;
        commitMove();
        const sortRequests: Promise<void>[] = [];
        const sourceIsManual =
          state.resourceSorts[sourceSpaceType]?.sort_by === 'manual';
        const targetIsManual =
          state.resourceSorts[targetSpaceType]?.sort_by === 'manual';
        if (sourceIsManual && state.nodes[rootId]?.manualSortInitializedAt) {
          sortRequests.push(
            updateManualSort(
              state.namespaceId,
              {
                root_resource_id: rootId,
                orders: [orders[0]],
              },
              { mute: true }
            )
          );
        }
        if (
          targetIsManual &&
          state.nodes[targetRootId]?.manualSortInitializedAt
        ) {
          sortRequests.push(
            updateManualSort(
              state.namespaceId,
              {
                root_resource_id: targetRootId,
                orders: [orders[orders.length - 1]],
              },
              { mute: true }
            )
          );
        }
        const sortResults = await Promise.allSettled(sortRequests);
        if (!isLive()) return;
        if (sortResults.some(result => result.status === 'rejected')) {
          await Promise.all([
            refreshSortedChildren(get, sourceParent.id),
            refreshSortedChildren(get, targetParent.id),
          ]);
          if (isLive()) onError?.();
        }
      }
      if (get().nodes[drop.dragId]?.parentId === targetParent.id) {
        return sourceParent.id;
      }
    }),
  };
}
