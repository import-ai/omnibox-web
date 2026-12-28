import type { Resource } from '@/interface';
import { withSmartFolderChildSidebarAttrs } from '@/page/sidebar/components/smart-folder';
import {
  fetchChildren,
  fetchSmartFolderChildren,
  type ResourceSortOptions,
} from '@/service/resource';

import type { SidebarGet } from './types';
import { getNodeChildrenParams, getNodeResourceSort } from './utils';

// Reads compete for the same immutable list. A local move or reorder replaces
// that list even when it doesn't start another request.
type ChildRead = { result?: Promise<Resource[] | undefined> };
const latestRead = new WeakMap<string[], ChildRead>();

export function isReadingChildren(children: string[]) {
  return latestRead.has(children);
}

export function pendingChildRead(children: string[]) {
  return latestRead.get(children)?.result;
}

type ReadOptions = {
  updatedId?: string;
  mute?: boolean;
  signal?: AbortSignal;
  sort?: ResourceSortOptions;
};

export function refreshSortedChildren(
  get: SidebarGet,
  parentId: string,
  options: ReadOptions = {}
): Promise<Resource[] | undefined> {
  const request: ChildRead = {};
  request.result = readChildren(get, parentId, options, request);
  return request.result;
}

async function readChildren(
  get: SidebarGet,
  parentId: string,
  options: ReadOptions,
  request: ChildRead
): Promise<Resource[] | undefined> {
  const { updatedId, mute = true, signal, sort } = options;
  const state = get();
  const previousParentId = updatedId && state.nodes[updatedId]?.parentId;
  const parent = state.nodes[parentId];
  if (signal?.aborted) return;
  const snapshot = parent?.children;
  const order = getNodeResourceSort(state, parentId);
  if (snapshot) latestRead.set(snapshot, request);

  const stillLatest = () => {
    const now = get();
    return (
      !signal?.aborted &&
      now.namespaceId === state.namespaceId &&
      (!snapshot || latestRead.get(snapshot) === request) &&
      (!updatedId || now.nodes[updatedId]?.parentId === previousParentId)
    );
  };

  const smart = parent?.resourceType === 'smart_folder';
  let children: Resource[];
  try {
    children = smart
      ? await fetchSmartFolderChildren(state.namespaceId, parentId)
      : await fetchChildren(state.namespaceId, parentId, sort ?? order, {
          mute: mute || undefined,
          signal,
          params: getNodeChildrenParams(state, parentId),
        });
    if (!stillLatest()) return;
  } catch (error) {
    if (!stillLatest() || get().nodes[parentId]?.children !== snapshot) return;
    if (
      smart &&
      (error as { response?: { status?: number } }).response?.status === 404
    ) {
      get().collapse(parentId);
      children = [];
    } else {
      if (!mute) throw error;
      return;
    }
  } finally {
    if (snapshot && latestRead.get(snapshot) === request)
      latestRead.delete(snapshot);
  }
  const now = get();
  const list = now.nodes[parentId]?.children;
  if (list !== snapshot || getNodeResourceSort(now, parentId) !== order) {
    // Never replay an old order. An unfinished initial load still needs the
    // other siblings, unless another read already owns the new list.
    const ui = now.ui[parentId];
    if (list && ui?.expanded && !ui.loaded && !latestRead.has(list)) {
      return refreshSortedChildren(get, parentId, options);
    }
    return;
  }
  now.refreshChildren(
    parentId,
    smart
      ? children.map(child => withSmartFolderChildSidebarAttrs(child, parentId))
      : children
  );
  return children;
}
