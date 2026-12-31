import type { CaptureResult } from 'posthog-js';
import posthog from 'posthog-js';
import { useId, useMemo } from 'react';
import { v4 as uuid } from 'uuid';

import {
  type ElementId,
  elementProperties,
  elementViewedName,
} from './elementViewed';
import { startElementView, sweepElementViews } from './elementViews';
import {
  currentPageResourceId,
  currentProductPage,
  type PageId,
  pageNames,
} from './pageViews';

type Definition = { elementId: ElementId; props: Record<string, string> };
const sidebarEntries: Record<string, [string, ElementId]> = {
  upload_file: ['file', 'sidebar_file_upload_button'],
  add_link: ['link', 'sidebar_link_open_button'],
  create_file: ['doc', 'sidebar_file_create_button'],
  create_folder: ['folder', 'sidebar_folder_create_button'],
  create_smart_folder: ['smart_folder', 'sidebar_smart_folder_create_button'],
  create_rss_folder: ['rss_folder', 'sidebar_rss_folder_create_button'],
  batch_folder: ['folder', 'sidebar_batch_create_button'],
};

export type EntryAttributes = {
  'data-business-entry'?: string;
  'data-business-placement'?: string;
  'data-business-button'?: string;
};
export function buttonExposureId(
  entry?: string,
  placement?: string,
  button?: string
): ElementId | undefined {
  if (!entry) return;
  if (placement === 'home') {
    if (entry === 'upload_file') return 'chat_home_page_local_upload_button';
    if (entry === 'add_link') return 'chat_home_page_add_link_button';
    return;
  }
  if (placement === 'resource_menu') {
    if (button === 'duplicate') return 'resource_menu_duplicate_button';
    if (button === 'folder_upload') return 'resource_menu_folder_upload_button';
    if (button === 'add_link') return 'resource_menu_add_link_button';
    return;
  }
  return sidebarEntries[entry]?.[1];
}

const observerOptions = { threshold: 0 };

export function useWebExposure(elementId?: ElementId) {
  const id = useId();
  return useMemo(
    () =>
      elementId &&
      posthog.__loaded &&
      typeof IntersectionObserver !== 'undefined'
        ? {
            id,
            name: elementProperties(elementId).element_name,
            properties: { web_exposure_element: id },
            observerOptions,
          }
        : undefined,
    [id, elementId]
  );
}

function describe(el: HTMLElement, page: PageId): Definition | undefined {
  if (el.dataset.businessTarget === 'ai_composer') {
    const panel = !!el.closest('[data-product-panel]');
    const conversationId = el.closest<HTMLElement>(
      '[data-business-conversation]'
    )?.dataset.businessConversation;
    const resourceId = currentPageResourceId();
    return {
      elementId: panel ? 'copilot_ai_input' : 'conversation_ai_input',
      props: {
        ...(conversationId ? { chat_id: conversationId } : {}),
        ...(resourceId ? { resource_id: resourceId } : {}),
        target: 'ai_composer',
        surface: panel ? 'copilot' : 'conversation',
        placement: panel ? 'copilot_panel' : 'page_main',
      },
    };
  }
  const {
    businessEntry: entry,
    businessPlacement: placement,
    businessButton: button,
  } = el.dataset;
  if (!entry || !placement) return;
  const resource_type =
    entry === 'duplicate'
      ? el.dataset.businessType
      : sidebarEntries[entry]?.[0];
  if (!resource_type) return;
  const elementId = buttonExposureId(entry, placement, button);
  if (!elementId) return;
  const button_id = button ? `${page}_${button}_button` : elementId;
  return {
    elementId,
    props: {
      target: 'resource_creation_entry',
      ...(el.dataset.guideId ? { guide_id: el.dataset.guideId } : {}),
      button_id,
      entry,
      placement,
      resource_type,
    },
  };
}

const controlSelector =
  '[data-business-entry],textarea[data-business-target="ai_composer"]';
const viewed = new Set<HTMLElement>();
const pending = new Set<HTMLElement>();
const seen = new Map<string, string>();
let view: string | undefined;

function currentView() {
  const next = currentProductPage() && posthog.getPageViewId();
  if (next !== view) {
    view = next;
    seen.clear();
  }
  return next;
}

