import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import logoSvg from '@/assets/logo.svg';
import { Spinner } from '@/components/ui/Spinner';

import {
  fetchReminderDelivery,
  formatOccurrenceTime,
  type ReminderDeliveryDetail,
  type ReminderDetailFailure,
  reminderFailureKind,
} from './reminderDetail';
import WrapperPage from './WrapperPage';

/**
 * The read-only page a delivered reminder's card opens. One logo bubble with
 * the full content and the occurrence time; no input and no reply. The message
 * sits at the top of the page rather than vertically centered.
 */
export default function ReminderDetailPage() {
  const { t } = useTranslation();
  const { token = '' } = useParams();
  const [detail, setDetail] = useState<ReminderDeliveryDetail | null>(null);
  const [failure, setFailure] = useState<ReminderDetailFailure | null>(null);

  useEffect(() => {
    let active = true;
    fetchReminderDelivery(token)
      .then(result => {
        if (active) setDetail(result);
      })
      .catch(error => {
        if (active) setFailure(reminderFailureKind(error));
      });
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <WrapperPage
      useCard={false}
      showLogo={false}
      showToggles={false}
      contentAlign="start"
    >
      {failure ? (
        <p className="text-center text-sm text-muted-foreground">
          {t(
            failure === 'not_found'
              ? 'reminder_detail.not_found'
              : 'reminder_detail.open_failed'
          )}
        </p>
      ) : detail ? (
        <div className="flex w-full items-start gap-3">
          <img src={logoSvg} alt="OmniBox Logo" className="size-12 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            <div className="whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-background px-4 py-3 text-sm text-foreground shadow-sm">
              {t('reminder_detail.bubble', { item: detail.item })}
            </div>
            <p className="text-xs text-muted-foreground">
              {formatOccurrenceTime(detail.occurrence_at, detail.timezone)}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex justify-center">
          <Spinner className="size-6 text-muted-foreground" />
        </div>
      )}
    </WrapperPage>
  );
}
