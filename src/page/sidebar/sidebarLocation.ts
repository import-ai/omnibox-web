import { useSidebarStore } from './store';

// One visible sidebar, one pending reveal. Automatic follow-ups supersede
// the previous scroll but must not invalidate a later queued move.
let location: AbortController | undefined;
let userIntent = 0;

export function captureSidebarLocation(activeResourceId?: string) {
  const intent = userIntent;
  const { namespaceId, rootIds, activeId } = useSidebarStore.getState();
  return () => {
    const current = useSidebarStore.getState();
    return (
      intent === userIntent &&
      (!activeResourceId ||
        (activeId === activeResourceId &&
          (!current.activeId || current.activeId === activeResourceId))) &&
      current.namespaceId === namespaceId &&
      current.rootIds === rootIds
    );
  };
}

export function cancelSidebarLocation() {
  userIntent++;
  location?.abort();
  location = undefined;
}

export function beginSidebarLocation(automatic = false) {
  if (automatic) location?.abort();
  else cancelSidebarLocation();
  location = new AbortController();
  return location;
}

export function sidebarLocationSignal(scope?: AbortSignal) {
  if (scope && scope === location?.signal) return scope;
  const next = beginSidebarLocation();
  scope?.addEventListener('abort', () => next.abort(), {
    once: true,
    signal: next.signal,
  });
  return next.signal;
}

export async function ensureResourcePathVisible(
  resourceId: string,
  signal: AbortSignal,
  shouldApply: () => boolean,
  onVisible: () => Promise<void> | void
) {
  const isCurrent = captureSidebarLocation();
  await useSidebarStore
    .getState()
    .expandPathTo(resourceId, { expandTarget: true, signal });
  if (signal.aborted || !isCurrent() || !shouldApply()) return;
  const store = useSidebarStore.getState();
  const node = store.nodes[resourceId];
  if (!node || node.currentPermission === 'no_access') return;
  store.toggleSpace(node.spaceType, true);
  return onVisible();
}
