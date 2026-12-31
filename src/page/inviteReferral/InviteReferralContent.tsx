import { ChevronLeft } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';

import { Button } from '@/components/Button';
import { SidebarTriggerButton } from '@/components/SidebarTriggerButton';
import { useSidebar } from '@/components/ui/Sidebar';
import { Skeleton } from '@/components/ui/Skeleton';
import useApp from '@/hooks/useApp';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { navigateToResource } from '@/page/resource/resourceNavigation';
import {
  type GuideRequest,
  useGuideDismissal,
  useUploadGuide,
} from '@/page/sidebar/uploadGuide';
import {
  fetchInviteOverview,
  type InviteOverview,
  type InviteTask,
} from '@/service/inviteReferral';

import { InviteActivityPanel } from './InviteActivityPanel';
import { InvitePhoneBindingDialog } from './InvitePhoneBindingDialog';
import { InviteRecordsPanel } from './InviteRecordsPanel';
import { InviteShareDialog } from './InviteShareDialog';
import {
  InviteTaskBindDialogs,
  type InviteWechatAppId,
} from './InviteTaskBindDialogs';
import {
  clearInvitePhoneBinding,
  hasInvitePhoneBinding,
  isActivationEntry,
} from './registration';
import { overviewUpdated, publishOverview } from './settlement';
import { trackInviteReferralPageView } from './tracking';
import { useInviteSinglePage } from './useInviteSinglePage';

