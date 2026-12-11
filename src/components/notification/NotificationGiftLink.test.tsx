/** @jest-environment jsdom */

import { act } from 'react';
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
jest.mock('./SystemNotificationDetailDialog', () => ({
  SystemNotificationDetailDialog: ({
    detail,
    onGiftTarget,
    onOpenChange,
    open,
  }: {
    detail: { title: string };
    onGiftTarget: () => void;
    onOpenChange: (open: boolean) => void;
    open: boolean;
  }) =>
    open && (
      <div>
        <span>{detail.title} detail</span>
        <button onClick={onGiftTarget}>View gift</button>
        <button onClick={() => onOpenChange(false)}>Close detail</button>
      </div>
    ),
}));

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
    created_at: '',
    target: { type: 'entitlement_gift', namespace_id: title, section },
  };
}

it.each(['success', 'failure'])(
  'ignores a closed gift link when the old permission request returns %s',
  async outcome => {
    const gifts = [gift('A', 'home'), gift('B', 'credits')];
    const fetchNotificationDetail = jest.fn(async (id: string) => ({
      ...gifts.find(item => item.id === id),
      content: '',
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
