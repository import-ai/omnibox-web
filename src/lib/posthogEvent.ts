export const POSTHOG_EVENT_HEADER = 'x-posthog-event-id';

export function posthogEventHeaders(id?: string) {
  if (id) return { [POSTHOG_EVENT_HEADER]: id };
}
