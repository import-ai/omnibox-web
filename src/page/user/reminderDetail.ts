import { http } from '@/lib/request';

export interface ReminderDeliveryDetail {
  item: string;
  occurrence_at: string;
  timezone: string;
}

export type ReminderDetailFailure = 'not_found' | 'open_failed';

/**
 * The delivery snapshot is read-only and needs the recipient's session. A
 * stale credential must show the page's error, not navigate to the login
 * page, so the call skips the global auth redirect and toast.
 */
export function fetchReminderDelivery(
  token: string
): Promise<ReminderDeliveryDetail> {
  return http.get(
    `/wechat-oa/reminders/deliveries/${encodeURIComponent(token)}`,
    { skipAuthRedirect: true, mute: true }
  );
}

export function reminderFailureKind(error: unknown): ReminderDetailFailure {
  const status = (error as { response?: { status?: unknown } })?.response
    ?.status;
  return status === 404 || status === 403 ? 'not_found' : 'open_failed';
}

/** Localized date and time (`YYYY年M月D日 HH:MM` / `Mon D, YYYY HH:MM`) in the delivery snapshot's timezone. */
export function formatOccurrenceTime(
  occurrenceAt: string,
  timeZone: string,
  language: string
): string {
  const instant = new Date(occurrenceAt);
  if (Number.isNaN(instant.getTime())) return '';
  const zh = language.toLowerCase().startsWith('zh');
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: zh ? 'numeric' : 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find(part => part.type === type)?.value ?? '';
    const year = value('year');
    const month = value('month');
    const day = value('day');
    const hour = value('hour');
    const minute = value('minute');
    return zh
      ? `${year}年${month}月${day}日 ${hour}:${minute}`
      : `${month} ${day}, ${year} ${hour}:${minute}`;
  } catch {
    return '';
  }
}
