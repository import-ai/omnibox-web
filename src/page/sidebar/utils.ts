import { ALLOW_FILE_EXTENSIONS } from '@/const';
import { openFilePicker } from '@/lib/openFilePicker';

import {
  captureSidebarLocation,
  ensureResourcePathVisible,
  sidebarLocationSignal,
} from './sidebarLocation';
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
  if (options?.signal?.aborted || options?.shouldApply?.() === false) return;
  const { activeId } = useSidebarStore.getState();
  const signal = sidebarLocationSignal(options?.signal);
  return ensureResourcePathVisible(
    resourceId,
    signal,
    () => {
      const current = useSidebarStore.getState().activeId;
      return (
        (current === activeId || current === resourceId) &&
        options?.shouldApply?.() !== false
      );
    },
    () => selectAndScroll(resourceId, { ...options, signal })
  );
}

/** For callers that have already expanded the path to the resource. */
export function activateAndScrollSidebarResource(
  resourceId: string,
  options?: LocateSidebarResourceOptions
) {
  const store = useSidebarStore.getState();
  const node = store.nodes[resourceId];
  if (
    !node ||
    node.currentPermission === 'no_access' ||
    options?.signal?.aborted ||
    options?.shouldApply?.() === false
  )
    return;
  const signal = sidebarLocationSignal(options?.signal);
  store.toggleSpace(node.spaceType, true);
  return selectAndScroll(resourceId, { ...options, signal });
}

function selectAndScroll(
  resourceId: string,
  options: LocateSidebarResourceOptions
) {
  const isCurrent = captureSidebarLocation();
  useSidebarStore.getState().activate(resourceId);
  return scrollSidebarResourceIntoView(resourceId, {
    ...options,
    shouldApply: () => {
      const state = useSidebarStore.getState();
      return (
        isCurrent() &&
        !!state.nodes[resourceId] &&
        state.nodes[resourceId].currentPermission !== 'no_access' &&
        state.activeId === resourceId &&
        options.shouldApply?.() !== false
      );
    },
  });
}
