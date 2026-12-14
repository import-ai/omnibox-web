import {
  type UIEvent,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import useApp from '@/hooks/useApp';
import { trackProductLink } from '@/lib/buttonInteraction';
import { resetChatForNamespaceSwitch } from '@/lib/chatBridge';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';

import { useNotifications } from './hooks/useNotifications';
import { NotificationDetailDialog } from './NotificationDetailDialog';
import { NotificationEmptyState } from './NotificationEmptyState';
import { NotificationListItem } from './NotificationListItem';
import { NotificationToolbar } from './NotificationToolbar';
import { SystemNotificationDetailDialog } from './SystemNotificationDetailDialog';
import type {
  NotificationDetail,
  NotificationFilter,
  NotificationItem,
} from './types';
import {
  isCampaignRewardNotification,
  mergeNotificationDetail,
  type RewardAction,
  rewardSettings,
} from './utils';

function Notification({ onClose }: { onClose?: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const app = useApp();
  const params = useParams();
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [detail, setDetail] = useState<NotificationDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const detailRequest = useRef(0);
  const namespaceId = params.namespace_id || '';

  useLayoutEffect(() => {
    return () => {
      detailRequest.current += 1;
    };
  }, [namespaceId]);

  const {
    items,
    loading,
    refreshing,
    loadingMore,
    fetchNotificationDetail,
    loadMore,
    refresh,
    markNotificationRead,
    clearUnread,
    clearingUnread,
    unreadCount,
    hasMore,
  } = useNotifications(filter);

  const labels: Record<NotificationFilter, string> = {
    all: t('notification_modal.all'),
    unread: t('notification_modal.unread'),
  };

  const emptyLabel = t('notification_modal.empty');

  const handleScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const target = event.currentTarget;
      const distanceToBottom =
        target.scrollHeight - target.scrollTop - target.clientHeight;

      if (distanceToBottom <= 40) {
        loadMore();
      }
    },
    [loadMore]
  );

  function handleDetailOpenChange(open: boolean) {
    if (!open) detailRequest.current += 1;
    setDetailOpen(open);
  }

  // Handle notification click behavior based on the configured action type.
  const handleOpenDetail = useCallback(
    async (item: NotificationItem) => {
      const requestId = ++detailRequest.current;
      const shouldMarkRead = item.status === 'unread';
      const { url } = item?.target || {};
      const source = item?.target?.type;

      if (source === 'link' && url)
        trackProductLink(
          'notification_center_dialog_open_notification',
          url,
          item.id
        );
      trackButtonClick('notification_item_open', { id: item.id });
      if (source === 'link' && url) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }

      if (shouldMarkRead) {
        await markNotificationRead(item);
      }

      if (requestId !== detailRequest.current) return;

      switch (source) {
        case 'resource': {
          const resourceId = item.target?.resource_id;

          if (namespaceId && resourceId) {
            onClose?.();
            navigate(`/${namespaceId}/${resourceId}`);
          }

          return;
        }
        case 'link':
          if (url) {
            return;
          }
          break;
        default:
          break;
      }

      const notificationDetail = await fetchNotificationDetail(item.id);
      if (requestId !== detailRequest.current) return;

      setDetail({
        ...mergeNotificationDetail(notificationDetail, item),
        status:
          shouldMarkRead && notificationDetail.status === 'unread'
            ? 'read'
            : notificationDetail.status,
        readed_at:
          shouldMarkRead && !notificationDetail.readed_at
            ? new Date().toISOString()
            : notificationDetail.readed_at,
      });
      setDetailOpen(true);
    },
    [
      fetchNotificationDetail,
      markNotificationRead,
      namespaceId,
      navigate,
      onClose,
    ]
  );

  const pendingTarget = useRef<number | null>(null);
  const openTarget = async (action?: RewardAction) => {
    const target = detail?.target;
    if (!target?.namespace_id) return;
    const { namespace_id: targetSpace, section } = target;
    if (action) {
      if (target.type !== 'usage') return;
    } else if (
      target.type !== 'entitlement_gift' ||
      (section !== 'home' &&
        section !== 'basic' &&
        section !== 'premium' &&
        section !== 'credits')
    ) {
      return;
    }

    const requestId = detailRequest.current;
    if (pendingTarget.current === requestId) return;
    pendingTarget.current = requestId;
    try {
      await http.get('/namespaces/' + encodeURIComponent(targetSpace) + '/me', {
        mute: true,
      });
    } catch {
      if (requestId === detailRequest.current) {
        toast.error(t('notification_modal.gift_space_unavailable'));
      }
      return;
    } finally {
      if (pendingTarget.current === requestId) pendingTarget.current = null;
    }
    if (requestId !== detailRequest.current) return;
    handleDetailOpenChange(false);
    const targetHome = '/' + encodeURIComponent(targetSpace) + '/chat';
    if (namespaceId && targetSpace !== namespaceId) {
      resetChatForNamespaceSwitch(namespaceId);
    }
    onClose?.();
    if (action) {
      if (targetSpace === namespaceId)
        app.fire('open_settings', rewardSettings(action));
      else navigate(targetHome, { state: { inviteRewardAction: action } });
    } else if (section === 'home') {
      navigate(targetHome);
    } else if (targetSpace === namespaceId) {
      app.fire('open_settings', { tab: 'usage', usageSection: section });
    } else {
      navigate(targetHome, { state: { giftUsageSection: section } });
    }
  };

  return (
    <div className="mt-2 flex h-full min-h-0 w-full flex-col bg-popover">
      <div className="flex h-full min-h-0 flex-col">
        <NotificationToolbar
          unreadCount={unreadCount}
          clearingUnread={clearingUnread}
          filter={filter}
          onChange={setFilter}
          labels={labels}
          refreshing={refreshing}
          onRefresh={refresh}
          onMarkAllRead={clearUnread}
        />

        {items.length > 0 ? (
          <div
            className="-mr-4 flex-1 overflow-y-auto scrollbar-thin [scrollbar-color:#e5e7eb_transparent] hover:[scrollbar-color:#d1d5db_transparent] dark:[scrollbar-color:#4b5563_transparent] dark:hover:[scrollbar-color:#6b7280_transparent]"
            onScroll={handleScroll}
          >
            <div className="space-y-2 pr-4">
              {items.map(item => (
                <NotificationListItem
                  key={item.id}
                  item={item}
                  onClick={handleOpenDetail}
                />
              ))}
              {loadingMore ? (
                <div className="py-3 text-center text-sm text-muted-foreground">
                  {t('notification_modal.loading_more')}
                </div>
              ) : null}
              {!loading && !loadingMore && !hasMore ? (
                <div className="py-3 text-center text-sm text-muted-foreground">
                  {t('notification_modal.no_more')}
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mt-2 flex-1 pr-4">
            {loading ? null : <NotificationEmptyState label={emptyLabel} />}
          </div>
        )}
      </div>

      {detail?.notification_type === 'system' ||
      detail?.notification_type === 'entitlement_gift' ||
      (detail && isCampaignRewardNotification(detail)) ? (
        <SystemNotificationDetailDialog
          detail={detail}
          onGiftTarget={() => void openTarget()}
          onRewardTarget={action => void openTarget(action)}
          open={detailOpen}
          onOpenChange={handleDetailOpenChange}
        />
      ) : (
        <NotificationDetailDialog
          detail={detail}
          open={detailOpen}
          onOpenChange={handleDetailOpenChange}
        />
      )}
    </div>
  );
}

export default Notification;
