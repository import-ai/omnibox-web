import { captureBusiness } from '@/lib/businessEvents';

import { inviteReferralPageEntry } from './pageEntry';

export function referralInteraction(
  button_id: string,
  action: string,
  props: Record<string, string | number | undefined> = {}
) {
  captureBusiness('referral_task_interacted', {
    button_id,
    action,
    entry: inviteReferralPageEntry(
      new URLSearchParams(window.location.search).get('entry')
    ),
    ...props,
  });
}
