/** @jest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import {
  fetchInviteOverview,
  type InviteOverview,
  type InviteTask,
} from '@/service/inviteReferral';

import { InviteReferralContent } from './InviteReferralContent';
import { overviewUpdated, publishOverview } from './settlement';

jest.mock('@/service/inviteReferral', () => ({
  fetchInviteOverview: jest.fn(),
}));
jest.mock('react-router-dom', () => ({
  useLocation: () => ({}),
  useNavigate: () => jest.fn(),
  useParams: () => ({}),
  useSearchParams: () => [new URLSearchParams()],
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/hooks/useApp', () => () => ({ on: () => undefined }));
jest.mock('@/components/ui/Sidebar', () => ({ useSidebar: () => ({}) }));
jest.mock('@/components/SidebarTriggerButton', () => ({
  SidebarTriggerButton: () => null,
}));
jest.mock('@/const', () => ({}));
jest.mock('@/lib/openFilePicker', () => ({}));
jest.mock('@/lib/trackButtonClick', () => ({}));
jest.mock('@/page/chat/home/usePrivateUpload', () => ({
  usePrivateUpload: () => ({}),
}));
jest.mock('@/page/resource/resourceNavigation', () => ({}));
jest.mock('./useInviteSinglePage', () => ({
  useInviteSinglePage: () => false,
}));
jest.mock('./registration', () => ({
  hasInvitePhoneBinding: () => false,
  isActivationEntry: () => false,
}));
jest.mock('./tracking', () => ({ trackInviteReferralPageView: jest.fn() }));
jest.mock('./businessEvents', () => ({ referralInteraction: jest.fn() }));
jest.mock('./InviteRecordsPanel', () => ({ InviteRecordsPanel: () => null }));
jest.mock('./InviteShareDialog', () => ({ InviteShareDialog: () => null }));
jest.mock('./InviteTaskBindDialogs', () => ({
  InviteTaskBindDialogs: () => null,
}));

jest.mock('@/components/omnibox/Dialog', () => ({ Dialog: () => null }));
jest.mock('./InvitePhoneBindingDialog', () => ({
  InvitePhoneBindingDialog: ({ onBound }: { onBound: () => void }) => (
    <button id="bind" onClick={onBound} />
  ),
}));

function snapshot(status: InviteTask['status']): InviteOverview {
  return {
    invite_code: 'test',
    invite_url: null,
    stats: { qualified_invitee_count: 0, received_reward_days: 0 },
    reward_rules: [],
    notes: [],
    newcomer_tasks: {
      campaign_version: 2,
      remaining_days: 7,
      expires_at: '',
      items: [
        {
          title: 'Upload',
          task_code: 'file_uploaded',
          status,
          action: status === 'pending' ? 'upload_file' : null,
          reward_text: '500',
        },
      ],
    },
  };
}
const fetchOverview = jest.mocked(fetchInviteOverview);
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  root = createRoot(host);
  fetchOverview.mockReset();
});
afterEach(() => act(() => root.unmount()));
const task = () =>
  host.querySelector<HTMLButtonElement>(
    '[data-business-target="referral_task"]'
  )!;
test.each(['locked', 'completed', 'granting'] as const)(
  '%s remains disabled but hit-testable for exposure',
  async status => {
    fetchOverview.mockResolvedValue(snapshot(status));
    await act(async () => root.render(<InviteReferralContent />));
    expect(task().disabled).toBe(true);
    expect(task().classList.contains('disabled:pointer-events-auto')).toBe(
      true
    );
    expect(task().classList.contains('disabled:pointer-events-none')).toBe(
      false
    );
  }
);
test('binding notifies unread observers once; a late background snapshot cannot undo it', async () => {
  const locked = snapshot('locked');
  fetchOverview
    .mockResolvedValueOnce(locked)
    .mockResolvedValue(snapshot('pending'));
  await act(async () => root.render(<InviteReferralContent />));
  const listener = jest.fn();
  window.addEventListener(overviewUpdated, listener);
  try {
    await act(async () =>
      host.querySelector<HTMLButtonElement>('#bind')!.click()
    );
    expect(listener).toHaveBeenCalledTimes(1);
    expect(fetchOverview).toHaveBeenCalledTimes(2);
    await act(async () => publishOverview(locked));
    expect(task().dataset.taskStatus).toBe('pending');
    expect(fetchOverview).toHaveBeenCalledTimes(3);
  } finally {
    window.removeEventListener(overviewUpdated, listener);
  }
});
jest.mock('./InviteNote', () => ({ InviteNote: () => null }));

test.each(['success', 'failure'])(
  'binding finishes before one queued refresh: %s',
  async outcome => {
    const locked = snapshot('locked');
    const unlocked = snapshot('pending');
    let resolveBinding!: (value: InviteOverview) => void;
    const binding = new Promise<InviteOverview>(resolve => {
      resolveBinding = resolve;
    });
    fetchOverview.mockResolvedValueOnce(locked).mockReturnValueOnce(binding);
    if (outcome === 'success')
      fetchOverview.mockResolvedValueOnce(snapshot('completed'));
    else fetchOverview.mockRejectedValueOnce(new Error('offline'));
    await act(async () => root.render(<InviteReferralContent />));
    act(() => host.querySelector<HTMLButtonElement>('#bind')!.click());
    act(() => {
      publishOverview(locked);
      publishOverview(locked);
    });
    expect(fetchOverview.mock.calls[1][0]?.aborted).toBe(false);
    expect(fetchOverview).toHaveBeenCalledTimes(2);
    const listener = jest.fn();
    window.addEventListener(overviewUpdated, listener);
    try {
      await act(async () => resolveBinding(unlocked));
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0].detail).toBe(unlocked);
      expect(fetchOverview).toHaveBeenCalledTimes(3);
      expect(task().dataset.taskStatus).toBe(
        outcome === 'success' ? 'completed' : 'pending'
      );
    } finally {
      window.removeEventListener(overviewUpdated, listener);
    }
  }
);

test.each([true, false])(
  'only an organic OA credit reward has a help button (gift=%s)',
  async gift => {
    const data = snapshot('pending');
    const tasks = data.newcomer_tasks!;
    tasks.audience = gift ? 'activation' : 'invitee';
    tasks.items = [
      {
        title: 'OA',
        task_code: 'wechat_oa_followed',
        status: 'pending',
        action: 'wechat_oa_binding',
        reward_text: gift ? '100' : '31 days',
        reward_credits: gift ? 100 : undefined,
      },
    ];
    fetchOverview.mockResolvedValue(data);
    await act(async () => root.render(<InviteReferralContent />));
    expect(host.textContent).toContain(
      gift ? 'inviteReferral.tasks.giftTitle' : 'inviteReferral.tasks.title'
    );
    expect(task().disabled).toBe(false);
    expect(task().dataset.taskModule).toBe(gift ? 'gift' : 'tasks');
    expect(
      host.querySelectorAll('[data-product-button="credits_help"]')
    ).toHaveLength(gift ? 1 : 0);
  }
);
