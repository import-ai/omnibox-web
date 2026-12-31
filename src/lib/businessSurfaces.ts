import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import { captureBusiness } from './businessEvents';
import { elementProperties } from './elementViewed';
import { startElementView } from './elementViews';
import { currentPageResourceId, currentProductPage } from './pageViews';
import {
  hasPendingWebExposures,
  refreshWebExposures,
  resetWebExposures,
  resourceEntryClick,
} from './webExposures';

function surface(element: Element) {
  return element.closest('[data-product-panel]') ? 'copilot' : 'conversation';
}

export function inputActivated(element: HTMLTextAreaElement) {
  const chatId = element.closest<HTMLElement>('[data-business-conversation]')
    ?.dataset.businessConversation;
  captureBusiness('input_activation', {
    activation_id: uuid(),
    chat_id: chatId || undefined,
    resource_id: currentPageResourceId(),
    surface: surface(element),
    placement: surface(element) === 'copilot' ? 'copilot_panel' : 'page_main',
  });
}

function businessElementVisible(element: HTMLElement) {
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
    const target = el.dataset.businessTarget;
    if (target === 'ai_composer') return;
    if (target === 'answer_feedback_entry') {
      const chat_id = el.closest<HTMLElement>('[data-business-conversation]')
        ?.dataset.businessConversation;
      const message_id = el.dataset.feedbackMessage;
      if (!chat_id || !message_id) return;
      return {
        elementId: 'answer_feedback_entry' as const,
        props: { chat_id, message_id },
      };
    }
    if (target === 'invite_referral_upload_guide') {
      const anchor = document.querySelector<HTMLElement>(
        '[data-upload-guide-anchor]'
      );
      if (
        !anchor ||
        anchor.dataset.uploadGuideAnchor !== el.dataset.guideId ||
        !businessElementVisible(anchor)
      )
        return;
      return {
        elementId: 'invite_referral_upload_guide' as const,
        props: {
          target,
          guide_id: el.dataset.guideId,
          task_code: 'file_uploaded',
          task_module: el.dataset.taskModule,
          space_type: 'private',
        },
      };
    }
    if (target === 'referral_task')
      return {
        elementId: 'referral_task' as const,
        props: {
          target,
          button_id: 'invite_referral_page_task_button',
          task_code: el.dataset.productValue,
          task_status: el.dataset.taskStatus,
          task_module: el.dataset.taskModule,
          campaign_version: Number(el.dataset.campaignVersion) || undefined,
          code_type: el.dataset.codeType,
        },
      };
    if (target === 'invite_referral')
      return {
        elementId: 'referral_entry' as const,
        props: { target, entry: 'sidebar', placement: 'sidebar' },
      };
    if (target)
      return {
        elementId: 'assistant_surface' as const,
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
    if (!id || !info || !currentProductPage()) return;
    const feedback = info.elementId === 'answer_feedback_entry';
    const key = JSON.stringify(info.props);
    if (feedback && el.dataset.exposureId) {
      if (view === id && seen.get(key) === el.dataset.exposureId) return;
      delete el.dataset.exposureId;
    }
    if (!businessElementVisible(el)) return;
    // Historical toolbars are hit-testable even at opacity zero.
    if (
      feedback &&
      el.parentElement &&
      getComputedStyle(el.parentElement).opacity === '0'
    )
      return;
    if (view !== id) {
      seen.clear();
      view = id;
    }
    if (info.elementId === 'assistant_surface') {
      if (presentations.get(el) === key) return;
      presentations.set(el, key);
    } else if (seen.has(key)) {
      if (feedback || info.elementId === 'referral_task')
        el.dataset.exposureId = seen.get(key);
      return seen.get(key);
    }
    const exposure_id = uuid();
    seen.set(key, exposure_id);
    if (feedback || info.elementId === 'referral_task')
      el.dataset.exposureId = exposure_id;
    const viewed = captureBusiness('$element_viewed', {
      ...elementProperties(info.elementId),
      ...info.props,
      exposure_id,
      $pageview_id: id,
    });
    if (viewed) startElementView(el, info.elementId, exposure_id, viewed.uuid);
    return exposure_id;
  }
  const watched = new Set<HTMLElement>();
  const intersectingFeedback = new Set<HTMLElement>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (!entry.isIntersecting) {
        intersectingFeedback.delete(el);
        continue;
      }
      if (el.dataset.feedbackMessage) intersectingFeedback.add(el);
      exposure(el);
    }
  });
  function scan() {
    for (const node of watched)
      if (!node.isConnected || !node.matches(selector)) {
        watched.delete(node);
        intersectingFeedback.delete(node);
        observer.unobserve(node);
        presentations.delete(node);
      }
    const elements = [...document.querySelectorAll<HTMLElement>(selector)];
    refreshWebExposures();
    for (const el of elements) {
      if (!describe(el)) continue;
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
      hasPendingWebExposures() ||
      records.some(
        record =>
          (record.type === 'attributes' &&
            !['class', 'style', 'hidden'].includes(
              record.attributeName ?? ''
            )) ||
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
      'class',
      'style',
      'hidden',
      'data-business-entry',
      'data-business-placement',
      'data-business-button',
      'data-business-type',
      'data-product-panel',
      'data-business-target',
      'data-business-app',
      'data-task-status',
      'data-task-module',
      'data-campaign-version',
      'data-code-type',
      'data-business-conversation',
      'data-feedback-message',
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
    'transitionend',
    event => {
      if (
        event.propertyName !== 'opacity' ||
        !(event.target instanceof HTMLElement)
      )
        return;
      const pair = event.target.querySelector<HTMLElement>(
        ':scope > [data-feedback-message]'
      );
      if (pair) exposure(pair);
    },
    { signal, capture: true }
  );
  // Scrolling past the composer can uncover a pair without crossing another
  // intersection threshold. Only revisit pairs still waiting for a hit.
  let retryFrame = 0;
  const retryBlocked = () => {
    if (hasPendingWebExposures()) schedule();
    else if (intersectingFeedback.size && !retryFrame && !frame)
      retryFrame = requestAnimationFrame(() => {
        retryFrame = 0;
        for (const el of intersectingFeedback)
          if (!el.dataset.exposureId) exposure(el);
      });
  };
  for (const type of ['scroll', 'transitionend', 'animationend'])
    document.addEventListener(type, retryBlocked, { signal, capture: true });
  window.addEventListener('resize', retryBlocked, { signal });
  document.addEventListener(
    'click',
    event => {
      if (event.target instanceof Element) {
        const pair = event.target.closest<HTMLElement>(
          '[data-feedback-message]'
        );
        if (pair) exposure(pair);
      }
      const el =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-business-entry]')
          : null;
      if (!el || el.matches(':disabled,[aria-disabled="true"],[data-disabled]'))
        return;
      const props = resourceEntryClick(el);
      if (props) captureBusiness('resource_add_entry_clicked', props);
    },
    { capture: true, signal }
  );
  scan();
  return () => {
    resetWebExposures();
    listeners.abort();
    mutations.disconnect();
    observer.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(retryFrame);
  };
}
