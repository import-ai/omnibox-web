import { PostHogCaptureOnViewed } from 'posthog-js/react';

import { IconButton } from '@/components/omnibox/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { buttonExposureId, useWebExposure } from '@/lib/webExposures';

interface IProps {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  disabledLabel?: string;
  iconClassName?: string;
  loading?: boolean;
  disabled?: boolean;
  destructive?: boolean;
  trackName?: string;
  businessEntry?: string;
}

export function ToolbarButton({
  label,
  onClick,
  icon: Icon,
  disabledLabel,
  iconClassName,
  loading,
  disabled = false,
  destructive = false,
  trackName,
  businessEntry,
}: IProps) {
  const unavailable = !!disabledLabel || loading || disabled;

  const exposure = useWebExposure(
    buttonExposureId(businessEntry, 'sidebar_toolbar')
  );
  const control = (
    <IconButton
      data-business-entry={businessEntry}
      data-business-placement="sidebar_toolbar"
      size="xs"
      tone="sidebar"
      destructive={destructive}
      label={disabledLabel || label}
      trackName={trackName}
      onClick={onClick}
      disabled={unavailable}
    >
      {loading ? <Spinner /> : <Icon className={iconClassName ?? 'size-4'} />}
    </IconButton>
  );
  return exposure ? (
    <PostHogCaptureOnViewed {...exposure} className="inline-flex">
      {control}
    </PostHogCaptureOnViewed>
  ) : (
    control
  );
}
