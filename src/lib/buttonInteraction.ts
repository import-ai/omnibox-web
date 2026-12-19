export const CLICK_EVENT_HEADER = 'x-posthog-event-id';

export function clickHeaders(id?: string) {
  if (id) return { [CLICK_EVENT_HEADER]: id };
}

export type ClickProps = Record<string, string | number | boolean | undefined>;
type Click = {
  properties: ClickProps;
  eventId?: string;
};
type Resolve = (
  action: string,
  props: ClickProps,
  target: Element
) => ClickProps | undefined;

let resolveButton: Resolve | undefined;
type Report = (properties: ClickProps) => string | undefined;
let report: Report | undefined;
type CaptureLink = (
  action: string,
  href: string,
  target: Element,
  id?: string
) => boolean;
let captureLink: CaptureLink | undefined;
const linkClicks = new WeakSet<Event>();
let activation: Event | undefined;
const interactions = new WeakMap<Event, Click>();
const pending = new Set<Click>();
const submitClicks = new WeakMap<HTMLElement, Click>();
let requestClick: Click | undefined;

// Capture on the first request, or at the end of the activation if none was made.
// A dropped capture is final too: never retry it or invent an unjoinable ID.
function captureOnce(click: Click) {
  if ('eventId' in click) return click.eventId;
  click.eventId = undefined;
  try {
    click.eventId = report?.(click.properties);
  } catch (error) {
    console.error('Unable to capture PostHog button click', error);
  }
  return click.eventId;
}

function flush(click: Click) {
  if (pending.delete(click)) captureOnce(click);
}

export function installButtonTracking(
  resolve: Resolve,
  send: Report,
  sendLink?: CaptureLink
) {
  if (resolveButton) return;
  resolveButton = resolve;
  report = send;
  captureLink = sendLink;
  function activate(event: Event) {
    activation = event;
    if (event.type === 'submit' && event.target instanceof HTMLFormElement) {
      const click = submitClicks.get(
        (event as SubmitEvent).submitter ?? event.target
      );
      if (click && pending.has(click)) interactions.set(event, click);
    }
    if (event.type !== 'click' && event.type !== 'auxclick') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (event.type === 'auxclick' && (event as MouseEvent).button !== 1) return;
    const anchor = target.closest<HTMLAnchorElement>('a[href]');
    if (anchor && !target.closest(':disabled,[aria-disabled="true"]')) {
      const action =
        anchor.dataset.productLink ??
        anchor.dataset.productButton ??
        (anchor.closest('.resource-readonly-editor .ProseMirror')
          ? 'content'
          : undefined);
      if (action && trackProductLink(action, anchor.href)) return;
    }
    if (event.type === 'auxclick') return;
    const button = target.closest<HTMLElement>(
      '[data-product-button],[data-dialog-button]'
    );
    const nestedControl = target.closest(
      'button,a[href],[role="button"],[role="menuitem"],input'
    );
    if (
      button &&
      !(
        nestedControl &&
        nestedControl !== button &&
        button.contains(nestedControl)
      ) &&
      !target.closest(':disabled, [aria-disabled="true"]')
    ) {
      trackProductAction(
        'product:' +
          (button.dataset.dialogButton ?? button.dataset.productButton!)
      );
    } else if (
      target.closest('[data-slot="dialog-close"],[data-slot="sheet-close"]') &&
      target.closest('[data-product-dialog]')
    ) {
      trackProductAction('product:close');
    } else if (target.closest('a[href]') && target.closest('.markdown-body')) {
      trackProductAction('product:message_content');
    }
  }
  for (const type of [
    'click',
    'auxclick',
    'dblclick',
    'contextmenu',
    'keydown',
    'pointerdown',
    'pointerup',
    'change',
    'submit',
  ]) {
    window.addEventListener(type, activate, true);
  }
  window.addEventListener('pagehide', () => pending.forEach(flush));
}

function currentEvent() {
  return activation && activation.eventPhase !== Event.NONE
    ? activation
    : undefined;
}

export function trackProductLink(action: string, href: string, id?: string) {
  const event = currentEvent();
  if (!event || !captureLink) return false;
  if (linkClicks.has(event)) return true;
  const previous = interactions.get(event);
  if (previous && 'eventId' in previous) return false;
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return false;
  try {
    if (!captureLink(action, href, target, id)) return false;
  } catch (error) {
    console.error('Unable to capture PostHog link click', error);
    return false;
  }
  linkClicks.add(event);
  if (previous) {
    pending.delete(previous);
    interactions.delete(event);
  }
  return true;
}

export function prepareProductAction(action: string, props: ClickProps = {}) {
  const event = currentEvent();
  if (!event || !resolveButton || linkClicks.has(event)) return;
  const existing = interactions.get(event);
  if (
    existing &&
    (!existing.properties.dialog_id || !Object.keys(props).length)
  )
    return;
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return;
  let properties: ClickProps | undefined;
  try {
    properties = resolveButton(action, props, target);
  } catch (error) {
    console.error('Unable to resolve product button', error);
    return;
  }
  if (!properties) return;
  if (existing) {
    if (existing.properties.button_id === properties.button_id)
      Object.assign(existing.properties, properties);
    return;
  }
  const click: Click = { properties };
  return () => {
    if (interactions.has(event) || linkClicks.has(event)) return;
    interactions.set(event, click);
    const submitter = target.closest<HTMLButtonElement | HTMLInputElement>(
      'button,input[type=submit]'
    );
    if (submitter?.type === 'submit' && properties.dialog_id) {
      submitClicks.set(submitter, click);
      if (submitter.form) submitClicks.set(submitter.form, click);
    }
    pending.add(click);
    setTimeout(() => flush(click), 0);
  };
}

export function trackProductAction(action: string, props: ClickProps = {}) {
  prepareProductAction(action, props)?.();
}

function currentClick() {
  const event = currentEvent();
  return requestClick ?? (event && interactions.get(event));
}

// Read before the first await; later requests should use the saved ID.
export function currentClickId() {
  const click = currentClick();
  if (click) return captureOnce(click);
}

export function captureButtonRequestContext() {
  const click = currentClick();
  return <T>(work: () => T): T => {
    const previous = requestClick;
    requestClick = click;
    try {
      return work();
    } finally {
      requestClick = previous;
    }
  };
}
