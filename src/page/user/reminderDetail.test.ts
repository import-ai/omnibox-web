import { http } from '@/lib/request';

import {
  fetchReminderDelivery,
  formatOccurrenceTime,
  reminderFailureKind,
} from './reminderDetail';

jest.mock('@/lib/request', () => ({ http: { get: jest.fn() } }));

describe('reminderDetail', () => {
  it('formats the occurrence in the delivery snapshot timezone', () => {
    expect(
      formatOccurrenceTime('2026-12-03T00:00:00Z', 'Asia/Shanghai', 'zh')
    ).toBe('2026年12月3日 08:00');
    expect(
      formatOccurrenceTime('2026-08-24T09:38:00Z', 'Asia/Shanghai', 'zh-CN')
    ).toBe('2026年8月24日 17:38');
    expect(
      formatOccurrenceTime('2026-12-03T00:00:00Z', 'Asia/Shanghai', 'en')
    ).toBe('Dec 3, 2026 08:00');
    expect(
      formatOccurrenceTime('2026-12-03T00:00:00Z', 'America/New_York', 'zh')
    ).toBe('2026年12月2日 19:00');
    expect(
      formatOccurrenceTime('2026-12-03T00:00:00Z', 'America/New_York', 'en')
    ).toBe('Dec 2, 2026 19:00');
    expect(
      formatOccurrenceTime('2026-12-03T16:00:00Z', 'Asia/Shanghai', 'zh')
    ).toBe('2026年12月4日 00:00');
    expect(formatOccurrenceTime('not a date', 'Asia/Shanghai', 'zh')).toBe('');
    expect(formatOccurrenceTime('2026-12-03T00:00:00Z', 'Bad/Zone', 'zh')).toBe(
      ''
    );
  });

  it('separates a missing/forbidden reminder from an auth failure', () => {
    expect(reminderFailureKind({ response: { status: 404 } })).toBe(
      'not_found'
    );
    expect(reminderFailureKind({ response: { status: 403 } })).toBe(
      'not_found'
    );
    expect(reminderFailureKind({ response: { status: 401 } })).toBe(
      'open_failed'
    );
    expect(reminderFailureKind(new Error('network'))).toBe('open_failed');
  });

  it('fetches the snapshot without the global auth redirect or toast', async () => {
    jest.mocked(http.get).mockResolvedValue({ item: '取快递' });
    await fetchReminderDelivery('a'.repeat(32));
    expect(http.get).toHaveBeenCalledWith(
      `/wechat-oa/reminders/deliveries/${'a'.repeat(32)}`,
      { skipAuthRedirect: true, mute: true }
    );
  });
});
