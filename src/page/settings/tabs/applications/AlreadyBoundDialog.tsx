import { useTranslation } from 'react-i18next';

import logoUrl from '@/assets/logo.svg';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/omnibox/Dialog';

import { getQrCodeUrl } from './getQrCodeUrl';
import { useQrCode } from './useQrCode';

interface AlreadyBoundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appId: string;
}

export function AlreadyBoundDialog({
  open,
  onOpenChange,
  appId,
}: AlreadyBoundDialogProps) {
  const { t } = useTranslation();

  const qrCodeUrl = getQrCodeUrl(appId);
  const platformName = t(`applications.app_names.${appId}`, {
    defaultValue: appId,
  });
  const qrCodeDataUrl = useQrCode(qrCodeUrl, open);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-business-target="application_binding"
        data-business-app={appId}
        data-product-dialog="app_already_bound_dialog"
        data-dialog-params={JSON.stringify({
          app_id: appId,
          entry: location.pathname.includes('/invite-referral')
            ? 'referral'
            : 'settings',
        })}
        outsideCloseTrackName="settings_overlay_close"
        outsideCloseTarget="binding"
        closeTrackProps={{ app_id: appId, action: 'already_bound' }}
        className="w-[90%] max-h-[90svh] overflow-y-auto rounded-md max-w-md sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{t('applications.already_bound.title')}</DialogTitle>
          <DialogDescription>
            {t(
              qrCodeUrl
                ? 'applications.already_bound.description'
                : 'applications.already_bound.description_no_qr',
              { platform_name: platformName }
            )}
          </DialogDescription>
        </DialogHeader>

        {qrCodeUrl ? (
          <div className="flex flex-col items-center space-y-4 py-4">
            {qrCodeDataUrl ? (
              <div className="relative">
                <img
                  src={qrCodeDataUrl}
                  alt="Bot QR Code"
                  className="size-48 rounded-lg border border-border"
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <img
                    src={logoUrl}
                    alt="OmniBox Logo"
                    className="size-12 rounded-lg bg-white p-1 shadow-xs"
                  />
                </div>
              </div>
            ) : (
              <div className="flex size-48 items-center justify-center rounded-lg border border-border">
                <div className="text-center text-muted-foreground">
                  {t('loading')}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
