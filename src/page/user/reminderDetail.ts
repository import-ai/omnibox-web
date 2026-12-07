import { http } from '@/lib/request';

export interface ReminderDeliveryDetail {
  item: string;
  occurrence_at: string;
  timezone: string;
  channel: 'text' | 'card' | null;
  sent_at: string | null;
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

/** `yyyy-MM-dd HH:mm:ss` in the delivery snapshot's timezone. */
export function formatOccurrenceTime(
  occurrenceAt: string,
  timeZone: string
): string {
  const instant = new Date(occurrenceAt);
  if (Number.isNaN(instant.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find(part => part.type === type)?.value ?? '';
    return `${value('year')}-${value('month')}-${value('day')} ${value(
      'hour'
    )}:${value('minute')}:${value('second')}`;
  } catch {
    return '';
  }
}