function exposureVisible(element: HTMLElement) {
  if (
    !element.isConnected ||
    document.visibilityState !== 'visible' ||
    element.closest('[inert],[aria-hidden="true"]')
  )
    return false;
  let { left, top, right, bottom } = element.getBoundingClientRect();
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  right = Math.min(right, innerWidth);
  bottom = Math.min(bottom, innerHeight);
  for (
    let parent = element.parentElement;
    parent && right > left && bottom > top;
    parent = parent.parentElement
  ) {
    const style = getComputedStyle(parent);
    const clipsX = ['auto', 'scroll', 'hidden', 'clip'].includes(
      style.overflowX
    );
    const clipsY = ['auto', 'scroll', 'hidden', 'clip'].includes(
      style.overflowY
    );
    if (!clipsX && !clipsY) continue;
    const rect = parent.getBoundingClientRect();
    if (clipsX) {
      left = Math.max(left, rect.left);
      right = Math.min(right, rect.right);
    }
    if (clipsY) {
      top = Math.max(top, rect.top);
      bottom = Math.min(bottom, rect.bottom);
    }
  }
  if (right <= left || bottom <= top) return false;
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  return (
    element.contains(hit) ||
    (hit === element.parentElement &&
      getComputedStyle(element).pointerEvents === 'none')
  );
}

export function prepareViewedEvent(event: CaptureResult) {
  if (
    event.event !== '$element_viewed' ||
    !event.properties.web_exposure_element
  )
    return event;
  const wrapper = document.getElementById(
    event.properties.web_exposure_element
  );
  const el = wrapper?.querySelector<HTMLElement>(controlSelector);
  if (!wrapper || !el) return null;
  viewed.add(wrapper);
  const page = currentProductPage();
  const pageview = currentView();
  if (!page || !pageview) {
    pending.add(wrapper);
    return null;
  }
  const definition = describe(el, page);
  if (!definition) return null;
  const key = JSON.stringify(definition);
  if (seen.has(key)) {
    pending.delete(wrapper);
    return null;
  }
  if (!exposureVisible(el)) {
    pending.add(wrapper);
    return null;
  }
  pending.delete(wrapper);
  const exposure_id = uuid();
  seen.set(key, exposure_id);
  delete event.properties.web_exposure_element;
  Object.assign(event.properties, definition.props, {
    ...elementProperties(definition.elementId),
    exposure_id,
    event_name: elementViewedName,
    page_id: page,
    page_name: pageNames[page],
    $pageview_id: pageview,
    origin_platform: 'web',
  });
  if (definition.props.button_id)
    event.properties.enabled = !el.matches(
      ':disabled,[aria-disabled="true"],[data-disabled]'
    );
  startElementView(el, definition.elementId, exposure_id, event.uuid);
  return event;
}

export function hasPendingWebExposures() {
  return pending.size > 0;
}

// The SDK observes each mounted control once. Recheck that same control if a
// pageview changes, its business context changes, or an overlay stopped capture.
export function refreshWebExposures() {
  sweepElementViews();
  const page = currentProductPage();
  currentView();
  for (const wrapper of viewed) {
    if (!wrapper.isConnected) {
      viewed.delete(wrapper);
      pending.delete(wrapper);
      continue;
    }
    const el = wrapper.querySelector<HTMLElement>(controlSelector);
    if (!el || !page || !view) continue;
    const definition = describe(el, page);
    if (!definition || seen.has(JSON.stringify(definition))) {
      pending.delete(wrapper);
      continue;
    }
    pending.add(wrapper);
    if (exposureVisible(el))
      posthog.capture('$element_viewed', {
        ...elementProperties(definition.elementId),
        web_exposure_element: wrapper.id,
      });
  }
}

export function resetWebExposures() {
  viewed.clear();
  pending.clear();
  seen.clear();
  view = undefined;
}

export function resourceEntryClick(el: HTMLElement) {
  const page = currentProductPage();
  const definition = page && describe(el, page);
  if (!definition?.props.button_id) return;
  return {
    ...definition.props,
    exposure_id: currentView()
      ? seen.get(JSON.stringify(definition))
      : undefined,
  };
}
