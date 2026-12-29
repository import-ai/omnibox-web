import type { ClickProps } from './buttonInteraction';
import { dialogDefinitions } from './dialogDefinitions';
import {
  currentPageResourceId,
  currentProductPage,
  pageNames,
} from './pageViews';

const marker = '[data-product-dialog]';
const editorLink = '.tiptap-link-input';
const selector = marker + ',' + editorLink;
type Capture = (props: ClickProps) => string | void | undefined;
export type DialogCloseReason =
  'button' | 'outside' | 'escape' | 'replaced' | 'programmatic';
type Close = (
  props: ClickProps & { reason: DialogCloseReason },
  openEventId?: string
) => void;
let send: Capture | undefined;
let lastOpenId: string | undefined;
let lastOpenAt = 0;
const openDialogs = new Map<Element, string>();
const openEvents = new Map<Element, string | undefined>();
// The latest user input that can close a dialog, used to explain a close.
let lastInput:
  | { at: number; escape: true }
  | { at: number; escape?: false; target: Element }
  | undefined;
const inputWindow = 1_000;
const itemIdFields = [
  'resource_id',
  'chat_id',
  'namespace_id',
  'notification_id',
];

function pageProperties() {
  const page = currentProductPage();
  return page ? { page_id: page, page_name: pageNames[page] } : undefined;
}

function values(element: Element, attribute: string): ClickProps {
  const value = element.getAttribute(attribute);
  return value ? JSON.parse(value) : {};
}

function allowed(keys: string[], props: ClickProps) {
  return Object.fromEntries(
    keys.filter(key => props[key] !== undefined).map(key => [key, props[key]])
  );
}

export function captureDialogOpen(
  id: string,
  params: ClickProps = {},
  parentEventId?: string
) {
  const definition = dialogDefinitions[id];
  const page = pageProperties();
  if (!definition || !page || !send) return false;
  try {
    lastOpenId =
      send({
        ...page,
        dialog_id: id,
        dialog_name: definition.name,
        ...allowed(definition.params, {
          ...params,
          resource_id:
            params.resource_id ??
            (id === 'resource_comments_overlay_dialog'
              ? currentPageResourceId()
              : undefined),
        }),
        ...(parentEventId && { parent_event_id: parentEventId }),
      }) || undefined;
    lastOpenAt = Date.now();
    return true;
  } catch (error) {
    console.error('Unable to capture PostHog dialog open', error);
    return false;
  }
}

export function closeReason(el: Element, now = Date.now()): DialogCloseReason {
  if (lastInput && now - lastInput.at <= inputWindow) {
    if (lastInput.escape) return 'escape';
    const { target } = lastInput;
    if (!el.contains(target)) {
      // A click inside another open dialog (for example a nested one) is not
      // an outside dismissal of this dialog.
      if (![...openDialogs.keys()].some(other => other.contains(target)))
        return 'outside';
    } else if (target.closest('button,[role="button"],a,[data-dialog-button]'))
      return 'button';
  }
  if (now - lastOpenAt <= 100) return 'replaced';
  return 'programmatic';
}

export function observeDialogs(capture: Capture, close?: Close) {
  send = capture;
  const closed = (el: Element) => {
    const id = openDialogs.get(el);
    const openEventId = openEvents.get(el);
    openDialogs.delete(el);
    openEvents.delete(el);
    if (!id || !close) return;
    const definition = dialogDefinitions[id];
    // Decide after the current mutation batch so a dialog opened in the same
    // batch, before or after this removal, counts as a replacement.
    setTimeout(() => {
      try {
        close(
          {
            ...pageProperties(),
            dialog_id: id,
            dialog_name: definition?.name,
            reason: closeReason(el),
          },
          openEventId
        );
      } catch (error) {
        console.error('Unable to capture dialog close', error);
      }
    }, 0);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') lastInput = { at: Date.now(), escape: true };
  };
  const onPointer = (event: PointerEvent | MouseEvent) => {
    if (event.target instanceof Element)
      lastInput = { at: Date.now(), target: event.target };
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer, true);
  document.addEventListener('click', onPointer, true);
  const update = (el: Element) => {
    const id =
      el.getAttribute('data-product-dialog') ||
      (el.matches(editorLink) ? 'editor_link_edit_dialog' : undefined);
    if (
      !id ||
      !el.isConnected ||
      el.closest('[hidden],[aria-hidden="true"][data-product-panel]') ||
      el.getAttribute('data-state') === 'closed'
    ) {
      closed(el);
      return;
    }
    if (
      openDialogs.get(el) !== id &&
      captureDialogOpen(
        id,
        values(el, 'data-dialog-params'),
        el.getAttribute('data-dialog-parent-event') ?? undefined
      )
    ) {
      openDialogs.set(el, id);
      openEvents.set(el, lastOpenId);
    }
  };
  function visit(node: Node) {
    if (!(node instanceof Element)) return;
    if (node.matches(selector) || openDialogs.has(node)) update(node);
    node.querySelectorAll(selector).forEach(update);
  }
  document.querySelectorAll(selector).forEach(update);
  const onPage = () => document.querySelectorAll(selector).forEach(update);
  window.addEventListener('product-page-ready', onPage);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') visit(record.target);
      else {
        record.removedNodes.forEach(visit);
        record.addedNodes.forEach(visit);
      }
    }
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-product-dialog', 'data-state', 'hidden'],
  });
  return () => {
    observer.disconnect();
    window.removeEventListener('product-page-ready', onPage);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer, true);
    document.removeEventListener('click', onPointer, true);
    openDialogs.clear();
    openEvents.clear();
    lastInput = undefined;
    send = undefined;
  };
}

