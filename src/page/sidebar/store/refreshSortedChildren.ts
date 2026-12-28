import { fetchChildren } from '@/service/resource';

import type { SidebarGet } from './types';
import { getNodeChildrenParams, getNodeResourceSort } from './utils';

// A reorder changes the immutable child list even when it starts no new request.
const latestRefresh = new WeakMap<string[], symbol>();

export async function refreshSortedChildren(
  get: SidebarGet,
  parentId: string,
  { updatedId, mute = true }: { updatedId?: string; mute?: boolean } = {}
): Promise<void> {
  const state = get();
  const previousParentId = updatedId && state.nodes[updatedId]?.parentId;
  const previousChildren = state.nodes[parentId]?.children;
  const request = Symbol();
  if (previousChildren) latestRefresh.set(previousChildren, request);

  try {
    const children = await fetchChildren(
      state.namespaceId,
      parentId,
      getNodeResourceSort(state, parentId),
      { mute, params: getNodeChildrenParams(state, parentId) }
    );
    const current = get();
    if (
      current.namespaceId !== state.namespaceId ||
      current.nodes[parentId]?.children !== previousChildren ||
      (previousChildren && latestRefresh.get(previousChildren) !== request) ||
      (updatedId && current.nodes[updatedId]?.parentId !== previousParentId)
    ) {
      return;
    }
    current.refreshChildren(parentId, children);
  } catch (error) {
    if (!mute) throw error;
    // Keep the successful optimistic update when the follow-up refresh fails.
  }
}
