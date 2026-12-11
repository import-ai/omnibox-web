import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import { captureBusiness } from './businessEvents';
import { type ElementId, elementProperties } from './elementViewed';
import { currentProductPage } from './pageViews';

type HoverCardId = Extract<
  ElementId,
  'citation_hover_card' | 'mention_hover_card' | 'message_index_hover_card'
>;
type Props = Record<string, string | undefined>;

let view: string | undefined;
const seen = new Set<string>();

/**
 * Records a hover card that has opened. Within one pageview, each card counts
 * once per target, so hovering the same target again is not a new exposure.
 */
export function captureHoverCardViewed(
  elementId: HoverCardId,
  target: string,
  props: Props
) {
  if (!posthog.__loaded || !currentProductPage()) return;
  const pageview = posthog.getPageViewId();
  if (!pageview) return;
  if (pageview !== view) {
    view = pageview;
    seen.clear();
  }
  const key = elementId + ':' + target;
  if (seen.has(key)) return;
  seen.add(key);
  captureBusiness('$element_viewed', {
    ...elementProperties(elementId),
    ...props,
    exposure_id: uuid(),
    $pageview_id: pageview,
  });
}

export function messageIdOf(element: Element | null) {
  return element?.closest('[id^="message-"]')?.id.slice(8) || undefined;
}
