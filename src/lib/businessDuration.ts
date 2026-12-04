import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import { captureBusiness } from './businessEvents';
import { businessElementVisible } from './businessSurfaces';
import { type PageId, pageNames } from './pageViews';

type Scope = 'global' | 'resource' | 'editor' | 'conversation';
type Segment = {
  scope: Scope;
  target: string;
  page_id: PageId;
  resource_id?: string;
  conversation_id?: string;
  surface?: string;
  has_input?: boolean;
  since?: number;
};

function settle(segment: Segment, end: number, reason: string, unload = false) {
  let start = segment.since;
  segment.since = undefined;
  if (start === undefined) return;
  const {
    scope,
    target,
    page_id,
    resource_id,
    conversation_id,
    surface,
    has_input,
  } = segment;
  while (start < end) {
    const dayMs = 86400000,
      offset = 8 * 3600000;
    const midnight =
      (Math.floor((start + offset) / dayMs) + 1) * dayMs - offset;
    const until = Math.min(midnight, end);
    captureBusiness(
      'active_duration',
      {
        scope,
        target,
        page_id,
        resource_id,
        conversation_id,
        surface,
        has_input,
        page_name: pageNames[page_id],
        segment_id: uuid(),
        started_at: new Date(start).toISOString(),
        ended_at: new Date(until).toISOString(),
        business_date: new Date(start + offset).toISOString().slice(0, 10),
        duration_ms: until - start,
        reason: until === midnight ? 'business_day_changed' : reason,
      },
      unload
    );
    start = until;
  }
}

export function observeBusinessDuration() {
  const segments = new Map<string, Segment>();
  let page: PageId | undefined;
  let hidden = false;
  let suspended = false;
  const sync = (reason: string, closing = false) => {
    if (suspended || !page || !posthog.getPageViewId()) return;
    const now = Date.now();
    const eligible = !hidden && !document.hidden && document.hasFocus();
    const current = new Map<string, { segment: Segment; visible: boolean }>();
    if (!closing) {
      current.set('global', {
        segment: { scope: 'global', target: 'app', page_id: page },
        visible: true,
      });
      for (const el of document.querySelectorAll<HTMLElement>(
        '[data-business-resource],[data-business-conversation]'
      )) {
        const id =
          el.dataset.businessConversation || el.dataset.businessResource;
        if (!id) continue;
        const isChat = !!el.dataset.businessConversation;
        const surface = el.closest('[data-product-panel]')
          ? 'copilot'
          : 'conversation';
        const scope = isChat
          ? 'conversation'
          : page === 'resource_edit_page'
            ? 'editor'
            : 'resource';
        const segment: Segment = isChat
          ? {
              scope: 'conversation',
              target: surface,
              surface,
              conversation_id: id,
              page_id: page,
            }
          : {
              scope,
              target: 'resource_detail',
              resource_id: id,
              page_id: page,
              ...(scope === 'editor' && { has_input: false }),
            };
        current.set([scope, segment.target, id].join(':'), {
          segment,
          visible: eligible && businessElementVisible(el),
        });
      }
    }
    for (const [key, segment] of segments) {
      const next = current.get(key);
      if (!next || !eligible || !next.visible || reason === 'periodic')
        settle(
          segment,
          now,
          next && eligible && !next.visible ? 'occluded' : reason,
          reason === 'page_exit'
        );
      if (!next) {
        segments.delete(key);
        if (segment.scope === 'conversation') {
          const switched = [...current.values()].some(
            v =>
              v.segment.scope === 'conversation' &&
              v.segment.surface === segment.surface
          );
          captureBusiness(
            'conversation_left',
            {
              conversation_id: segment.conversation_id,
              surface: segment.surface,
              page_id: segment.page_id,
              page_name: pageNames[segment.page_id],
              leave_reason: switched
                ? 'switch_conversation'
                : reason === 'surface_change' && segment.surface === 'copilot'
                  ? 'close_copilot'
                  : reason,
            },
            reason === 'page_exit'
          );
        }
      }
    }
    for (const [key, item] of current) {
      const segment = segments.get(key) ?? item.segment;
      if (eligible && item.visible) segment.since ??= now;
      segments.set(key, segment);
    }
  };
  window.addEventListener('product-view-leaving', () => {
    sync('navigation', true);
    page = undefined;
  });
  window.addEventListener('product-view-captured', event => {
    page = (event as CustomEvent<{ page: PageId }>).detail.page;
    sync('navigation');
  });
  const background = () => {
    hidden = true;
    sync('background');
  };
  const foreground = () => {
    hidden = false;
    sync('foreground');
  };
  window.addEventListener('blur', background);
  window.addEventListener('focus', foreground);
  document.addEventListener('visibilitychange', () =>
    document.hidden ? background() : foreground()
  );
  window.addEventListener('pagehide', () => {
    hidden = true;
    sync('page_exit', true);
    suspended = true;
  });
  window.addEventListener('pageshow', () => {
    suspended = false;
    foreground();
  });
  const selector = '[data-business-conversation],[data-business-resource]';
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
    attributeFilter: [
      'data-business-conversation',
      'data-business-resource',
      'aria-hidden',
      'inert',
    ],
  });
  document.addEventListener(
    'input',
    event => {
      if (!(event.target instanceof Element)) return;
      const id = event.target.closest<HTMLElement>('[data-business-resource]')
        ?.dataset.businessResource;
      const editor = segments.get('editor:resource_detail:' + id);
      if (editor && !editor.has_input) {
        const active = editor.since !== undefined,
          now = Date.now();
        settle(editor, now, 'editor_input');
        editor.has_input = true;
        if (active) editor.since = now;
      }
    },
    true
  );
  window.setInterval(() => sync('periodic'), 15000);
}
