import type { SidebarGet } from './types';

// The move picker loads its own tree. Resolve the path before changing either parent.
export async function loadMoveDestination(get: SidebarGet, targetId: string) {
  const { namespaceId, expandPathTo } = get();
  await expandPathTo(targetId);
  if (get().namespaceId !== namespaceId) {
    throw new Error('Workspace changed while loading move destination');
  }
  if (!get().nodes[targetId]) {
    throw new Error('Move destination could not be loaded');
  }
}
