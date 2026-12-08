import posthog from 'posthog-js';

import { captureBusiness } from './businessEvents';
import { type PageId, pageNames } from './pageViews';

const selector = '[data-business-conversation]';

export function observeConversationLeaves() {
  let page: PageId | undefined;
  let suspended = false;
  type Surface = 'copilot' | 'conversation';
  let conversations = new Map<Surface, Set<string>>();

  function sync(
    reason: 'surface_change' | 'navigation' | 'page_exit',
    closing = false
  ) {
    if (suspended || !page || !posthog.getPageViewId()) return;
    const current = new Map<Surface, Set<string>>();
    if (!closing) {
      for (const el of document.querySelectorAll<HTMLElement>(selector)) {
        const id = el.dataset.businessConversation;
        if (!id) continue;
        const surface = el.closest('[data-product-panel]')
          ? 'copilot'
          : 'conversation';
        const ids = current.get(surface);
        if (ids) ids.add(id);
        else current.set(surface, new Set([id]));
      }
    }
    for (const [surface, ids] of conversations) {
      const remaining = current.get(surface);
      for (const id of ids) {
        if (remaining?.has(id)) continue;
        captureBusiness(
          'conversation_left',
          {
            conversation_id: id,
            surface,
            page_id: page,
            page_name: pageNames[page],
            leave_reason: remaining
              ? 'switch_conversation'
              : reason === 'surface_change' && surface === 'copilot'
                ? 'close_copilot'
                : reason,
          },
          reason === 'page_exit'
        );
      }
    }
    conversations = current;
  }

  window.addEventListener('product-view-leaving', () => {
    sync('navigation', true);
    page = undefined;
  });
  window.addEventListener('product-view-captured', event => {
    page = (event as CustomEvent<{ page: PageId }>).detail.page;
    sync('navigation');
  });
  window.addEventListener('pagehide', () => {
    sync('page_exit', true);
    suspended = true;
  });
  window.addEventListener('pageshow', () => {
    suspended = false;
    sync('surface_change');
  });
  new MutationObserver(records => {
    if (
      records.some(
        r =>
          r.type === 'attributes' ||
          [...r.addedNodes, ...r.removedNodes].some(
            n =>
              n instanceof Element &&
              (n.matches(selector) || n.querySelector(selector))
          )
      )
    )
      sync('surface_change');
  }).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-business-conversation', 'data-product-panel'],
  });
}
