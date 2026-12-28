import { ALLOW_FILE_EXTENSIONS } from '@/const';
import { openFilePicker } from '@/lib/openFilePicker';

import {
  scrollSidebarResourceIntoView,
  type SidebarScrollOptions,
} from './sidebarScroll';
import { useSidebarStore } from './store';

export { centerSidebarElementOnce } from './sidebarScroll';

export const isValidFileType = (fileName: string): boolean => {
  const allowedExtensions = ALLOW_FILE_EXTENSIONS.split(',').map(ext =>
    ext.trim()
  );
  const fileExtension = '.' + fileName.split('.').pop()?.toLowerCase();
  return allowedExtensions.includes(fileExtension);
};

export function triggerGlobalFileUpload(targetId: string) {
  useSidebarStore.getState().setCurrentUploadTargetId(targetId);
  const input = document.getElementById(
    'global-sidebar-file-input'
  ) as HTMLInputElement | null;
  openFilePicker(input);
}

/** Drop smart-folder selection key so locate can highlight the source row. */
export function clearSidebarActiveKeyFromState(state: unknown): {
  changed: boolean;
  nextState: unknown;
} {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return { changed: false, nextState: state };
  }
  if (!('sidebarActiveKey' in state)) {
    return { changed: false, nextState: state };
  }
  const rest = { ...(state as Record<string, unknown>) };
  delete rest.sidebarActiveKey;
  return {
    changed: true,
    nextState: Object.keys(rest).length > 0 ? rest : null,
  };
}

export type LocateSidebarResourceOptions = SidebarScrollOptions;

export async function locateSidebarResource(
  resourceId: string,
  options?: LocateSidebarResourceOptions
) {
  const { activeId, namespaceId, expandPathTo } = useSidebarStore.getState();
  await expandPathTo(resourceId, {
    expandTarget: true,
    signal: options?.signal,
  });

  const store = useSidebarStore.getState();
  if (
    options?.signal?.aborted ||
    options?.shouldApply?.() === false ||
    store.namespaceId !== namespaceId ||
    (store.activeId !== activeId && store.activeId !== resourceId)
  ) {
    return;
  }

  await activateAndScrollSidebarResource(resourceId, options);
}

/** For callers that have already expanded the path to the resource. */
export function activateAndScrollSidebarResource(
  resourceId: string,
  options?: LocateSidebarResourceOptions
) {
  const store = useSidebarStore.getState();
  const node = store.nodes[resourceId];
  if (node) store.toggleSpace(node.spaceType, true);
  store.activate(resourceId);
  return scrollSidebarResourceIntoView(resourceId, {
    ...options,
    shouldApply: () =>
      useSidebarStore.getState().activeId === resourceId &&
      options?.shouldApply?.() !== false,
  });
}
