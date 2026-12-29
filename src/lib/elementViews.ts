import { captureAtomic } from './atomicEvents';
import { currentProductPage, pageNames } from './pageViews';

type View = {
  elementId: string;
  viewId: string;
  parentEventId?: string;
  start: number;
  /** The page the element was shown on; views can end after it changes. */
  page?: string;
};

const views = new Map<Element, View>();
let observer: IntersectionObserver | undefined;
let listening = false;

function end(el: Element, unload = false) {
  const view = views.get(el);
  if (!view) return;
  views.delete(el);
  observer?.unobserve(el);
  const ended = Date.now();
  captureAtomic(
    'element_view_ended',
    {
      element_id: view.elementId,
      view_id: view.viewId,
      visible_ms: ended - view.start,
      started_at: new Date(view.start).toISOString(),
      ended_at: new Date(ended).toISOString(),
      ...(view.page && {
        page_id: view.page,
        page_name: pageNames[view.page as keyof typeof pageNames],
      }),
    },
    { parentEventId: view.parentEventId ?? null, unload }
  );
}

export function endElementViews(unload = false) {
  for (const el of [...views.keys()]) end(el, unload);
}

/** Ends removed elements; called when the observed DOM changes. */
export function sweepElementViews() {
  for (const el of [...views.keys()]) if (!el.isConnected) end(el);
}

function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener('product-view-leaving', () => endElementViews());
  window.addEventListener('pagehide', () => endElementViews(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') endElementViews(true);
  });
}

/**
 * Starts timing an element once its `$element_viewed` exposure is captured.
 * The view ends when the element scrolls out, is removed, the page is hidden,
 * or the product page changes; `view_id` is the exposure ID.
 */
export function startElementView(
  el: Element,
  elementId: string,
  viewId: string,
  parentEventId?: string
) {
  if (views.has(el) || typeof IntersectionObserver === 'undefined') return;
  listen();
  observer ??= new IntersectionObserver(entries => {
    for (const entry of entries)
      if (!entry.isIntersecting || !entry.target.isConnected) end(entry.target);
  });
  views.set(el, {
    elementId,
    viewId,
    parentEventId,
    start: Date.now(),
    page: currentProductPage(),
  });
  observer.observe(el);
}

export function resetElementViews() {
  observer?.disconnect();
  observer = undefined;
  views.clear();
}
