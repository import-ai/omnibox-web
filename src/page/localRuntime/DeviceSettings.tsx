import { format } from 'date-fns';
import { Trash } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import { IconButton } from '@/components/omnibox/IconButton';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/tooltip';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Separator } from '@/components/ui/Separator';
import { Spinner } from '@/components/ui/Spinner';
import { http } from '@/lib/request';
import { getRelatedTime } from '@/lib/time';
import { trackButtonClick } from '@/lib/trackButtonClick';

import DeviceIdentity from './DeviceIdentity';
import ExecutionList from './ExecutionList';
import RenameDevice from './RenameDevice';
import { LocalDevice, useCurrentDeviceId, useLocalDevices } from './runtime';

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center rounded-lg border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
      {children}
    </span>
  );
}

function DeviceCard({
  device,
  refresh,
  devices,
  isCurrent,
}: {
  device: LocalDevice;
  refresh: () => void;
  devices: LocalDevice[];
  isCurrent: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [removing, setRemoving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const remove = async () => {
    setRemoving(true);
    try {
      await http.delete(`/local-devices/${device.id}`);
      refresh();
    } finally {
      setRemoving(false);
    }
  };
  const platform = t(`local_runtime.platform.${device.platform}`, {
    defaultValue: device.platform,
  });
  const state = !device.online
    ? 'offline'
    : device.paused
      ? 'paused'
      : 'online';
  return (
    <div className="flex flex-col gap-4 rounded-md border border-border p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="group flex min-w-0 items-center gap-1">
          <span className="truncate text-sm font-semibold text-foreground">
            {device.name}
          </span>
          <RenameDevice device={device} devices={devices} refresh={refresh} />
          {isCurrent && <Chip>{t('local_runtime.this_device')}</Chip>}
        </div>
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <IconButton
            trackName="local_runtime_device_remove"
            size="sm"
            tone="sidebar"
            label={t('local_runtime.remove.label')}
            destructive
            onClick={() => setConfirmOpen(true)}
          >
            <Trash />
          </IconButton>
          <AlertDialogContent
            data-product-dialog="runtime_device_remove_dialog"
            data-dialog-params={JSON.stringify({ device_id: device.id })}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t('local_runtime.remove.confirm.title')}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t('local_runtime.remove.confirm.description')}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel asChild>
                <Button
                  trackName="local_runtime_device_cancel"
                  variant="outline"
                >
                  {t('cancel')}
                </Button>
              </AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={removing}
                onClick={() => {
                  trackButtonClick('local_runtime_device_confirm');
                  void remove();
                }}
              >
                {removing && <Spinner className="mr-2" />}
                {t('local_runtime.remove.confirm.button')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <div className="flex flex-wrap gap-1">
        <Chip>{platform}</Chip>
        <Chip>{t(`local_runtime.${state}`)}</Chip>
        <Chip>{t(`local_runtime.policy.${device.command_policy}`)}</Chip>
      </div>
      <DeviceIdentity device={device} />
      <div className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">
          {t('local_runtime.last_seen')}
        </span>
        {device.last_seen_at ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="w-fit text-sm font-semibold text-foreground">
                {getRelatedTime(new Date(device.last_seen_at), i18n)}
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">
              {format(new Date(device.last_seen_at), 'yyyy-MM-dd HH:mm:ss')}
            </TooltipContent>
          </Tooltip>
        ) : (
          <span className="text-sm font-semibold text-foreground">
            {t('local_runtime.never_seen')}
          </span>
        )}
      </div>
    </div>
  );
}

export default function DeviceSettings() {
  const { t } = useTranslation();
  const { devices, error, refresh } = useLocalDevices();
  const currentDeviceId = useCurrentDeviceId();
  if (!devices && !error) {
    return (
      <div className="flex size-full items-center justify-center">
        <Spinner className="size-6 text-muted-foreground" />
      </div>
    );
  }
  // Revoked devices can never reconnect, so only active ones are listed.
  const active = (devices ?? [])
    .filter(device => !device.revoked_at)
    .sort(
      (a, b) =>
        Number(b.id === currentDeviceId) - Number(a.id === currentDeviceId)
    );
  return (
    <TooltipProvider>
      <div className="flex flex-col">
        <div className="flex flex-col gap-2.5">
          <h3 className="text-base font-semibold text-foreground">
            {t('local_runtime.title')}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t('local_runtime.description')}
          </p>
        </div>
        <Separator className="my-6" />
        {error && (
          <p role="alert" className="mb-4 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-col gap-4">
          {active.length === 0 ? (
            <div className="rounded-md border border-border p-6 text-center">
              <p className="text-sm text-muted-foreground">
                {t('local_runtime.no_devices')}
              </p>
            </div>
          ) : (
            active.map(device => (
              <DeviceCard
                key={device.id}
                device={device}
                devices={active}
                isCurrent={device.id === currentDeviceId}
                refresh={refresh}
              />
            ))
          )}
        </div>
        <Separator className="my-6" />
        <ExecutionList devices={devices ?? []} />
      </div>
    </TooltipProvider>
  );
}
