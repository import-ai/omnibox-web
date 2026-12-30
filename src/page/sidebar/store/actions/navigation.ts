import type { Resource, SpaceType } from '@/interface';
import { fetchResource, fetchResourcesByIds } from '@/service/resource';

import {
  isReadingChildren,
  refreshSortedChildren,
} from '../refreshSortedChildren';
import type { SidebarGet, SidebarSet } from '../types';
import {
  collectParentIds,
  createNode,
  detectSpaceType,
  ensureUI,
} from '../utils';

export function buildNavigationActions(set: SidebarSet, get: SidebarGet) {
  const expandPromises = new Map<string, Promise<void>>();

  return {
    activate: (id: string | null) => {
      set(s => {
        s.activeId = id;
      });
    },

    expand: async (id: string, signal?: AbortSignal) => {
      if (signal?.aborted) return;
      const { namespaceId, nodes, ui } = get();
      const key = namespaceId + ':' + id;
      const node = nodes[id];
      if (!node) return;
      const existingPromise = expandPromises.get(key);
      if (existingPromise || ui[id]?.loading) {
        set(s => {
          ensureUI(s, id).expanded = true;
        });
        return existingPromise;
      }

      // Release the pending expansion immediately so a new route can open the same folder.
      const cancel = () => {
        expandPromises.delete(key);
        if (get().namespaceId !== namespaceId) return;
        set(s => {
          const ui = s.ui[id];
          if (ui) {
            ui.loading = false;
            // A new selection can already be visible in the partial path.
            // Keep those rows visible, but allow an empty folder to retry.
            if (!signal?.aborted || !s.nodes[id]?.children.length) {
              ui.expanded = false;
            }
          }
        });
      };
      signal?.addEventListener('abort', cancel);
      const promise = (async () => {
        set(s => {
          const ui = ensureUI(s, id);
          ui.loading = true;
          ui.expanded = true;
        });

        try {
          await refreshSortedChildren(get, id, { mute: false, signal });
        } catch (error) {
          if (signal?.aborted) return;
          console.error('[sidebar] expand failed:', error);
          cancel();
        } finally {
          signal?.removeEventListener('abort', cancel);
          if (!signal?.aborted) {
            expandPromises.delete(key);
            if (get().namespaceId === namespaceId) {
              set(s => {
                if (s.ui[id]) s.ui[id].loading = false;
              });
            }
          }
        }
      })();

      expandPromises.set(key, promise);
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
      const { nodes, namespaceId } = get();
      const signal = options?.signal;
      const stale = () => signal?.aborted || get().namespaceId !== namespaceId;
      if (stale()) return;
      // Resolving an unknown path can add nodes, but revealing a loaded path
      // must not re-read or reorder the children we just moved or sorted.
      if (!nodes[targetId]) {
        try {
          const resource = await fetchResource(namespaceId, targetId, signal);
          if (stale()) return;
          const path = resource?.path?.map(item => item.id);
          if (!path?.length) return;
          const spaceType =
            (resource.space_type as SpaceType | undefined) ||
            detectSpaceType(get().nodes, get().rootIds, path[0]);
          if (!spaceType) return;

          // The API may return ancestors alone or include the resource itself.
          if (path[path.length - 1] !== targetId) path.push(targetId);
          const missingIds = path.filter(id => !get().nodes[id]);
          const resources: Resource[] = missingIds.length
            ? await fetchResourcesByIds(namespaceId, missingIds, { signal })
            : [];
          if (stale()) return;

          // Publish the path atomically. A move during the lookup may already
          // have attached a node to a different parent; keep that newer edge.
          const byId = new Map(resources.map(item => [item.id, item]));
          set(s => {
            path.forEach((id, index) => {
              const res = byId.get(id);
              if (res && !s.nodes[id]) {
                const parentId =
                  res.parent_id || path[index - 1] || s.rootIds[spaceType];
                s.nodes[id] = createNode(
                  res,
                  parentId === id ? null : parentId,
                  spaceType
                );
              }
              const parentId = s.nodes[id]?.parentId;
              const parent = parentId && s.nodes[parentId];
              if (parent && !parent.children.includes(id)) {
                parent.children.push(id);
                parent.hasChildren = true;
              }
            });
          });
        } catch (err) {
          if (!stale()) console.error('[sidebar] expandPathTo failed:', err);
          return;
        }
      }

      if (stale() || !get().nodes[targetId]) return;
      const parents = collectParentIds(get().nodes, targetId);
      set(s => {
        for (const id of parents) {
          if (s.ui[id]?.loaded) s.ui[id].expanded = true;
        }
      });
      await Promise.all(
        parents.map(id => {
          const { ui, nodes } = get();
          if (!nodes[id]) return;
          if (
            !ui[id]?.loaded ||
            (ui[id].loading && isReadingChildren(nodes[id].children))
          )
            return get().expand(id, signal);
        })
      );
      if (
        !stale() &&
        options?.expandTarget &&
        get().nodes[targetId]?.hasChildren &&
        !get().ui[targetId]?.expanded
      ) {
        await get().expand(targetId, signal);
      }
    },
  };
}
