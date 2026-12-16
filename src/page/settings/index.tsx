import { VisuallyHidden } from 'radix-ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { rewardSettings } from '@/components/notification/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import useApp from '@/hooks/useApp';
import { useBehaviorSurface } from '@/lib/behaviorTracking';

import SettingWrapper from './SettingWrapper';

interface OpenSettingsPayload {
  tab?: string;
  usageSection?: 'basic' | 'premium' | 'credits';
  focusReturnTarget?: HTMLElement;
  autoAction?:
    | {
        type: 'bind';
        appId: string;
      }
    | {
        type: 'bind_phone';
      };
}

// Dialog component with event listener (always mounted)
export default function Setting() {
  const { t } = useTranslation();
  const app = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const { namespace_id: namespaceId } = useParams();
  const [open, setOpen] = useState(false);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  useBehaviorSurface({ scope: 'surface', target: 'settings', active: open });
  const [usageSection, setUsageSection] =
    useState<OpenSettingsPayload['usageSection']>();
  const [initialTab, setInitialTab] = useState<string | undefined>();
  const [autoAction, setAutoAction] =
    useState<OpenSettingsPayload['autoAction']>();

  const openSettings = useCallback((payload: OpenSettingsPayload) => {
    const focusTarget = payload.focusReturnTarget ?? document.activeElement;
    restoreFocusRef.current =
      focusTarget instanceof HTMLElement && focusTarget !== document.body
        ? focusTarget
        : null;
    setInitialTab(payload.tab);
    setUsageSection(payload.usageSection);
    setAutoAction(payload.autoAction);
    setOpen(true);
  }, []);

  useEffect(() => app.on('open_settings', openSettings), [app, openSettings]);

  useEffect(() => {
    if (location.state?.agentKeys) {
      openSettings({ tab: 'apikey' });
      navigate(location.pathname, { replace: true, state: null });
      return;
    }
    const section = location.state?.giftUsageSection;
    const action = location.state?.inviteRewardAction;
    if (action === 'usage' || action === 'bind_wechat') {
      openSettings(rewardSettings(action));
    } else if (
      section === 'basic' ||
      section === 'premium' ||
      section === 'credits'
    ) {
      openSettings({ tab: 'usage', usageSection: section });
    } else {
      return;
    }
    navigate(
      {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
      },
      {
        replace: true,
        state: {
          ...location.state,
          giftUsageSection: undefined,
          inviteRewardAction: undefined,
        },
      }
    );
  }, [location, navigate, openSettings]);

  const closeSettings = () => {
    setOpen(false);
    setInitialTab(undefined);
    setUsageSection(undefined);
    setAutoAction(undefined);
    app.fire('close_settings');
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (newOpen) {
      setOpen(true);
      return;
    }
    closeSettings();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        data-business-target="settings"
        data-product-dialog="workspace_settings_dialog"
        data-dialog-params={JSON.stringify({
          initial_tab: initialTab ?? 'profile',
        })}
        outsideCloseTrackName="settings_overlay_close"
        outsideCloseTarget="settings"
        onCloseAutoFocus={event => {
          const restoreFocusTarget = restoreFocusRef.current;
          if (restoreFocusTarget?.isConnected) {
            event.preventDefault();
            queueMicrotask(() => {
              if (restoreFocusTarget.isConnected) {
                restoreFocusTarget.focus({ preventScroll: true });
              }
            });
          }
        }}
        className="flex h-[85vh] max-h-[517px] w-[90vw] max-w-[858px] sm:max-w-[858px] flex-col gap-0 overflow-hidden rounded-[12px]! border-0 p-0 sm:h-[80vh] sm:w-[85vw] lg:h-[517px] lg:w-[858px] [&>button]:hidden"
      >
        <VisuallyHidden.Root>
          <DialogHeader>
            <DialogTitle>{t('setting.title')}</DialogTitle>
            <DialogDescription></DialogDescription>
          </DialogHeader>
        </VisuallyHidden.Root>
        <SettingWrapper
          key={namespaceId}
          open={open}
          initialTab={initialTab}
          usageSection={usageSection}
          autoAction={autoAction}
          onClose={closeSettings}
        />
      </DialogContent>
    </Dialog>
  );
}
