import { VisuallyHidden } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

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
  namespaceId?: string;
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
  const [open, setOpen] = useState(false);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  useBehaviorSurface({ scope: 'surface', target: 'settings', active: open });
  const [usageTarget, setUsageTarget] = useState<
    Pick<OpenSettingsPayload, 'namespaceId' | 'usageSection'>
  >({});
  const [initialTab, setInitialTab] = useState<string | undefined>();
  const [autoAction, setAutoAction] =
    useState<OpenSettingsPayload['autoAction']>();

  useEffect(() => {
    return app.on('open_settings', (payload: OpenSettingsPayload) => {
      const focusTarget = payload.focusReturnTarget ?? document.activeElement;
      restoreFocusRef.current =
        focusTarget instanceof HTMLElement && focusTarget !== document.body
          ? focusTarget
          : null;
      setInitialTab(payload.tab);
      setUsageTarget({
        namespaceId: payload.namespaceId,
        usageSection: payload.usageSection,
      });
      setAutoAction(payload.autoAction);
      setOpen(true);
    });
  }, [app]);

  const closeSettings = () => {
    setOpen(false);
    setInitialTab(undefined);
    setUsageTarget({});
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
          open={open}
          initialTab={initialTab}
          {...usageTarget}
          autoAction={autoAction}
          onClose={closeSettings}
        />
      </DialogContent>
    </Dialog>
  );
}
