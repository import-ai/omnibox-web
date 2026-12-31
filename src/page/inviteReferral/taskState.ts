import type { InviteOverview, InviteTask } from '@/service/inviteReferral';

export function taskState(
  tasks: NonNullable<InviteOverview['newcomer_tasks']>,
  task: InviteTask
) {
  if (
    !tasks.campaign_version &&
    task.status === 'pending' &&
    task.task_code !== 'phone_bound' &&
    !tasks.items.some(
      item => item.task_code === 'phone_bound' && item.status === 'completed'
    )
  )
    return 'locked';
  return task.status;
}

export function creditExamples(amount?: number) {
  if (!amount || !Number.isSafeInteger(amount) || amount <= 0) return null;
  const words = Math.floor((amount * 896) / 1000);
  return {
    amount: amount.toLocaleString('en-US'),
    minutes: Math.floor(amount / 5).toLocaleString('en-US'),
    pages: Math.floor(amount * 2.5).toLocaleString('en-US'),
    words: words.toLocaleString('en-US'),
    millions: (words / 100).toLocaleString('en-US'),
  };
}
