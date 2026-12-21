/** @jest-environment jsdom */
import posthog from 'posthog-js';

import {
  captureElementValue,
  captureFormInvalid,
  captureValidationFailure,
  inputType,
  observeElementInputs,
  validationRule,
} from './inputAnalytics';
import { capturePageView } from './pageViews';

let next = 0;
jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(() => ({ uuid: `uuid-${++next}` })),
}));
const capture = posthog.capture as jest.Mock;
const events = () => capture.mock.calls.map(([event, props]) => [event, props]);

let stop: () => void;
beforeEach(() => {
  capturePageView('chat_home_page', {}, location.pathname);
  next = 0;
  capture.mockClear();
  stop = observeElementInputs();
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
});

it('records focus and the first input of each focus, never the text', () => {
  document.body.innerHTML =
    '<textarea data-atomic-input="conversation_ai_input"></textarea><input id="plain">';
  const area = document.querySelector('textarea')!;
  area.focus();
  area.value = 'secret';
  area.dispatchEvent(
    new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' })
  );
  area.dispatchEvent(
    new InputEvent('input', { bubbles: true, inputType: 'insertText' })
  );
  document.getElementById('plain')!.focus();
  area.focus();
  area.dispatchEvent(
    new InputEvent('input', {
      bubbles: true,
      inputType: 'deleteContentBackward',
    })
  );
  expect(events()).toEqual([
    [
      'element_focused',
      {
        element_id: 'conversation_ai_input',
        page_id: 'chat_home_page',
        page_name: '对话首页',
      },
    ],
    [
      'element_input_started',
      expect.objectContaining({
        input_type: 'paste',
        parent_event_id: 'uuid-1',
      }),
    ],
    ['element_focused', expect.anything()],
    [
      'element_input_started',
      expect.objectContaining({
        input_type: 'delete',
        parent_event_id: 'uuid-3',
      }),
    ],
  ]);
  expect(JSON.stringify(events())).not.toContain('secret');
});

it('records dictionary values and native validation failures', () => {
  document.body.innerHTML = `
    <form data-atomic-input="settings_form">
      <input type="checkbox" id="c">
      <select id="s"><option data-atomic-value="dark">Dark</option></select>
      <input type="text" id="t">
      <input type="email" id="e" required>
    </form>`;
  document.getElementById('c')!.click();
  document
    .getElementById('s')!
    .dispatchEvent(new Event('change', { bubbles: true }));
  document
    .getElementById('t')!
    .dispatchEvent(new Event('change', { bubbles: true }));
  (document.getElementById('e') as HTMLInputElement).checkValidity();
  captureValidationFailure('profile_password_input', 'mismatch');
  expect(
    events().map(([event, props]) => [event, props.value ?? props.rule])
  ).toEqual([
    ['element_value_changed', true],
    ['element_value_changed', 'dark'],
    ['element_validation_failed', 'empty'],
    ['element_validation_failed', 'mismatch'],
  ]);
});

it('maps input and validity types', () => {
  expect(inputType('insertCompositionText')).toBe('type');
  expect(inputType('insertFromDrop')).toBe('paste');
  expect(validationRule({ patternMismatch: true } as ValidityState)).toBe(
    'format'
  );
  expect(validationRule({ tooLong: true } as ValidityState)).toBe('too_long');
  expect(validationRule({} as ValidityState)).toBeUndefined();
});

it('reports each failed form field with its rule and the submit click', () => {
  captureFormInvalid(
    'login_page',
    {
      email: { type: 'too_small' },
      password: { type: 'too_small' },
      phone: { type: 'too_big' },
      code: undefined,
    },
    { email: ' ', password: 'short', phone: '1'.repeat(30) },
    'submit-click'
  );
  captureElementValue('settings_font_select', 'serif');
  expect(events()).toEqual([
    [
      'element_validation_failed',
      expect.objectContaining({
        element_id: 'login_page_email_input',
        rule: 'empty',
        parent_event_id: 'submit-click',
      }),
    ],
    [
      'element_validation_failed',
      expect.objectContaining({
        element_id: 'login_page_password_input',
        rule: 'format',
      }),
    ],
    [
      'element_validation_failed',
      expect.objectContaining({
        element_id: 'login_page_phone_input',
        rule: 'too_long',
      }),
    ],
    [
      'element_value_changed',
      expect.objectContaining({
        element_id: 'settings_font_select',
        value: 'serif',
      }),
    ],
  ]);
  expect(JSON.stringify(events())).not.toContain('short');
});
