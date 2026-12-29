// The event of a failed request, keyed by the error its caller receives.
const events = new WeakMap<object, string>();

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

export function rememberRequestError(error: unknown, eventId?: string) {
  if (eventId && isObject(error)) events.set(error, eventId);
}

/** Returns the ID of the request event behind an error, if there is one. */
export function requestErrorEventId(error: unknown): string | undefined {
  let value = error;
  // Callers may wrap the request error and keep it as the cause.
  for (let depth = 0; depth < 5 && isObject(value); depth++) {
    const id = events.get(value);
    if (id) return id;
    value = (value as { cause?: unknown }).cause;
  }
  return undefined;
}
