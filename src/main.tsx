import { configureBehaviorMigration } from '@/lib/behaviorMigration';
import { configureBehaviorTracking } from '@/lib/behaviorTracking';
import { track } from '@/lib/sendTrackEvent';
import { startWebAnalytics } from '@/lib/startWebAnalytics';

import { mountApp } from './Bootstrap';

configureBehaviorMigration(
  Number(import.meta.env.VITE_POSTHOG_MIGRATION_PERCENT),
  import.meta.env.VITE_CLIENT_VERSION || import.meta.env.VITE_APP_VERSION,
  import.meta.env.VITE_CLIENT_BUILD || import.meta.env.VITE_APP_VERSION
);
configureBehaviorTracking(
  import.meta.env.VITE_NON_BUTTON_TRACKING_ENABLED !== 'false',
  track,
  import.meta.env.VITE_POSTHOG_MIGRATION_LEGACY_ENABLED !== 'false'
);

startWebAnalytics();

mountApp(document.getElementById('root')!);

if (import.meta.env.MODE === 'development') {
  console.log({ version: import.meta.env.VITE_APP_VERSION });
}
