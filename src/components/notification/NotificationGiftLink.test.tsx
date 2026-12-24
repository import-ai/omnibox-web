/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { toast } from 'sonner';

import { http } from '@/lib/request';

import { useNotifications } from './hooks/useNotifications';
import Notification from './index';
import type { NotificationItem } from './types';

const mockFire = jest.fn();
const mockNavigate = jest.fn();

jest.mock('@/hooks/useApp', () => ({
  __esModule: true,
  default: () => ({ fire: mockFire }),
}));
jest.mock('@/lib/chatBridge', () => ({
  resetChatForNamespaceSwitch: jest.fn(),
}));
jest.mock('@/lib/request', () => ({ http: { get: jest.fn() } }));
jest.mock('@/lib/trackButtonClick', () => ({ trackButtonClick: jest.fn() }));
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useParams: () => ({ namespace_id: 'source' }),
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('./hooks/useNotifications', () => ({ useNotifications: jest.fn() }));
jest.mock('./NotificationToolbar', () => ({ NotificationToolbar: () => null }));
jest.mock('./NotificationListItem', () => ({
  NotificationListItem: ({
    item,
    onClick,
  }: {
    item: NotificationItem;
    onClick: (item: NotificationItem) => void;
  }) => <button onClick={() => onClick(item)}>{item.title}</button>,
}));
jest.mock('./NotificationDetailDialog', () => ({
  NotificationDetailDialog: () => null,
}));
jest.mock('./SystemNotificationContent', () => ({
  SystemNotificationContent: ({ content }: { content: string }) => (
    <div>{content}</div>
  ),
}));
jest.mock('@/components/omnibox/Dialog', () => {
  const Wrapper = ({ children }: { children: ReactNode }) => <>{children}</>;
  return {
    Dialog: ({
      open,
      onOpenChange,
      children,
    }: {
      open: boolean;
      onOpenChange: (open: boolean) => void;
      children: ReactNode;
    }) =>
      open && (
        <div>
          {children}
          <button onClick={() => onOpenChange(false)}>Close detail</button>
        </div>
      ),
    DialogClose: Wrapper,
    DialogHeader: Wrapper,
    DialogTitle: Wrapper,
    DialogContent: Wrapper,
  };
});

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function gift(title: string, section: string): NotificationItem {
  return {
    id: title,
    title,
    notification_type: 'entitlement_gift',
    status: 'read',
    readed_at: null,
    tags: [],
    summary: '',
    attrs: {},
    created_at: '2026-12-14T01:00:00Z',
    target: {
      type: 'entitlement_gift',
      namespace_id: title,
      section,
      label: 'View gift',
    },
  };
}

it.each(['success', 'failure'])(
  'ignores a closed gift link when the old permission request returns %s',
  async outcome => {
    const gifts = [gift('A', 'home'), gift('B', 'credits')];
    const fetchNotificationDetail = jest.fn(async (id: string) => ({
      ...gifts.find(item => item.id === id),
      content: id + ' detail',
    }));
    jest.mocked(useNotifications).mockReturnValue({
      items: gifts,
      fetchNotificationDetail,
    } as unknown as ReturnType<typeof useNotifications>);
    let complete!: () => void;
    const request = new Promise<void>((resolve, reject) => {
      complete =
        outcome === 'success'
          ? resolve
          : () => reject(new Error('Unavailable'));
    });
    jest
      .mocked(http.get)
      .mockReset()
      .mockReturnValueOnce(request)
      .mockResolvedValueOnce({});
    jest.clearAllMocks();

    const host = document.createElement('div');
    const root = createRoot(host);
    const onClose = jest.fn();
    const click = (text: string) =>
      act(async () => {
        const button = Array.from(host.querySelectorAll('button')).find(
          button => button.textContent === text
        );
        expect(button).toBeDefined();
        button?.click();
      });
    try {
      await act(async () => root.render(<Notification onClose={onClose} />));
      await click('A');
      await click('View gift');
      await click('Close detail');
      await click('B');
      await act(async () => complete());
      expect(host.textContent).toContain('B detail');
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();

      await click('View gift');
      expect(mockNavigate).toHaveBeenCalledWith('/B/chat', {
        state: { giftUsageSection: 'credits' },
      });
      expect(mockFire).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => root.unmount());
    }
  }
);

it.each([
  ['查看用量', 'source', 'usage'],
  ['查看权益', 'other', 'usage'],
  ['请戳这里', 'source', 'bind_wechat'],
  ['请戳这里', 'other', 'bind_wechat'],
  ['查看权益', 'deleted', 'usage'],
])(
  'opens %s only in the accessible reward space %s',
  async (label, space, action) => {
    const parts =
      label === '查看用量'
        ? [{ text: '猫粮。\n' }, { text: label, action: 'usage' }]
        : [
            { text: '【查看权益】' },
            { text: '请戳这里', action: 'bind_wechat' },
            { text: '。\n' },
            { text: '查看权益', action: 'usage' },
          ];
    const reward = {
      ...gift('reward', ''),
      notification_type: 'activity',
      tags: ['activity_reward'],
      target: { type: 'usage', namespace_id: space },
      attrs: { invite_reward_parts: parts },
      content: parts.map(part => part.text).join(''),
    };
    jest.clearAllMocks();
    jest.mocked(useNotifications).mockReturnValue({
      items: [reward],
      fetchNotificationDetail: async () => reward,
    } as unknown as ReturnType<typeof useNotifications>);
    if (space === 'deleted')
      jest.mocked(http.get).mockRejectedValueOnce(new Error('Unavailable'));
    else jest.mocked(http.get).mockResolvedValueOnce({});
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      await act(async () => root.render(<Notification />));
      await act(async () => host.querySelector('button')!.click());
      const links = Array.from(host.querySelectorAll('button')).filter(
        b => b.textContent === label
      );
      expect(links).toHaveLength(1);
      expect(links[0].classList.contains('no-underline')).toBe(true);
      await act(async () => {
        links[0].click();
        links[0].click();
      });
      expect(http.get).toHaveBeenCalledTimes(1);
      expect(http.get).toHaveBeenCalledWith('/namespaces/' + space + '/me', {
        mute: true,
      });
      if (space === 'deleted') {
        expect(toast.error).toHaveBeenCalled();
        expect(mockNavigate).not.toHaveBeenCalled();
        expect(mockFire).not.toHaveBeenCalled();
        expect(host.contains(links[0])).toBe(true);
      } else if (space === 'source') {
        expect(mockFire).toHaveBeenCalledWith(
          'open_settings',
          action === 'usage'
            ? { tab: 'usage' }
            : {
                tab: 'applications',
                autoAction: { type: 'bind', appId: 'wechat_oa_bot' },
              }
        );
      } else {
        expect(mockNavigate).toHaveBeenCalledWith('/other/chat', {
          state: { inviteRewardAction: action },
        });
      }
    } finally {
      await act(async () => root.unmount());
    }
  }
);
