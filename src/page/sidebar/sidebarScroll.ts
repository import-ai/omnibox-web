import { findVirtualResourcePlacement } from './virtualFolderSpans';
import { RESOURCE_ROW_HEIGHT } from './virtualResourceTree';

const SIDEBAR_CONTENT = '[data-sidebar="content"]';

export type SidebarScrollOptions = {
  signal?: AbortSignal;
  shouldApply?: () => boolean;
  /** Locate clicks animate. Refresh and route opens stay instant. */
  behavior?: ScrollBehavior;
};

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function measureTarget(element: Element, virtualIndex?: number) {
  const container = element.closest<HTMLElement>(SIDEBAR_CONTENT);
  const rect = element.getBoundingClientRect();
  const offset =
    virtualIndex === undefined ? 0 : virtualIndex * RESOURCE_ROW_HEIGHT;
  const height = virtualIndex === undefined ? rect.height : RESOURCE_ROW_HEIGHT;
  const top = container
    ? container.scrollTop +
      rect.top -
      container.getBoundingClientRect().top +
      offset -
      (container.clientHeight - height) / 2
    : rect.top;
  return { element, container, top };
}

type ScrollTarget = ReturnType<typeof measureTarget>;

function centerTarget(
  { element, container, top }: ScrollTarget,
  behavior: ScrollBehavior = 'auto'
) {
  const motion =
    behavior === 'smooth' && !prefersReducedMotion() ? 'smooth' : 'auto';
  if (!container) {
    element.scrollIntoView({ block: 'center', behavior: motion });
  } else if (motion === 'smooth') {
    container.scrollTo({ top: Math.max(0, top), behavior: motion });
  } else {
    container.scrollTop = Math.max(0, top);
  }
}

/** Center a sidebar row inside the sidebar content scroller when possible. */
export function centerSidebarElementOnce(
  selector: string,
  behavior: ScrollBehavior = 'auto'
): boolean {
  const element = document.querySelector(selector);
  if (!element) return false;
  centerTarget(measureTarget(element), behavior);
  return true;
}

function centerWhenStable(
  measure: () => ScrollTarget | null,
  options?: SidebarScrollOptions,
  attempts = 60
): Promise<void> {
  return new Promise(resolve => {
    let previous: ScrollTarget | null = null;
    const scroll = () => {
      if (options?.signal?.aborted || options?.shouldApply?.() === false) {
        resolve();
        return;
      }

      const target = measure();
      if (
        target &&
        (attempts <= 1 ||
          (previous?.container === target.container &&
            Math.round(previous.top) === Math.round(target.top)))
      ) {
        centerTarget(target, options?.behavior);
        resolve();
        return;
      }
      previous = target;
      attempts -= 1;
      if (attempts > 0) {
        requestAnimationFrame(scroll);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(scroll);
  });
}

export function centerSidebarElement(
  selector: string,
  {
    attempts,
    options,
  }: { attempts?: number; options?: SidebarScrollOptions } = {}
) {
  return centerWhenStable(
    () => {
      const element = document.querySelector(selector);
      return element ? measureTarget(element) : null;
    },
    options,
    attempts
  );
}

export function scrollSidebarResourceIntoView(
  resourceId: string,
  options?: SidebarScrollOptions
) {
  // The detail pane also carries data-resource-id. Only tree rows can locate a resource.
  const selector = `${SIDEBAR_CONTENT} [data-resource-row-id="${CSS.escape(resourceId)}"]`;
  return centerWhenStable(() => {
    const row = document.querySelector(selector);
    if (row) return measureTarget(row);

    // Expansion and sorting can change both the index and the list offset.
    const placement = findVirtualResourcePlacement(resourceId);
    if (!placement) return null;
    const list = document.querySelector(
      `${SIDEBAR_CONTENT} [data-virtual-resource-list="${CSS.escape(placement.listId)}"]`
    );
    return list ? measureTarget(list, placement.index) : null;
  }, options);
}