export function resolveDialogButton(
  root: Element,
  signal: string,
  pageAction: string | undefined,
  props: ClickProps,
  target: Element,
  owners: Element[] = [target]
): ClickProps | undefined {
  const id = root.getAttribute('data-product-dialog')!;
  const definition = dialogDefinitions[id];
  const page = pageProperties();
  if (!definition || !page || props.dismiss === 'outside') return;
  const raw = signal.replace(/^product:/, '');
  const match =
    Object.entries(definition.buttons).find(
      ([action, [, signals]]) => action === raw || signals.includes(raw)
    ) ??
    Object.entries(definition.buttons).find(
      ([action, [, signals]]) =>
        pageAction && (action === pageAction || signals.includes(pageAction))
    );
  if (!match) return;
  const [action, [name, , fields]] = match;
  const node = target.closest('[data-dialog-values]');
  const data: ClickProps = {
    ...values(root, 'data-dialog-params'),
    ...values(root, 'data-dialog-values'),
    ...(node && values(node, 'data-dialog-values')),
    ...props,
  };
  const value = target.closest<HTMLElement>('[data-product-value]')?.dataset
    .productValue;
  if (value !== undefined && fields.length === 1) data[fields[0]] ??= value;
  const resource =
    target.closest<HTMLElement>('[data-resource-id]')?.dataset.resourceId;
  // The clicked item's own ID wins over IDs inherited from the dialog.
  const itemId =
    data.id ??
    target.closest<HTMLElement>('[data-product-id]')?.dataset.productId ??
    resource;
  const idField = fields.find(field => itemIdFields.includes(field));
  if (idField)
    data[idField] =
      itemId ??
      (idField === 'chat_id'
        ? (data.chat_id ?? data.conversation_id)
        : data[idField]);
  data.resource_id ??= resource;
  data.id ??=
    itemId ??
    data.chat_id ??
    data.conversation_id ??
    data.revision_id ??
    data.resource_id;
  data.message_id ??= target.closest('[id^="message-"]')?.id.slice(8);
  data.comment_id ??=
    target.closest<HTMLElement>('[data-comment-id]')?.dataset.commentId ??
    target.closest<HTMLElement>('[data-thread-id]')?.dataset.threadId;
  if (data.sort_by)
    data.sort ??= [data.sort_by, data.sort_order].filter(Boolean).join(':');
  if (fields.includes('method'))
    data.method ??=
      id === 'profile_password_dialog'
        ? 'password'
        : id === 'profile_email_dialog'
          ? 'email'
          : 'phone';
  if (fields.includes('step'))
    data.step ??=
      action === 'confirm'
        ? 'verify_code'
        : action === 'resend_code'
          ? 'resend_code'
          : 'send_code';
  if (fields.includes('surface'))
    data.surface ??=
      owners
        .map(
          el =>
            el.closest<HTMLElement>('[data-dialog-surface]')?.dataset
              .dialogSurface
        )
        .find(Boolean) ?? id.replace(/_dialog$/, '');
  data.type ??= props.share_type;
  data.id ??= data.resource_id;
  data.role ??= data.permission;
  if (fields.includes('has_value') && data.has_value === undefined) {
    const field = (
      target.closest('form') ?? root
    ).querySelector<HTMLInputElement>(
      'input:not([type]),input[type=text],textarea,[contenteditable=true]'
    );
    if (field)
      data.has_value = Boolean((field.value ?? field.textContent ?? '').trim());
  }
  return {
    ...page,
    dialog_id: id,
    dialog_name: definition.name,
    button_id: id + '_' + action + '_button',
    button_name: name,
    ...allowed(fields, data),
  };
}
