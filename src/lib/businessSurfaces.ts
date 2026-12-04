import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import { captureBusiness } from './businessEvents';
import { currentProductPage } from './pageViews';

const addEntries: Record<string, [string, string]> = {
  upload_file: ['file', 'sidebar_file_upload_button'],
  add_link: ['link', 'sidebar_link_open_button'],
  create_file: ['doc', 'sidebar_file_create_button'],
  create_folder: ['folder', 'sidebar_folder_create_button'],
  create_smart_folder: ['smart_folder', 'sidebar_smart_folder_create_button'],
  create_rss_folder: ['rss_folder', 'sidebar_rss_folder_create_button'],
  batch_folder: ['folder', 'sidebar_batch_create_button'],
};

function surface(element: Element) {
  return element.closest('[data-product-panel]') ? 'copilot' : 'conversation';
}

export function inputActivated(element: HTMLTextAreaElement) {
  captureBusiness('input_activation', {
    activation_id: uuid(),
    surface: surface(element),
    placement: surface(element) === 'copilot' ? 'copilot_panel' : 'page_main',
  });
}

export function businessElementVisible(element: HTMLElement) {
  if (
    document.visibilityState !== 'visible' ||
    element.closest('[inert],[aria-hidden="true"]')
  )
    return false;
  const box = element.getBoundingClientRect();
  const left = Math.max(box.left, 0),
    top = Math.max(box.top, 0);
  const right = Math.min(box.right, innerWidth),
    bottom = Math.min(box.bottom, innerHeight);
  return (
    right > left &&
    bottom > top &&
    element.contains(
      document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
    )
  );
}

const selector = '[data-business-entry],[data-business-target]';
export function observeBusinessSurfaces() {
  const seen = new Map<string, string>();
  const presentations = new WeakMap<Element, string>();
  let view: string | undefined;
  function describe(el: HTMLElement) {
    const entry = el.dataset.businessEntry;
    const target = el.dataset.businessTarget;
    const placement =
      el.dataset.businessPlacement ??
      (surface(el) === 'copilot' ? 'copilot_panel' : 'page_main');
    if (
      entry &&
      (addEntries[entry] || (entry === 'duplicate' && el.dataset.businessType))
    ) {
      const [resource_type, sidebarButton] = addEntries[entry] ?? [
        el.dataset.businessType!,
        '',
      ];
      const button_id = el.dataset.businessButton
        ? currentProductPage() + '_' + el.dataset.businessButton + '_button'
        : placement === 'home'
          ? 'chat_home_page_' +
            (entry === 'upload_file' ? 'local_update' : 'add_link') +
            '_button'
          : sidebarButton;
      return {
        event: 'ui_exposure' as const,
        props: {
          target: 'resource_creation_entry',
          entry,
          resource_type,
          placement,
          button_id,
        },
      };
    }
    if (target === 'ai_composer')
      return {
        event: 'ui_exposure' as const,
        props: { target, placement, surface: surface(el) },
      };
    if (target === 'invite_referral')
      return {
        event: 'referral_entry_exposed' as const,
        props: { target, entry: 'sidebar', placement: 'sidebar' },
      };
    if (target)
      return {
        event: 'assistant_surface_exposed' as const,
        props: {
          target,
          dialog_id: el.dataset.productDialog,
          app_id: el.dataset.businessApp,
        },
      };
  }
  function exposure(el: HTMLElement) {
    const info = describe(el),
      id = posthog.getPageViewId();
    if (!id || !info || !currentProductPage() || !businessElementVisible(el))
      return;
    if (view !== id) {
      seen.clear();
      view = id;
    }
    const key = JSON.stringify(info.props);
    if (info.event === 'assistant_surface_exposed') {
      if (presentations.get(el) === key) return;
      presentations.set(el, key);
    } else if (seen.has(key)) return seen.get(key);
    const exposure_id = uuid();
    seen.set(key, exposure_id);
    captureBusiness(info.event, { ...info.props, exposure_id });
    return exposure_id;
  }
  const watched = new Set<HTMLElement>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries)
      if (entry.isIntersecting) exposure(entry.target as HTMLElement);
  });
  function scan() {
    for (const node of watched)
      if (!node.isConnected || !node.matches(selector)) {
        watched.delete(node);
        observer.unobserve(node);
        presentations.delete(node);
      }
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (!watched.has(el)) {
        watched.add(el);
        observer.observe(el);
      }
      exposure(el);
    }
  }
  let frame = 0;
  const schedule = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        scan();
      });
  };
  const mutations = new MutationObserver(records => {
    if (
      records.some(
        record =>
          record.type === 'attributes' ||
          [...record.addedNodes, ...record.removedNodes].some(
            n =>
              n instanceof Element &&
              (n.matches(selector) || n.querySelector(selector))
          )
      )
    )
      schedule();
  });
  mutations.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'data-business-target',
      'data-business-app',
      'aria-hidden',
      'inert',
    ],
  });
  const listeners = new AbortController();
  const { signal } = listeners;
  window.addEventListener('product-view-captured', schedule, { signal });
  document.addEventListener('visibilitychange', schedule, { signal });
  window.addEventListener('focus', schedule, { signal });
  document.addEventListener(
    'click',
    event => {
      const el =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-business-entry]')
          : null;
      if (!el || el.matches(':disabled,[aria-disabled="true"],[data-disabled]'))
        return;
      const info = describe(el);
      if (info)
        captureBusiness('resource_add_entry_clicked', {
          ...info.props,
          exposure_id: exposure(el),
        });
    },
    { capture: true, signal }
  );
  scan();
  return () => {
    listeners.abort();
    mutations.disconnect();
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}
