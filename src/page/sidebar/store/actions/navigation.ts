import type { SpaceType } from '@/interface';
import { withSmartFolderChildSidebarAttrs } from '@/page/sidebar/components/smart-folder';
import {
  fetchChildren,
  fetchResource,
  fetchResourcesByIds,
  fetchSmartFolderChildren,
} from '@/service/resource';

import type { SidebarGet, SidebarSet } from '../types';
import {
  collectParentIds,
  createNode,
  detectSpaceType,
  ensureUI,
  getNodeChildrenParams,
  getNodeResourceSort,
  patchNodeFromResource,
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
            ui.expanded = false;
          }
        });
      };
      signal?.addEventListener('abort', cancel);
      const stale = () =>
        signal?.aborted ||
        get().namespaceId !== namespaceId ||
        !get().nodes[id];
      const promise = (async () => {
        set(s => {
          const ui = ensureUI(s, id);
          ui.loading = true;
          ui.expanded = true;
        });

        try {
          const children =
            node.resourceType === 'smart_folder'
              ? await fetchSmartFolderChildren(namespaceId, id)
              : await fetchChildren(
                  namespaceId,
                  id,
                  getNodeResourceSort(get(), id),
                  { params: getNodeChildrenParams(get(), id), signal }
                );
          if (stale()) return;
          if (node.resourceType === 'smart_folder') {
            // A smart folder contains only the current query results.
            set(s => {
              ensureUI(s, id).loading = false;
            });
            get().refreshChildren(
              id,
              children.map(child => withSmartFolderChildSidebarAttrs(child, id))
            );
            return;
          }

          set(s => {
            const ui = ensureUI(s, id);
            ui.loading = false;
            ui.loaded = true;

            const n = s.nodes[id];
            const backendIds = new Set(
              children.map((c: { id: string }) => c.id)
            );
            const preserved = n.children.filter(
              (cid: string) => !backendIds.has(cid) && cid in s.nodes
            );
            n.children = [
              ...children.map((c: { id: string }) => c.id),
              ...preserved,
            ];

            for (const child of children) {
              if (!(child.id in s.nodes)) {
                s.nodes[child.id] = createNode(child, id, n.spaceType);
              } else {
                const existing = s.nodes[child.id];
                if (existing) {
                  patchNodeFromResource(existing, child);
                }
              }
            }
          });
        } catch (err) {
          if (stale()) return;
          if (
            node.resourceType === 'smart_folder' &&
            (err as { response?: { status?: number } }).response?.status === 404
          ) {
            set(s => {
              const ui = ensureUI(s, id);
              ui.loading = false;
              ui.loaded = true;
              ui.expanded = false;
              const n = s.nodes[id];
              if (n) {
                for (const childId of n.children) {
                  delete s.nodes[childId];
                }
                n.children = [];
              }
            });
            return;
          }
          console.error('[sidebar] expand failed:', err);
          cancel();
        } finally {
          signal?.removeEventListener('abort', cancel);
          if (!signal?.aborted) expandPromises.delete(key);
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
      const target = nodes[targetId];

      // An expanded target can still be hidden by a collapsed or new ancestor.
      if (target) {
        const parentIds = collectParentIds(nodes, targetId);
        await Promise.all(
          parentIds.map(async pid => {
            const ui = get().ui[pid];
            if (!ui?.expanded || ui.loading) {
              await get().expand(pid, signal);
            }
          })
        );
        if (
          !stale() &&
          options?.expandTarget &&
          target.hasChildren &&
          !get().ui[targetId]?.expanded
        ) {
          await get().expand(targetId, signal);
        }
        return;
      }

      try {
        const resource = await fetchResource(namespaceId, targetId, signal);
        if (stale()) return;
        const path = resource?.path;
        if (!path?.length) return;

        const spaceType =
          (resource.space_type as SpaceType | undefined) ||
          detectSpaceType(nodes, get().rootIds, path[0].id);
        if (!spaceType) return;

        const missingIds: string[] = [];
        for (const item of path) {
          if (!(item.id in nodes)) missingIds.push(item.id);
        }
        if (!(targetId in nodes) && !missingIds.includes(targetId)) {
          missingIds.push(targetId);
        }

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
                const parentId = res.parent_id || s.rootIds[spaceType];
                s.nodes[res.id] = createNode(res, parentId, spaceType);
              }
            }
          });
        }

        set(s => {
          for (let i = 0; i < path.length - 1; i++) {
            const parent = s.nodes[path[i].id];
            const child = s.nodes[path[i + 1].id];
            if (parent && child && !parent.children.includes(child.id)) {
              parent.children.push(child.id);
              parent.hasChildren = true;
              child.parentId = parent.id;
            }
          }
          const targetNode = s.nodes[targetId];
          const lastPathItem = path[path.length - 1];
          if (targetNode && lastPathItem && targetNode.id !== lastPathItem.id) {
            const lastParent = s.nodes[lastPathItem.id];
            if (lastParent && !lastParent.children.includes(targetId)) {
              lastParent.children.push(targetId);
              lastParent.hasChildren = true;
              targetNode.parentId = lastParent.id;
            }
          }

          const parentIds = collectParentIds(s.nodes, targetId);
          for (const pid of parentIds) {
            const ui = ensureUI(s, pid);
            ui.expanded = true;
          }
        });

        const parentIds = collectParentIds(get().nodes, targetId);
        await Promise.all(
          [...parentIds, targetId].map(async pid => {
            const ui = get().ui[pid];
            const n = get().nodes[pid];
            if (n && ui && !ui.loaded && n.hasChildren) {
              await get().expand(pid, signal);
            }
          })
        );
      } catch (err) {
        if (!stale()) console.error('[sidebar] expandPathTo failed:', err);
      }
    },
  };
}
