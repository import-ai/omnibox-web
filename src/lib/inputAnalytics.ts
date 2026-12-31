import { captureAtomic } from './atomicEvents';

/**
 * Opt-in input events. A control joins by declaring its dictionary element ID
 * in `data-atomic-input`; option controls may declare the dictionary value in
 * `data-atomic-value`. Typed text is never read or sent.
 */
const selector = '[data-atomic-input]';
let focus: { el: Element; eventId?: string; inputStarted: boolean } | undefined;

function owner(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>(selector)
    : null;
}

export function inputType(type: string) {
  if (type.startsWith('delete')) return 'delete';
  if (type === 'insertFromPaste' || type === 'insertFromDrop') return 'paste';
  return 'type';
}

export function validationRule(validity: ValidityState) {
  if (validity.valueMissing) return 'empty';
  if (validity.tooLong) return 'too_long';
  if (
    validity.typeMismatch ||
    validity.patternMismatch ||
    validity.badInput ||
    validity.tooShort
  )
    return 'format';
  return undefined;
}

function onFocus(event: FocusEvent) {
  const el = owner(event.target);
  if (!el || focus?.el === el) return;
  focus = {
    el,
    inputStarted: false,
    eventId: captureAtomic(
      'element_focused',
      { element_id: el.dataset.atomicInput },
      { parentEventId: null }
    ),
  };
}

function onBlur(event: FocusEvent) {
  if (focus && owner(event.target) === focus.el) focus = undefined;
}

function onInput(event: Event) {
  const el = owner(event.target);
  if (!el || !focus || focus.el !== el || focus.inputStarted) return;
  focus.inputStarted = true;
  captureAtomic(
    'element_input_started',
    {
      element_id: el.dataset.atomicInput,
      input_type: inputType((event as InputEvent).inputType ?? ''),
    },
    { parentEventId: focus.eventId ?? null }
  );
}

function onChange(event: Event) {
  const el = owner(event.target);
  const target = event.target;
  if (!el) return;
  let value: string | boolean | undefined;
  if (
    target instanceof HTMLInputElement &&
    (target.type === 'checkbox' || target.type === 'radio') &&
    target.dataset.atomicValue === undefined
  )
    value = target.checked;
  else
    value =
      (target instanceof HTMLElement && target.dataset.atomicValue) ||
      (target instanceof HTMLSelectElement
        ? target.selectedOptions[0]?.dataset.atomicValue
        : undefined);
  // Free text has no dictionary value and stays out of analytics.
  if (value === undefined) return;
  captureElementValue(el.dataset.atomicInput!, value, focus?.eventId ?? null);
}

function onInvalid(event: Event) {
  const el = owner(event.target);
  const target = event.target as HTMLInputElement;
  const rule = target?.validity && validationRule(target.validity);
  if (el && rule) captureValidationFailure(el.dataset.atomicInput!, rule);
}

/**
 * For custom controls that do not fire DOM `change`. Omit the parent to link
 * the change to the click that is being handled.
 */
export function captureElementValue(
  elementId: string,
  value: string | boolean,
  parentEventId?: string | null
) {
  return captureAtomic(
    'element_value_changed',
    { element_id: elementId, value },
    { parentEventId }
  );
}

/** For checks the form runs itself, such as two passwords not matching. */
export function captureValidationFailure(
  elementId: string,
  rule: 'empty' | 'format' | 'mismatch' | 'too_long'
) {
  return captureAtomic('element_validation_failed', {
    element_id: elementId,
    rule,
  });
}

let installed = false;

export function observeElementInputs() {
  if (installed) return () => undefined;
  installed = true;
  const options = { capture: true };
  document.addEventListener('focusin', onFocus, options);
  document.addEventListener('focusout', onBlur, options);
  document.addEventListener('input', onInput, options);
  document.addEventListener('change', onChange, options);
  document.addEventListener('invalid', onInvalid, options);
  return () => {
    installed = false;
    focus = undefined;
    document.removeEventListener('focusin', onFocus, options);
    document.removeEventListener('focusout', onBlur, options);
    document.removeEventListener('input', onInput, options);
    document.removeEventListener('change', onChange, options);
    document.removeEventListener('invalid', onInvalid, options);
  };
}

type FieldError = { type?: unknown } | undefined;

/**
 * Reports schema failures of a submitted form, one per field. The element ID
 * is `<page_id>_<field>_input`; only the failed rule is sent, never the value.
 */
export function captureFormInvalid(
  pageId: string,
  errors: Record<string, FieldError>,
  values: Record<string, unknown>,
  parentEventId?: string
) {
  for (const [field, error] of Object.entries(errors)) {
    if (!error) continue;
    const value = values[field];
    const rule =
      value === undefined || value === null || String(value).trim() === ''
        ? 'empty'
        : error.type === 'too_big' || error.type === 'maxLength'
          ? 'too_long'
          : 'format';
    captureAtomic(
      'element_validation_failed',
      { element_id: `${pageId}_${field}_input`, rule },
      { parentEventId: parentEventId ?? null }
    );
  }
}
