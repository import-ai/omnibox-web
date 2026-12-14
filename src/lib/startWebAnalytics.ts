import { initProductAnalytics } from './productAnalytics';

export function startWebAnalytics() {
  initProductAnalytics(
    import.meta.env.VITE_POSTHOG_PROJECT_TOKEN,
    import.meta.env.VITE_POSTHOG_HOST,
    import.meta.env.DEV
  );
}