export function InviteReferralContent() {
  const { t } = useTranslation();
  const app = useApp();
  const isMobile = useInviteSinglePage();
  const {
    open: sidebarOpen,
    setOpen,
    isMobile: drawer,
    openMobile,
    setOpenMobile,
  } = useSidebar();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { namespace_id: namespaceId = '' } = useParams();
  const [overview, setOverview] = useState<InviteOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [shareOpen, setShareOpen] = useState(false);
  const [taskPhoneOpen, setTaskPhoneOpen] = useState(false);
  const [wechatSession, setWechatSession] = useState(0);
  const [wechatAppId, setWechatAppId] =
    useState<InviteWechatAppId>('wechat_oa_bot');
  const wechatBindActiveRef = useRef(false);
  const [phoneBindingOpen, setPhoneBindingOpen] = useState(() =>
    hasInvitePhoneBinding()
  );

  const ownBroadcast = useRef<InviteOverview | null>(null);
  const request = useRef<AbortController | null>(null);
  const binding = useRef<{ queued: boolean } | null>(null);
  const load = useCallback(async function refresh(
    bound = false
  ): Promise<void> {
    // Finish the binding read and its notification before one trailing refresh.
    if (!bound && binding.current) {
      binding.current.queued = true;
      return;
    }
    if (bound) binding.current = { queued: false };
    const uid = localStorage.getItem('uid');
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const active = () =>
      !controller.signal.aborted && uid === localStorage.getItem('uid');
    try {
      const data = await fetchInviteOverview(controller.signal);
      if (!active()) return;
      setOverview(data);

      if (bound) {
        ownBroadcast.current = data;
        publishOverview(data);
        ownBroadcast.current = null;
      }
    } catch {
      // Keep the last successful snapshot on a background refresh failure.
    } finally {
      if (active()) setLoading(false);
      if (bound && request.current === controller) {
        const queued = binding.current?.queued;
        binding.current = null;
        if (queued && active()) void refresh();
      }
    }
  }, []);
  useEffect(() => {
    const update = (event: Event) => {
      // Background snapshots can predate a binding. Only apply fresh page reads.
      if (
        (event as CustomEvent<InviteOverview>).detail !== ownBroadcast.current
      )
        void load();
    };
    const resume = () => {
      if (!document.hidden) void load();
    };
    window.addEventListener(overviewUpdated, update);
    document.addEventListener('visibilitychange', resume);
    return () => {
      request.current?.abort();
      window.removeEventListener(overviewUpdated, update);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [load]);
  const granting = overview?.newcomer_tasks?.items.some(
    task => task.status === 'granting'
  );
  useEffect(() => {
    if (!granting) return;
    const timers = [3000, 10000, 30000].map(delay =>
      window.setTimeout(() => {
        if (!document.hidden) void load();
      }, delay)
    );
    return () => timers.forEach(id => window.clearTimeout(id));
  }, [granting, load]);

  const dismissPhoneBinding = () => {
    clearInvitePhoneBinding();
    setPhoneBindingOpen(false);
  };

  useEffect(() => {
    void load();
  }, [load]);

  const trackedPageView = useRef(false);
  useEffect(() => {
    if (trackedPageView.current) return;
    trackedPageView.current = true;
    trackInviteReferralPageView(searchParams.get('entry'));
  }, [searchParams]);

  useEffect(() => {
    return app.on('close_settings', () => {
      void load();
    });
  }, [app, load]);

  useEffect(
    () => () => useUploadGuide.getState().dismiss(),
    [namespaceId, location.key]
  );
  useGuideDismissal();
  const sidebarVisible = drawer ? openMobile : sidebarOpen;
  useEffect(() => {
    if (!sidebarVisible) useUploadGuide.getState().dismiss();
  }, [sidebarVisible]);

  const runTask = (task: InviteTask, request?: GuideRequest) => {
    if (task.status !== 'pending') return;
    if (task.action === 'upload_file') {
      if (!request) return;
      if (drawer) setOpenMobile(true);
      else if (!sidebarOpen) setOpen(true);
      useUploadGuide.getState().start(namespaceId, request);
      return;
    }
    if (task.action === 'phone_binding') {
      setTaskPhoneOpen(true);
      return;
    }
    if (
      task.action === 'wechat_oa_binding' ||
      task.action === 'wechat_assistant_binding'
    ) {
      if (wechatBindActiveRef.current) return;
      wechatBindActiveRef.current = true;
      setWechatAppId(
        task.action === 'wechat_oa_binding' ? 'wechat_oa_bot' : 'wechat_bot'
      );
      setWechatSession(session => session + 1);
      return;
    }
    if (task.action === 'home') {
      navigateToResource(
        navigate,
        `/${namespaceId}/chat`,
        task.task_code === 'conversation_completed'
          ? { state: { focusInviteComposer: true } }
          : {}
      );
    }
  };

  const showRecords = isMobile && searchParams.get('view') === 'records';
  const activationEntry = isActivationEntry(searchParams.get('entry'));

  const goHome = () => {
    navigate(namespaceId ? `/${namespaceId}/chat` : '/', { replace: true });
  };

  const openRecords = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('view', 'records');
    setSearchParams(nextParams, {
      state: { ...location.state, fromInviteActivity: true },
    });
  };

  const closeRecords = () => {
    if (location.state?.fromInviteActivity) {
      navigate(-1);
      return;
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('view');
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {isMobile ? (
        <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-border px-3 dark:border-border">
          <div className="flex min-w-0 items-center">
            {showRecords ? (
              <button
                type="button"
                data-product-button="back"
                aria-label={t('login.back')}
                className="flex size-11 items-center justify-center rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={event => {
                  trackButtonClick('invite_referral_page_navigate');
                  const handleClick = closeRecords;
                  if (typeof handleClick === 'function') {
                    (handleClick as (value?: typeof event) => void)(event);
                  }
                }}
              >
                <ChevronLeft className="size-5" />
              </button>
            ) : activationEntry ? (
              <button
                type="button"
                data-product-button="back"
                aria-label={t('login.back')}
                className="flex size-11 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={event => {
                  trackButtonClick('invite_referral_page_navigate');
                  const handleClick = goHome;
                  if (typeof handleClick === 'function') {
                    (handleClick as (value?: typeof event) => void)(event);
                  }
                }}
              >
                <ChevronLeft className="size-5" />
              </button>
            ) : (
              <SidebarTriggerButton collapse />
            )}
          </div>
          <h1 className="text-center text-[17px] font-medium">
            {t(
              showRecords
                ? 'inviteReferral.records.subtitle'
                : 'inviteReferral.title'
            )}
          </h1>
          <div className="flex min-w-0 justify-end">
            {!showRecords && (
              <button
                type="button"
                data-product-button="records"
                className="flex min-h-11 items-end pb-1 text-xs font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={event => {
                  trackButtonClick('invite_referral_page_select');
                  const handleClick = openRecords;
                  if (typeof handleClick === 'function') {
                    (handleClick as (value?: typeof event) => void)(event);
                  }
                }}
              >
                {t('inviteReferral.records.subtitle')}
              </button>
            )}
          </div>
        </header>
      ) : (
        <header className="flex h-12 min-w-0 shrink-0 items-center gap-2 border-b border-border dark:border-border">
          <div className="flex min-w-0 flex-1 items-center gap-1 px-3 sm:gap-2">
            <SidebarTriggerButton collapse />
            {activationEntry ? (
              <button
                type="button"
                data-product-button="back"
                aria-label={t('login.back')}
                className="flex size-8 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={event => {
                  trackButtonClick('invite_referral_page_navigate');
                  const handleClick = goHome;
                  if (typeof handleClick === 'function') {
                    (handleClick as (value?: typeof event) => void)(event);
                  }
                }}
              >
                <ChevronLeft className="size-5" />
              </button>
            ) : null}
            <div className={sidebarOpen ? 'min-w-0 ml-2' : 'min-w-0'}>
              <h1 className="pl-2 text-sm font-medium">
                {t('inviteReferral.title')}
              </h1>
            </div>
          </div>
        </header>
      )}

      {loading ? (
        <div className="flex flex-1 gap-4 p-6">
          <Skeleton className="h-full w-full bg-muted md:w-[400px]" />
          <Skeleton className="hidden h-full flex-1 bg-muted md:block" />
        </div>
      ) : !overview ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8">
          <p className="text-center text-sm text-muted-foreground">
            {t('inviteReferral.loadFailed')}
          </p>
          <Button
            trackName="invite_referral_page_retry"
            type="button"
            variant="outline"
            onClick={() => void load()}
          >
            {t('inviteReferral.common.retry')}
          </Button>
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-1 overflow-hidden">
          <div
            className={
              showRecords
                ? 'hidden'
                : `flex h-full min-h-0 shrink-0 flex-col overflow-hidden ${isMobile ? 'mx-auto w-full max-w-[680px]' : 'w-[400px]'}`
            }
          >
            <InviteActivityPanel
              overview={overview}
              onInvite={() => setShareOpen(true)}
              onTask={runTask}
              wechatBinding={wechatSession > 0}
            />
          </div>
          {!isMobile && <div className="mt-[11px] w-px shrink-0 bg-border" />}
          {!isMobile || showRecords ? (
            <InviteRecordsPanel
              standalone={isMobile}
              invitedCount={overview.stats.qualified_invitee_count}
            />
          ) : null}
        </div>
      )}

      {overview ? (
        <InviteShareDialog
          inviteCode={overview.invite_code}
          inviteUrl={overview.invite_url}
          open={shareOpen}
          onOpenChange={setShareOpen}
        />
      ) : null}
      <InviteTaskBindDialogs
        namespaceId={namespaceId}
        phoneOpen={taskPhoneOpen}
        onPhoneOpenChange={setTaskPhoneOpen}
        wechatSession={wechatSession}
        wechatAppId={wechatAppId}
        onWechatClose={() => {
          wechatBindActiveRef.current = false;
          setWechatSession(0);
        }}
        onBound={() => {
          void load(true);
        }}
      />
      <InvitePhoneBindingDialog
        open={phoneBindingOpen}
        onBound={() => load(true)}
        onOpenChange={open => {
          if (open) {
            setPhoneBindingOpen(true);
            return;
          }
          dismissPhoneBinding();
        }}
      />
    </div>
  );
}
