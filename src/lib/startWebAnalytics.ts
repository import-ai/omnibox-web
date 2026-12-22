import { leaveProductForCaptcha } from './pageViews';
import { initProductAnalytics, isCaptchaUtilityPage } from './productAnalytics';

let started = false;
export function startWebAnalytics() {
  if (isCaptchaUtilityPage()) {
    leaveProductForCaptcha();
    return;
  }
  if (started) return;
  started = true;
  initProductAnalytics(
    import.meta.env.VITE_POSTHOG_PROJECT_TOKEN,
    import.meta.env.VITE_POSTHOG_HOST,
    import.meta.env.DEV
  );
}
