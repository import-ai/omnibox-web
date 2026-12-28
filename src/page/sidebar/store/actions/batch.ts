import type { Resource, SpaceType } from '@/interface';
import { addToChatContext, removeFromChatContext } from '@/lib/chatBridge';
import {
  batchCreateFolderFromResources,
  batchDeleteResources,
  batchMoveResources,
} from '@/service/resource';

import { loadMoveDestination } from '../loadMoveDestination';
import { refreshSortedChildren } from '../refreshSortedChildren';
import { createNodeSelectionStateSelector } from '../selectionState';
import type {
  BatchOperationResult,
  SidebarGet,
  SidebarSet,
  SidebarStore,
} from '../types';
import {
  collapseEmptyNode,
  createNode,
  ensureUI,
  findNextActiveId,
  getBatchSelectionSummary,
  getBatchUnsupportedTipKey,
  getDescendantIds,
  getIdsInVisibleRange,
  getSelectedAncestorId,
  getTopLevelSelectedIds,
  insertUnspecifiedChild,
  isBatchSelectableNode,
  isDescendant,
  traverseDescendants,
} from '../utils';

export function buildBatchActions(set: SidebarSet, get: SidebarGet) {
  const selectNodeSelectionState = createNodeSelectionStateSelector();
  const finishBatchSelection = (s: SidebarStore) => {
    s.selectionMode = Object.keys(s.selectedIds).length > 0;
    if (!s.selectionMode) {
      s.lastSelectedId = null;
    }
  };

  const refreshAfterInsert = async (parentId: string) => {
    const state = get();
    const parent = state.nodes[parentId];
    if (!parent) return;
    // Manual order is final locally only if we already had the full list.
    if (
      state.resourceSorts[parent.spaceType].sort_by === 'manual' &&
      state.ui[parentId]?.loaded
    ) {
      return;
    }
    await refreshSortedChildren(get, parentId);
  };

  return {
    toggleSelection: (id: string, rangeStartId?: string) => {
      const fullySelected =
        !rangeStartId && selectNodeSelectionState(get(), id) === true;
      set(s => {
        const targetIds = rangeStartId
          ? getIdsInVisibleRange(s, rangeStartId, id)
          : [id];

        for (const targetId of targetIds) {
          if (!isBatchSelectableNode(s.nodes[targetId])) {
            continue;
          }

          const selected = Boolean(s.selectedIds[targetId]) || fullySelected;
          const selectedAncestorId = getSelectedAncestorId(
            s.nodes,
            s.selectedIds,
            targetId
          );

          if (!rangeStartId && selectedAncestorId) {
            delete s.selectedIds[selectedAncestorId];
            const excludedIds = new Set([
              targetId,
              ...getDescendantIds(s.nodes, targetId),
            ]);
            for (const descendantId of getDescendantIds(
              s.nodes,
              selectedAncestorId
            )) {
              if (excludedIds.has(descendantId)) {
                delete s.selectedIds[descendantId];
              } else {
                s.selectedIds[descendantId] = true;
              }
            }
          } else if (rangeStartId || !selected) {
            s.selectedIds[targetId] = true;
            for (const descendantId of getDescendantIds(s.nodes, targetId)) {
              delete s.selectedIds[descendantId];
            }
          } else {
            delete s.selectedIds[targetId];
            for (const descendantId of getDescendantIds(s.nodes, targetId)) {
              delete s.selectedIds[descendantId];
            }
          }

          let parentId = s.nodes[targetId]?.parentId;
          while (parentId) {
            const parent = s.nodes[parentId];
            if (!parent) break;
            if (parent.parentId) {
              delete s.selectedIds[parentId];
            }
            parentId = parent.parentId;
          }
        }

        s.lastSelectedId = id;
        if (Object.keys(s.selectedIds).length === 0) {
          s.lastSelectedId = null;
        }
      });
    },

    selectAll: (spaceType?: SpaceType) => {
      set(s => {
        const spaces = spaceType
          ? [spaceType]
          : (Object.keys(s.rootIds) as SpaceType[]);
        for (const type of spaces) {
          const root = s.nodes[s.rootIds[type]];
          if (!root) continue;
          for (const childId of root.children) {
            if (!isBatchSelectableNode(s.nodes[childId])) {
              continue;
            }
            s.selectedIds[childId] = true;
          }
        }

        s.selectionMode = true;
      });
    },

    clearSelection: () => {
      set(s => {
        s.selectedIds = {};
        s.lastSelectedId = null;
      });
    },

    deselectAll: () => {
      set(s => {
        s.selectedIds = {};
        s.selectionMode = false;
        s.lastSelectedId = null;
      });
    },

    setSelectionMode: (enabled: boolean) => {
      set(s => {
        s.selectionMode = enabled;
        if (!enabled) {
          s.selectedIds = {};
          s.lastSelectedId = null;
        }
      });
    },

    setBatchDragging: (dragging: boolean) => {
      set(s => {
        if (s.batchDragging === dragging) return;
        s.batchDragging = dragging;
      });
    },

    batchRemove: async (ids: string[], currentResourceId?: string) => {
      const requestedIds = getTopLevelSelectedIds(get().nodes, ids);
      const selection = getBatchSelectionSummary(get().nodes, requestedIds);
      const unsupportedTipKey = getBatchUnsupportedTipKey(selection, 'delete');
      if (unsupportedTipKey) {
        return {
          success: [],
          failed: requestedIds.map(id => ({
            id,
            error: new Error('This selection does not support deletion'),
          })),
          unsupportedTipKey,
        };
      }
      const result: BatchOperationResult = { success: [], failed: [] };

      const response = await batchDeleteResources(
        get().namespaceId,
        requestedIds
      );
      result.success = response.success_ids.filter(id =>
        requestedIds.includes(id)
      );
      result.failed = response.failed_ids
        .filter(id => requestedIds.includes(id))
        .map(id => ({ id, error: new Error('Delete failed') }));

      const chatContextRemovedIds = result.success.flatMap(id => [
        id,
        ...getDescendantIds(get().nodes, id),
      ]);
      const removedIds = new Set(chatContextRemovedIds);
      const deletedActiveId = result.success.find(id => {
        if (!currentResourceId) {
          return false;
        }
        return (
          id === currentResourceId ||
          getDescendantIds(get().nodes, id).includes(currentResourceId)
        );
      });
      const nextActiveId = deletedActiveId
        ? findNextActiveId(get().nodes, deletedActiveId, removedIds)
        : null;
      set(s => {
        for (const id of result.success) {
          const node = s.nodes[id];
          const parentId = node?.parentId ?? null;
          const descendantIds = getDescendantIds(s.nodes, id);

          if (parentId) {
            const parent = s.nodes[parentId];
            if (parent) {
              parent.children = parent.children.filter(cid => cid !== id);
              collapseEmptyNode(s, parentId);
            }
          }

          for (const removedId of [...descendantIds, id]) {
            delete s.nodes[removedId];
            delete s.ui[removedId];
            delete s.selectedIds[removedId];
            if (s.activeId === removedId) {
              s.activeId = null;
            }
          }
        }
        if (deletedActiveId) {
          s.activeId = nextActiveId;
          result.nextId = nextActiveId;
          result.navigateToChat = !nextActiveId;
        }
        finishBatchSelection(s);
      });
      removeFromChatContext(chatContextRemovedIds);

      return result;
    },

    batchMove: async (ids: string[], targetId: string) => {
      const requestedIds = getTopLevelSelectedIds(get().nodes, ids);
      const selection = getBatchSelectionSummary(get().nodes, requestedIds);
      const unsupportedTipKey = getBatchUnsupportedTipKey(selection, 'move');
      if (unsupportedTipKey) {
        return {
          success: [],
          failed: requestedIds.map(id => ({
            id,
            error: new Error('This selection does not support moving'),
          })),
          nameConflictIds: [],
          unsupportedTipKey,
        };
      }
      const result: BatchOperationResult = {
        success: [],
        failed: [],
        nameConflictIds: [],
      };
      let requestError: unknown;
      const originalPositions = new Map<string, number>();
      const snapshots = new Map<
        string,
        {
          parentId: string | null;
          spaceType: SpaceType;
          descendantSpaceTypes: Record<string, SpaceType>;
        }
      >();

      if (requestedIds.length && !get().nodes[targetId]) {
        await loadMoveDestination(get, targetId);
      }

      const validIds: string[] = [];
      for (const id of requestedIds) {
        if (!get().nodes[id]) {
          result.failed.push({ id, error: new Error('Source not found') });
        } else if (id === targetId || isDescendant(get().nodes, id, targetId)) {
          result.failed.push({
            id,
            error: new Error('Cannot move to self or descendant'),
          });
        } else {
          validIds.push(id);
        }
      }

      const applyMove = (s: SidebarStore) => {
        const newParent = s.nodes[targetId];
        const newParentUI = ensureUI(s, targetId);
        const manualSort =
          s.resourceSorts[newParent.spaceType].sort_by === 'manual';

        for (const id of validIds) {
          const node = s.nodes[id];
          if (!node) continue;
          const oldParentId = node.parentId;
          if (!snapshots.has(id)) {
            if (oldParentId && !originalPositions.has(id)) {
              s.nodes[oldParentId]?.children.forEach((childId, index) =>
                originalPositions.set(childId, index)
              );
            }
            const descendantSpaceTypes: Record<string, SpaceType> = {};
            traverseDescendants(s.nodes, id, descendant => {
              descendantSpaceTypes[descendant.id] = descendant.spaceType;
            });
            snapshots.set(id, {
              parentId: oldParentId,
              spaceType: node.spaceType,
              descendantSpaceTypes,
            });
          }
          if (oldParentId) {
            const oldParent = s.nodes[oldParentId];
            if (oldParent) {
              oldParent.children = oldParent.children.filter(cid => cid !== id);
            }
          }

          if (!newParent.children.includes(id)) {
            newParent.children = insertUnspecifiedChild(
              newParent.children,
              id,
              manualSort
            );
          }
          newParent.hasChildren = true;
          newParentUI.expanded = true;
          node.parentId = targetId;
          node.spaceType = newParent.spaceType;

          traverseDescendants(s.nodes, id, descendant => {
            descendant.spaceType = newParent.spaceType;
            const ui = s.ui[descendant.id];
            if (ui) ui.expanded = false;
          });
        }
      };

      if (validIds.length > 0) {
        set(applyMove);
        try {
          const response = await batchMoveResources(
            get().namespaceId,
            validIds,
            targetId
          );
          result.success = response.success_ids.filter(id =>
            validIds.includes(id)
          );
          result.nameConflictIds = (response.name_conflict_ids ?? []).filter(
            id => validIds.includes(id)
          );
          result.failed.push(
            ...response.failed_ids
              .filter(id => validIds.includes(id))
              .map(id => ({ id, error: new Error('Move failed') }))
          );
        } catch (error) {
          requestError = error;
          result.failed.push(
            ...validIds.map(id => ({
              id,
              error: error as Error,
            }))
          );
        }
      }

      set(s => {
        const successSet = new Set(result.success);
        const sourceParentIds = new Set<string>();
        for (const item of result.failed) {
          const snapshot = snapshots.get(item.id);
          const node = s.nodes[item.id];
          if (!snapshot || !node) {
            continue;
          }

          const currentParentId = node.parentId;
          if (currentParentId) {
            const currentParent = s.nodes[currentParentId];
            if (currentParent) {
              currentParent.children = currentParent.children.filter(
                cid => cid !== item.id
              );
              collapseEmptyNode(s, currentParentId);
            }
          }

          if (snapshot.parentId) {
            sourceParentIds.add(snapshot.parentId);
            const oldParent = s.nodes[snapshot.parentId];
            if (oldParent && !oldParent.children.includes(item.id)) {
              // Use the next remaining sibling, regardless of the order of failures.
              const index = originalPositions.get(item.id) ?? Infinity;
              const next = oldParent.children.findIndex(
                id => (originalPositions.get(id) ?? Infinity) > index
              );
              oldParent.children.splice(
                next < 0 ? oldParent.children.length : next,
                0,
                item.id
              );
              oldParent.hasChildren = true;
            }
          }
          node.parentId = snapshot.parentId;
          node.spaceType = snapshot.spaceType;

          traverseDescendants(s.nodes, item.id, descendant => {
            descendant.spaceType =
              snapshot.descendantSpaceTypes[descendant.id] ??
              snapshot.spaceType;
          });
        }

        for (const id of result.success) {
          const snapshot = snapshots.get(id);
          if (snapshot?.parentId) {
            sourceParentIds.add(snapshot.parentId);
          }
          if (successSet.has(id)) {
            const movedIds = [id, ...getDescendantIds(s.nodes, id)];
            for (const movedId of movedIds) {
              delete s.selectedIds[movedId];
            }
          }
        }
        for (const parentId of sourceParentIds) {
          collapseEmptyNode(s, parentId);
        }
        finishBatchSelection(s);
      });

      if (requestError) {
        throw requestError;
      }

      if (result.success.length > 0) {
        await refreshAfterInsert(targetId);
      }

      return result;
    },

    batchCreate: async (folderName: string, parentId: string) => {
      const selectedIds = Object.keys(get().selectedIds);
      const target = get().nodes[parentId];
      const requestedIds = getTopLevelSelectedIds(get().nodes, selectedIds);
      const selection = getBatchSelectionSummary(get().nodes, requestedIds);
      const unsupportedTipKey = getBatchUnsupportedTipKey(selection, 'create');
      if (unsupportedTipKey) {
        return {
          success: [],
          failed: requestedIds.map(id => ({
            id,
            error: new Error('This selection cannot be gathered into a folder'),
          })),
          unsupportedTipKey,
        };
      }
      const folder = await batchCreateFolderFromResources(get().namespaceId, {
        parentId,
        name: folderName,
        resourceIds: requestedIds,
      });
      const successIds = folder.success_ids.filter(id =>
        requestedIds.includes(id)
      );
      const failedIds = folder.failed_ids.filter(id =>
        requestedIds.includes(id)
      );

      set(s => {
        if (folder.id && folder.resource_type) {
          const parent = s.nodes[parentId];
          const spaceType =
            parent?.spaceType || folder.space_type || target?.spaceType;
          if (!spaceType) {
            return;
          }
          const node = createNode(folder as Resource, parentId, spaceType);
          s.nodes[node.id] = node;
          node.children = successIds.filter(id => Boolean(s.nodes[id]));
          node.hasChildren = node.children.length > 0;

          if (parent && !parent.children.includes(node.id)) {
            const manualSort =
              s.resourceSorts[parent.spaceType].sort_by === 'manual';
            parent.children = insertUnspecifiedChild(
              parent.children,
              node.id,
              manualSort
            );
            parent.hasChildren = true;
            const parentUI = ensureUI(s, parentId);
            parentUI.expanded = true;
          }
          const folderUI = ensureUI(s, node.id);
          folderUI.expanded = true;
          folderUI.loaded = true;

          for (const id of node.children) {
            const child = s.nodes[id];
            if (!child) continue;
            const movedIds = [id, ...getDescendantIds(s.nodes, id)];
            const oldParentId = child.parentId;
            const oldParent = oldParentId ? s.nodes[oldParentId] : null;
            if (oldParent) {
              oldParent.children = oldParent.children.filter(cid => cid !== id);
              collapseEmptyNode(s, oldParentId);
            }
            child.parentId = node.id;
            traverseDescendants(s.nodes, id, descendant => {
              descendant.spaceType = spaceType;
            });
            for (const movedId of movedIds) {
              delete s.selectedIds[movedId];
            }
          }
        }
        finishBatchSelection(s);
      });

      if (folder.id && folder.resource_type) {
        await refreshAfterInsert(parentId);
      }

      return {
        success: successIds,
        failed: failedIds.map(id => ({
          id,
          error: new Error('Create folder failed'),
        })),
        resourceId: folder.id,
      };
    },

    addToChat: (ids: string[]) => {
      const nodes = get().nodes;
      const requestedIds = getTopLevelSelectedIds(nodes, ids);
      for (const id of requestedIds) {
        const node = nodes[id];
        if (!node) continue;
        addToChatContext(
          node,
          node.resourceType === 'folder' ||
            node.resourceType === 'smart_folder' ||
            node.hasChildren
            ? 'folder'
            : 'resource'
        );
      }
      return requestedIds;
    },
  };
}
