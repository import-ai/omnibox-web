import { configureBehaviorTracking } from '@/lib/behaviorTracking';
import { captureMiniProgramLaunch } from '@/lib/miniProgram';
import { track } from '@/lib/sendTrackEvent';
import { startWebAnalytics } from '@/lib/startWebAnalytics';

import { onRouteChange } from './App';
import { mountApp } from './Bootstrap';

captureMiniProgramLaunch();

configureBehaviorTracking(
  import.meta.env.VITE_NON_BUTTON_TRACKING_ENABLED !== 'false',
  track
);

startWebAnalytics();
onRouteChange(startWebAnalytics);

mountApp(document.getElementById('root')!);

if (import.meta.env.MODE === 'development') {
  console.log({ version: import.meta.env.VITE_APP_VERSION });
}
