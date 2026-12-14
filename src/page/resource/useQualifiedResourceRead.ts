import posthog from 'posthog-js';
import { type RefObject, useEffect } from 'react';
import { v4 as uuidv4 } from 'uuid';

import { captureBusiness } from '@/lib/businessEvents';
import { currentPageResourceId, currentProductPage } from '@/lib/pageViews';

const thresholdMs = 10_000;
const dayMs = 24 * 60 * 60 * 1000;
const shanghaiOffsetMs = 8 * 60 * 60 * 1000;

// A loading transition can remount the reader without creating a new pageview.
let visit:
  | {
      pageviewId: string;
      resourceId: string;
      day: number;
      duration: number;
      reported: boolean;
    }
  | undefined;

function bodyVisible(element: HTMLElement | null) {
  if (
    !element ||
    document.visibilityState !== 'visible' ||
    !document.hasFocus()
  )
    return false;
  const rect = element.getBoundingClientRect();
  const left = Math.max(0, rect.left);
  const top = Math.max(0, rect.top);
  const right = Math.min(innerWidth, rect.right);
  const bottom = Math.min(innerHeight, rect.bottom);
  return (
    right > left &&
    bottom > top &&
    element.contains(
      document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
    )
  );
}

export function useQualifiedResourceRead(
  body: RefObject<HTMLElement | null>,
  resourceId: string,
  resourceType?: string
) {
  useEffect(() => {
    if (!resourceType || !posthog.__loaded) return;
    let activeSince: number | undefined;
    let timer: number;
    function update(pausing = false) {
      window.clearTimeout(timer);
      if (
        currentProductPage() !== 'resource_detail_page' ||
        currentPageResourceId() !== resourceId
      ) {
        activeSince = undefined;
        return;
      }
      const pageviewId = posthog.getPageViewId();
      if (!pageviewId) return;
      const now = performance.now();
      const localTime = Date.now() + shanghaiOffsetMs;
      const day = Math.floor(localTime / dayMs);
      const timeToday = localTime % dayMs;
      if (
        !visit ||
        visit.pageviewId !== pageviewId ||
        visit.resourceId !== resourceId
      ) {
        visit = { pageviewId, resourceId, day, duration: 0, reported: false };
        activeSince = undefined;
      }
      if (visit.day !== day) {
        visit.day = day;
        visit.duration = 0;
        visit.reported = false;
        if (activeSince !== undefined)
          activeSince = Math.max(activeSince, now - timeToday);
      }
      const visible = !pausing && !visit.reported && bodyVisible(body.current);
      if (activeSince !== undefined && (visible || pausing)) {
        visit.duration += now - activeSince;
        if (Math.floor(visit.duration) > thresholdMs) {
          visit.reported = true;
          captureBusiness('resource_read_qualified', {
            resource_id: resourceId,
            resource_type: resourceType,
            active_duration_ms: Math.floor(visit.duration),
            action_id: uuidv4(),
            business_date: new Date(localTime).toISOString().slice(0, 10),
          });
        }
      }
      activeSince = visible && !visit.reported ? now : undefined;
      if (!pausing) {
        const delay = visit.reported
          ? dayMs - timeToday
          : Math.min(
              1000,
              activeSince === undefined
                ? 1000
                : Math.ceil(thresholdMs + 1 - visit.duration),
              dayMs - timeToday
            );
        timer = window.setTimeout(update, delay);
      }
    }
    const pause = () => update(true);
    const resume = () => update();
    const visibilityChanged = () => (document.hidden ? pause() : resume());
    update();
    window.addEventListener('focus', resume);
    window.addEventListener('blur', pause);
    window.addEventListener('pageshow', resume);
    window.addEventListener('pagehide', pause);
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      pause();
      window.removeEventListener('focus', resume);
      window.removeEventListener('blur', pause);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('pagehide', pause);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [body, resourceId, resourceType]);
}
