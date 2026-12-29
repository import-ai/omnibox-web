/** @jest-environment jsdom */
import { http } from '@/lib/request';
import {
  activateNewcomerGift,
  fetchInviteOverview,
  type InviteTask,
  registerInviteReferral,
} from '@/service/inviteReferral';

import {
  checkInviteTasks,
  overviewUpdated,
  watchInviteActions,
} from './settlement';
import { creditExamples, taskState } from './taskState';

jest.mock('@/lib/request', () => ({
  http: { get: jest.fn(), post: jest.fn() },
}));
const get = jest.mocked(http.get);
const task: InviteTask = {
  task_code: 'file_uploaded',
  action: 'upload_file',
  title: 'Upload',
  status: 'pending',
  reward_text: '500',
};
const tasks = { remaining_days: 7, expires_at: '', items: [task] };
afterEach(() => {
  jest.resetAllMocks();
  localStorage.clear();
});
test('registration and overview both declare v2, preserving cancellation', async () => {
  const signal = new AbortController().signal;
  await registerInviteReferral('123456', 'manual');
  await fetchInviteOverview(signal);
  const headers = { 'X-Invite-Tasks-Version': '2' };
  expect(http.post).toHaveBeenCalledWith(
    '/invite-referral/register',
    { invite_code: '123456', source: 'manual' },
    expect.objectContaining({ mute: true, headers, skipAuthRedirect: true })
  );
  expect(get).toHaveBeenCalledWith('/invite-referral/overview', {
    headers,
    mute: true,
    signal,
  });
});
test.each(['locked', 'granting', 'pending', 'completed'] as const)(
  'trust server %s even without a phone row',
  status => {
    expect(
      taskState({ ...tasks, campaign_version: 2 }, { ...task, status })
    ).toBe(status);
  }
);
test('legacy tasks derive lock from phone', () => {
  expect(taskState(tasks, task)).toBe('locked');
  expect(
    taskState(
      {
        ...tasks,
        items: [{ ...task, task_code: 'phone_bound', status: 'completed' }],
      },
      task
    )
  ).toBe('pending');
});
test.each([
  [500, '100', '1,250', '448', '4.48'],
  [600, '120', '1,500', '537', '5.37'],
  [1000, '200', '2,500', '896', '8.96'],
  [301, '60', '752', '269', '2.69'],
] as const)('examples for %i', (amount, minutes, pages, words, millions) => {
  expect(creditExamples(amount)).toMatchObject({
    minutes,
    pages,
    words,
    millions,
  });
});
test.each([undefined, NaN, 0, -1, 1.5, Infinity])('invalid reward %s', value =>
  expect(creditExamples(value)).toBeNull()
);
test('coalesces a burst and discards a response after account changes', async () => {
  localStorage.setItem('uid', 'a');
  const stop = watchInviteActions('a');
  const listener = jest.fn();
  window.addEventListener(overviewUpdated, listener);
  try {
    get.mockResolvedValue({});
    checkInviteTasks('b');
    expect(get).not.toHaveBeenCalled();
    for (let i = 0; i < 4; i++) checkInviteTasks('a');
    expect(get).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(get).toHaveBeenCalledTimes(2);
    localStorage.setItem('uid', 'b');
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);
  } finally {
    stop();
    window.removeEventListener(overviewUpdated, listener);
  }
});
test('failed refresh does not block retries; cleanup detaches listener', async () => {
  localStorage.setItem('uid', 'a');
  const stop = watchInviteActions('a');
  get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({});
  checkInviteTasks('a');
  await Promise.resolve();
  checkInviteTasks('a');
  stop();
  checkInviteTasks('a');
  expect(get).toHaveBeenCalledTimes(2);
});

test('gift activation is commercial only and bound to the signup account', async () => {
  localStorage.setItem('uid', 'user');
  get
    .mockResolvedValueOnce({ commercial: false })
    .mockResolvedValueOnce({ commercial: true });
  await activateNewcomerGift('user');
  expect(http.post).not.toHaveBeenCalled();
  await activateNewcomerGift('user');
  expect(http.post).toHaveBeenCalledWith(
    '/invite-referral/activate',
    { user_id: 'user' },
    expect.objectContaining({
      headers: { 'X-Invite-Tasks-Version': '2' },
      mute: true,
      skipAuthRedirect: true,
    })
  );
});
