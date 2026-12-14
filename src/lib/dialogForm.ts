import type { BaseSyntheticEvent } from 'react';
import type {
  FieldValues,
  SubmitHandler,
  UseFormHandleSubmit,
} from 'react-hook-form';

import {
  captureButtonRequestContext,
  trackProductAction,
} from './buttonInteraction';

// React Hook Form completes validation after the native submit event.
export function dialogFormSubmit<T extends FieldValues>(
  action: string,
  validate: UseFormHandleSubmit<T>,
  submit: SubmitHandler<T>
) {
  return (event: BaseSyntheticEvent) => {
    trackProductAction('product:' + action);
    const withTrace = captureButtonRequestContext();
    return validate((values, submittedEvent) =>
      withTrace(() => submit(values, submittedEvent))
    )(event);
  };
}
