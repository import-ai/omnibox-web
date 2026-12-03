import { configureBehaviorTracking } from '@/lib/behaviorTracking';
import { initProductAnalytics } from '@/lib/productAnalytics';
import { track } from '@/lib/sendTrackEvent';

import { mountApp } from './Bootstrap';

configureBehaviorTracking(
  import.meta.env.VITE_NON_BUTTON_TRACKING_ENABLED !== 'false',
  track
);

initProductAnalytics(
  import.meta.env.VITE_POSTHOG_PROJECT_TOKEN,
  import.meta.env.VITE_POSTHOG_HOST,
  import.meta.env.DEV
);

mountApp(document.getElementById('root')!);

if (import.meta.env.MODE === 'development') {
  console.log({ version: import.meta.env.VITE_APP_VERSION });
}
