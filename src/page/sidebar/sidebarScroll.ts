import { findVirtualResourcePlacement } from './virtualFolderSpans';
import { RESOURCE_ROW_HEIGHT } from './virtualResourceTree';

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Center a sidebar row inside the sidebar content scroller when possible. */
export function centerSidebarElementOnce(
  selector: string,
  behavior: ScrollBehavior = 'auto'
): boolean {
  const element = document.querySelector(selector);
  if (!element) {
    return false;
  }

  const motion =
    behavior === 'smooth' && !prefersReducedMotion() ? 'smooth' : 'auto';
  const container = element.closest<HTMLElement>('[data-sidebar="content"]');
  if (container) {
    const elementRect = element.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const top =
      container.scrollTop +
      elementRect.top -
      containerRect.top -
      (container.clientHeight - elementRect.height) / 2;
    if (motion === 'smooth') {
      container.scrollTo({ top, behavior: 'smooth' });
    } else {
      container.scrollTop = top;
    }
  } else {
    element.scrollIntoView({ block: 'center', behavior: motion });
  }
  return true;
}

export async function centerSidebarElement(
  selector: string,
  {
    attempts = 60,
    virtualId,
    options,
  }: {
    attempts?: number;
    virtualId?: string;
    options?: {
      signal?: AbortSignal;
      shouldApply?: () => boolean;
      behavior?: ScrollBehavior;
    };
  } = {}
): Promise<void> {
  await new Promise<void>(resolve => {
    let remainingAttempts = attempts;
    let previousTop: number | null = null;
    let stableFrames = 0;
    const scroll = () => {
      if (options?.signal?.aborted || options?.shouldApply?.() === false) {
        resolve();
        return;
      }
      const element = document.querySelector(selector);
      if (element) {
        const top = Math.round(element.getBoundingClientRect().top);
        stableFrames = top === previousTop ? stableFrames + 1 : 0;
        previousTop = top;
        if (stableFrames >= 1 || remainingAttempts === 1) {
          centerSidebarElementOnce(selector, options?.behavior);
          resolve();
          return;
        }
      }
      if (
        !element &&
        virtualId &&
        scrollVirtualResourceOnce(virtualId, options?.behavior)
      ) {
        resolve();
        return;
      }
      remainingAttempts -= 1;
      if (remainingAttempts > 0) {
        requestAnimationFrame(scroll);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(scroll);
  });
}

function scrollVirtualResourceOnce(
  resourceId: string,
  behavior: ScrollBehavior = 'auto'
) {
  const placement = findVirtualResourcePlacement(resourceId);
  if (!placement) return false;
  const list = document.querySelector(
    `[data-sidebar="content"] [data-virtual-resource-list="${CSS.escape(placement.listId)}"]`
  );
  const scroller =
    list instanceof HTMLElement
      ? list.closest<HTMLElement>('[data-sidebar="content"]')
      : null;
  if (!(list instanceof HTMLElement) || !scroller) return false;

  const top =
    list.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop +
    placement.index * RESOURCE_ROW_HEIGHT;
  const nextTop = Math.max(
    0,
    top - (scroller.clientHeight - RESOURCE_ROW_HEIGHT) / 2
  );
  const motion =
    behavior === 'smooth' && !prefersReducedMotion() ? 'smooth' : 'auto';
  if (motion === 'smooth') {
    scroller.scrollTo({ top: nextTop, behavior: 'smooth' });
  } else {
    scroller.scrollTop = nextTop;
  }
  return true;
}

/** The detail pane also has a resource ID. Only sidebar rows are scroll targets. */
export function scrollSidebarResourceIntoView(
  id: string,
  options?: {
    signal?: AbortSignal;
    shouldApply?: () => boolean;
    behavior?: ScrollBehavior;
  }
) {
  const row = `[data-sidebar="content"] [data-resource-row-id="${CSS.escape(id)}"]`;
  return centerSidebarElement(row, { options, virtualId: id });
}
