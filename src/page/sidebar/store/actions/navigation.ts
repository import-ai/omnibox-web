import type { SpaceType } from '@/interface';
import { fetchResource, fetchResourcesByIds } from '@/service/resource';

import { fetchChildrenForSidebarRefresh } from '../../sidebarBehavior';
import type { SidebarGet, SidebarSet } from '../types';
import {
  collectParentIds,
  createNode,
  detectSpaceType,
  ensureUI,
  getNodeResourceSort,
} from '../utils';

export function buildNavigationActions(set: SidebarSet, get: SidebarGet) {
  const expandPromises = new Map<string, Promise<void>>();

  return {
    activate: (id: string | null) => {
      set(s => {
        s.activeId = id;
      });
    },

    expand: async (id: string, deferOpen = false) => {
      const { rootIds, namespaceId } = get();
      const order = getNodeResourceSort(get(), id);
      const node = get().nodes[id];
      if (!node) return;
      if (get().ui[id]?.loading) {
        set(s => {
          if (!deferOpen) ensureUI(s, id).expanded = true;
        });
        return expandPromises.get(id);
      }

      const load = async () => {
        set(s => {
          const ui = ensureUI(s, id);
          ui.loading = true;
          if (!deferOpen) ui.expanded = true;
        });

        try {
          const children = await fetchChildrenForSidebarRefresh(
            namespaceId,
            node,
            order
          );
          if (
            get().rootIds !== rootIds ||
            getNodeResourceSort(get(), id) !== order
          )
            return;
          // A committed move or reorder owns the new list.
          if (
            get().nodes[id]?.children !== node.children &&
            get().ui[id]?.loaded
          )
            return;
          get().refreshChildren(id, children);
        } catch (err) {
          if (
            get().rootIds !== rootIds ||
            getNodeResourceSort(get(), id) !== order
          )
            return;
          if (
            node.resourceType === 'smart_folder' &&
            (err as { response?: { status?: number } }).response?.status === 404
          ) {
            get().refreshChildren(id, []);
            get().collapse(id);
            return;
          }
          console.error('[sidebar] expand failed:', err);
          get().collapse(id);
        } finally {
          if (expandPromises.get(id) === promise) expandPromises.delete(id);
          if (get().rootIds === rootIds) {
            set(s => {
              if (s.ui[id]) s.ui[id].loading = false;
            });
          }
        }
      };
      const promise = load();
      expandPromises.set(id, promise);
      return promise;
    },

    collapse: (id: string) => {
      set(s => {
        const ui = s.ui[id];
        if (ui) ui.expanded = false;
      });
    },

    toggleSpace: (spaceType: SpaceType, open?: boolean) => {
      set(s => {
        s.spaceExpanded[spaceType] = open ?? !s.spaceExpanded[spaceType];
      });
    },

    expandPathTo: async (
      targetId: string,
      options?: { expandTarget?: boolean; signal?: AbortSignal }
    ) => {
      const { namespaceId, rootIds, nodes } = get();
      const signal = options?.signal;
      const stale = () => signal?.aborted || get().rootIds !== rootIds;
      if (stale()) return;
      if (!nodes[targetId]) {
        try {
          const resource = await fetchResource(namespaceId, targetId, signal);
          if (stale()) return;
          if (!resource?.path?.length) return;

          const spaceType =
            (resource.space_type as SpaceType | undefined) ||
            detectSpaceType(nodes, get().rootIds, resource.path[0].id);
          if (!spaceType) return;

          const ids = resource.path.map(item => item.id);
          if (!ids.includes(targetId)) ids.push(targetId);
          const missingIds = ids.filter(id => !nodes[id]);

          if (missingIds.length > 0) {
            const missingResources = await fetchResourcesByIds(
              namespaceId,
              missingIds,
              { signal }
            );
            if (stale()) return;

            set(s => {
              for (const res of missingResources) {
                if (!(res.id in s.nodes)) {
                  const parentId =
                    res.parent_id ||
                    ids[ids.indexOf(res.id) - 1] ||
                    s.rootIds[spaceType];
                  s.nodes[res.id] = createNode(
                    res,
                    parentId === res.id ? null : parentId,
                    spaceType
                  );
                }
              }
              for (const res of missingResources) {
                const parentId = s.nodes[res.id]?.parentId;
                const parent = parentId && s.nodes[parentId];
                if (parent && !parent.children.includes(res.id)) {
                  parent.children.push(res.id);
                  parent.hasChildren = true;
                  ensureUI(s, parent.id).loaded = false;
                }
              }
            });
          }
        } catch (err) {
          if (!stale()) console.error('[sidebar] expandPathTo failed:', err);
          return;
        }
      }
      if (stale() || !get().nodes[targetId]) return;
      const path = collectParentIds(get().nodes, targetId);
      if (options?.expandTarget && get().nodes[targetId].hasChildren)
        path.push(targetId);

      // Keep cold branches closed until this navigation can reveal the complete path.
      const closed = path.filter(id => !get().ui[id]?.expanded);
      await Promise.all(
        path.map(id => {
          const ui = get().ui[id];
          if (ui?.loading || !ui?.loaded) return get().expand(id, true);
        })
      );
      if (stale()) return;
      set(s => {
        for (const id of closed) {
          if (s.nodes[id] && s.ui[id]?.loaded) s.ui[id].expanded = true;
        }
      });
    },
  };
}
