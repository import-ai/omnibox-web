import type { NotificationDetail, NotificationItem } from './types';
import {
  inviteRewardParts,
  isCampaignRewardNotification,
  mergeNotificationDetail,
} from './utils';

describe('mergeNotificationDetail', () => {
  it('keeps the system type from the selected list item', () => {
    const detail = {
      notification_type: 'activity',
    } as NotificationDetail;
    const item = {
      notification_type: 'system',
    } as NotificationItem;

    expect(mergeNotificationDetail(detail, item).notification_type).toBe(
      'system'
    );
  });
});

describe('isCampaignRewardNotification', () => {
  it('does not change the detail renderer for unrelated activity notices', () => {
    expect(
      isCampaignRewardNotification({
        notification_type: 'activity',
        tags: ['marketing'],
      })
    ).toBe(false);
    expect(
      isCampaignRewardNotification({ notification_type: 'activity', tags: [] })
    ).toBe(false);
  });

  it('treats an activity reward like a changelog detail', () => {
    expect(
      isCampaignRewardNotification({
        notification_type: 'activity',
        tags: ['activity_reward'],
      })
    ).toBe(true);
    expect(
      isCampaignRewardNotification({
        notification_type: 'system',
        tags: ['changelog'],
      })
    ).toBe(false);
  });
});

describe('invite reward compatibility', () => {
  const detail = {
    notification_type: 'activity',
    tags: ['activity_reward'],
    target: { type: 'usage', namespace_id: 'space-a' },
    content: '查看用量',
  } as NotificationDetail;
  it.each([
    { attrs: {} },
    {
      attrs: {
        invite_reward_parts: [{ text: '查看用量', action: 'external' }],
      },
    },
    { attrs: { invite_reward_parts: [{ text: 'other', action: 'usage' }] } },
    {
      attrs: { invite_reward_parts: [{ text: '查看用量', action: 'usage' }] },
      tags: ['marketing'],
    },
  ])(
    'keeps the original renderer for historical or unrelated content %#',
    overrides => {
      expect(inviteRewardParts({ ...detail, ...overrides })).toBeNull();
    }
  );
});
