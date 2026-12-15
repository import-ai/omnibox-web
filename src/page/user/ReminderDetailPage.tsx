import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import logoSvg from '@/assets/logo.svg';
import Loading from '@/components/loading';
import { setDocumentTitle } from '@/lib/utils';

import {
  fetchReminderDelivery,
  formatOccurrenceTime,
  type ReminderDeliveryDetail,
  type ReminderDetailFailure,
  reminderFailureKind,
} from './reminderDetail';
import WrapperPage from './WrapperPage';

function MessageRow({
  bubble,
  avatarAlt = '',
}: {
  bubble: string;
  avatarAlt?: string;
}) {
  return (
    <div className="flex w-full items-start gap-3">
      <img
        src={logoSvg}
        alt={avatarAlt}
        aria-hidden={avatarAlt ? undefined : true}
        className="size-9 shrink-0"
      />
      <div className="relative min-w-0 flex-1 whitespace-pre-wrap break-words rounded-[5px] bg-reminder-bubble px-3 py-2 text-sm leading-5 text-foreground dark:bg-muted before:absolute before:top-[18px] before:-left-[4.5px] before:-mt-[3px] before:h-0 before:w-0 before:border-t-[3px] before:border-b-[3px] before:border-r-[5.5px] before:border-t-transparent before:border-b-transparent before:border-r-reminder-bubble before:border-solid before:content-[''] dark:before:border-r-muted">
        {bubble}
      </div>
    </div>
  );
}

/**
 * The read-only page a delivered reminder's card opens: a centered time pill
 * above a chat-style message list with the reminder bubble and a fixed reply
 * hint bubble, both with the OmniBox avatar. No input and no reply.
 */
export default function ReminderDetailPage() {
  const { t, i18n } = useTranslation();
  const { token = '' } = useParams();
  const [detail, setDetail] = useState<ReminderDeliveryDetail | null>(null);
  const [failure, setFailure] = useState<ReminderDetailFailure | null>(null);
  const [entryTitle] = useState(() => document.title);
  const [entryLanguage] = useState(() => i18n.language);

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

  useEffect(() => {
    setDocumentTitle(t('reminder_detail.title'));
  }, [t, i18n.language]);

  useEffect(
    () => () => {
      setDocumentTitle(
        i18n.language === entryLanguage ? entryTitle : i18n.t('chat.page_title')
      );
    },
    [entryTitle, entryLanguage, i18n]
  );

  if (!detail && !failure) {
    return (
      <WrapperPage layout="bare">
        <Loading />
      </WrapperPage>
    );
  }

  return (
    <WrapperPage layout="bare">
      <div className="flex min-h-full w-full flex-col pb-6 pl-3 pr-3.5 pt-3.5">
        {failure ? (
          <p className="text-center text-sm text-muted-foreground">
            {t(
              failure === 'not_found'
                ? 'reminder_detail.not_found'
                : 'reminder_detail.open_failed'
            )}
          </p>
        ) : detail ? (
          <>
            <div className="flex justify-center">
              <time
                dateTime={detail.occurrence_at}
                className="inline-flex items-center rounded-[5px] border border-reminder-pill-border bg-background px-[7px] py-[2px] text-xs leading-4 text-muted-foreground dark:border-border"
              >
                {formatOccurrenceTime(
                  detail.occurrence_at,
                  detail.timezone,
                  i18n.language
                )}
              </time>
            </div>
            <div className="mt-3 flex flex-col gap-3.5">
              <MessageRow
                avatarAlt="OmniBox Logo"
                bubble={t('reminder_detail.bubble', { item: detail.item })}
              />
              <MessageRow bubble={t('reminder_detail.reply_hint')} />
            </div>
          </>
        ) : null}
      </div>
    </WrapperPage>
  );
}
