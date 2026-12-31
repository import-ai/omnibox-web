import { ALLOW_FILE_EXTENSIONS } from '@/const';
import { openFilePicker } from '@/lib/openFilePicker';

import {
  centerSidebarElement,
  scrollVirtualResourceIntoView,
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

function clearUploadGuide(this: HTMLInputElement) {
  delete this.dataset.uploadGuideId;
}

export function triggerGlobalFileUpload(targetId: string, guideId?: string) {
  useSidebarStore.getState().setCurrentUploadTargetId(targetId);
  const input = document.getElementById(
    'global-sidebar-file-input'
  ) as HTMLInputElement | null;
  if (!input) return;
  if (guideId) {
    input.dataset.uploadGuideId = guideId;
    input.addEventListener('cancel', clearUploadGuide, { once: true });
  } else delete input.dataset.uploadGuideId;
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

export type LocateSidebarResourceOptions = {
  signal?: AbortSignal;
  shouldApply?: () => boolean;
  /** Locate clicks animate. Refresh and route opens stay instant. */
  behavior?: ScrollBehavior;
};

function canApplyLocate(options?: LocateSidebarResourceOptions) {
  if (options?.signal?.aborted) return false;
  if (options?.shouldApply && !options.shouldApply()) return false;
  return true;
}

async function expandAndActivateSidebarNode(
  nodeId: string,
  options?: LocateSidebarResourceOptions
) {
  await useSidebarStore.getState().expandPathTo(nodeId, { expandTarget: true });
  if (!canApplyLocate(options)) return false;

  const store = useSidebarStore.getState();
  const node = store.nodes[nodeId];
  if (node) {
    store.toggleSpace(node.spaceType, true);
  }
  store.activate(nodeId);
  return true;
}

export async function locateSidebarResource(
  resourceId: string,
  options?: LocateSidebarResourceOptions
) {
  const applied = await expandAndActivateSidebarNode(resourceId, options);
  if (!applied) return;
  await scrollSidebarResourceIntoView(resourceId, options);
}

export async function showUploadedResource(
  resourceId: string,
  guideId: string | undefined,
  openResource: () => void
) {
  // The guide stays on the task page. Reveal the new row without selecting it.
  if (guideId) return scrollSidebarResourceIntoView(resourceId);
  openResource();
  return locateSidebarResource(resourceId);
}

async function scrollSidebarResourceIntoView(
  resourceId: string,
  options?: LocateSidebarResourceOptions
) {
  // Unmounted virtual rows have no element to center. Scroll by row index, and
  // keep the measured-rect path for rows that are already mounted.
  const scrolled = await scrollVirtualResourceIntoView(resourceId, { options });
  if (scrolled) return;
  await centerSidebarElement(`[data-resource-id="${resourceId}"]`, {
    options,
  });
}
