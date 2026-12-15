import { format } from 'date-fns';
import { ChevronLeft, ChevronUp, Clock, Tags } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';

import {
  getNotificationTagLabel,
  NotificationTagIcon,
} from './NotificationTag';
import { SystemNotificationContent } from './SystemNotificationContent';
import type { NotificationDetail } from './types';
import {
  inviteRewardParts,
  notificationDialogContentClassName,
  type RewardAction,
} from './utils';

const MAX_VISIBLE_TAGS = 3;

interface SystemNotificationDetailDialogProps {
  detail: NotificationDetail | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRewardTarget?: (action: RewardAction) => void;
  onGiftTarget?: () => void;
}

export function SystemNotificationDetailDialog({
  detail,
  open,
  onOpenChange,
  onGiftTarget,
  onRewardTarget,
}: SystemNotificationDetailDialogProps) {
  const { t } = useTranslation();
  const [isTagsExpanded, setIsTagsExpanded] = useState(false);
  const rewardParts = inviteRewardParts(detail);
  const tags = detail?.tags ?? [];
  const visibleTags = isTagsExpanded ? tags : tags.slice(0, MAX_VISIBLE_TAGS);
  const hiddenTagCount = Math.max(tags.length - MAX_VISIBLE_TAGS, 0);

  useEffect(() => {
    setIsTagsExpanded(false);
  }, [detail?.id, open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-product-dialog="system_notification_detail_dialog"
        data-dialog-params={JSON.stringify({ notification_id: detail?.id })}
        outsideCloseTrackName="notification_overlay_close"
        outsideCloseTarget="system"
        className={cn(
          notificationDialogContentClassName,
          '[&>button]:right-6 [&>button]:top-5 [&>button]:inline-flex [&>button]:size-8 [&>button]:items-center [&>button]:justify-center'
        )}
      >
        <DialogHeader className="min-w-0 border-b border-border pb-4 pr-8 text-left">
          <div className="flex min-w-0 items-center gap-3">
            <DialogClose asChild>
              <button
                onClick={() => trackButtonClick('notification_detail_navigate')}
                type="button"
                aria-label={t('notification_modal.back')}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronLeft className="size-6" />
              </button>
            </DialogClose>
            <DialogTitle className="min-w-0 truncate text-left text-2xl font-semibold leading-8 text-foreground">
              {detail?.title}
            </DialogTitle>
          </div>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto pt-4 pr-1">
          {detail ? (
            <>
              <div className="mb-5 space-y-3 text-sm text-muted-foreground">
                <div className="flex min-w-0 items-center gap-3">
                  <Tags className="size-4 shrink-0" />
                  <span className="shrink-0">
                    {t('notification_modal.notification_type')}
                  </span>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {visibleTags.map(tag => (
                      <span
                        key={tag}
                        className="inline-flex max-w-40 items-center gap-1 truncate rounded-md border border-border px-2 py-1 text-xs text-muted-foreground"
                      >
                        <NotificationTagIcon item={detail} tag={tag} />
                        <span className="truncate">
                          {getNotificationTagLabel(tag, t)}
                        </span>
                      </span>
                    ))}
                    {hiddenTagCount > 0 ? (
                      <button
                        type="button"
                        aria-expanded={isTagsExpanded}
                        aria-label={t(
                          isTagsExpanded
                            ? 'notification_modal.collapse_tags'
                            : 'notification_modal.expand_tags'
                        )}
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-background text-xs text-muted-foreground transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={event => {
                          trackButtonClick('notification_tag_toggle');
                          const handleClick = () =>
                            setIsTagsExpanded(value => !value);
                          if (typeof handleClick === 'function') {
                            (handleClick as (value?: typeof event) => void)(
                              event
                            );
                          }
                        }}
                      >
                        {isTagsExpanded ? (
                          <ChevronUp className="size-4" />
                        ) : (
                          `+${hiddenTagCount}`
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Clock className="size-4 shrink-0" />
                  <span>{t('notification_modal.created_at')}</span>
                  <time dateTime={detail.created_at}>
                    {format(new Date(detail.created_at), 'yyyy-MM-dd HH:mm:ss')}
                  </time>
                </div>
              </div>
              {rewardParts ? (
                <p className="whitespace-pre-wrap break-words text-sm text-foreground">
                  {rewardParts.map(({ text, action }, index) =>
                    action ? (
                      <button
                        key={index}
                        type="button"
                        className="text-blue-600 no-underline dark:text-blue-400"
                        onClick={() => onRewardTarget?.(action)}
                      >
                        {text}
                      </button>
                    ) : (
                      text
                    )
                  )}
                </p>
              ) : detail.notification_type === 'entitlement_gift' ? (
                <div className="space-y-3 text-sm text-foreground">
                  <p className="whitespace-pre-wrap break-words">
                    {detail.content}
                  </p>
                  {detail.target?.type === 'entitlement_gift' &&
                    detail.target.label && (
                      <button
                        type="button"
                        className="text-blue-600 hover:underline dark:text-blue-400"
                        onClick={onGiftTarget}
                      >
                        {detail.target.label}
                      </button>
                    )}
                </div>
              ) : (
                <SystemNotificationContent
                  active={open}
                  content={detail.content}
                />
              )}
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
