import { capturePageView } from '@/lib/pageViews';
import { startWebAnalytics } from '@/lib/startWebAnalytics';

startWebAnalytics();
capturePageView('not_found_page', {}, window.location.pathname);
