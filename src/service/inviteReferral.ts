import { captureBusiness } from '@/lib/businessEvents';
import { http } from '@/lib/request';

export type InviteSource = 'manual' | 'link' | 'qr_code';
export type InviteTaskCode =
  | 'phone_bound'
  | 'file_conversation_completed'
  | 'wechat_assistant_bound'
  | 'wechat_oa_followed';

export interface InviteRegistrationResult {
  is_invited_new_user: true;
  requires_phone_binding: boolean;
  task_expires_at: string;
}

export interface InviteTask {
  task_code: InviteTaskCode;
  title: string;
  reward_text: string;
  status: 'completed' | 'pending';
  action:
    | 'phone_binding'
    | 'home'
    | 'wechat_assistant_binding'
    | 'wechat_oa_binding'
    | null;
}

export interface InviteRewardRule {
  task_code: InviteTaskCode;
  task_text: string;
  reward_text: string;
}

export interface InviteOverview {
  invite_code: string;
  invite_url: string | null;
  stats: {
    received_reward_days: number;
    qualified_invitee_count: number;
  };
  newcomer_tasks: {
    expires_at: string;
    remaining_days: number;
    items: InviteTask[];
    /** Omitted by backends that only know invited users. */
    audience?: 'invitee' | 'activation';
  } | null;
  reward_rules: InviteRewardRule[];
  notes: string[];
}

export interface InviteRecord {
  id: string;
  invitee: {
    display_name: string;
    avatar_url: string | null;
  };
  task_code: InviteTaskCode;
  task_text: string;
  completed_at: string;
  reward_text: string;
  grant_status: 'granted';
}

export interface InviteRecordsPage {
  items: InviteRecord[];
  offset: number;
  limit: number;
  total: number;
}

export function validateInviteCode(inviteCode: string) {
  return http.post<{ valid: boolean }>(
    '/invite-referral/invite-code/validate',
    { invite_code: inviteCode },
    { mute: true, headers: { 'X-Registration-Invite-Version': '1' } }
  );
}

export function registerInviteReferral(
  inviteCode: string,
  source: InviteSource
) {
  return http.post<InviteRegistrationResult | null>(
    '/invite-referral/register',
    {
      invite_code: inviteCode,
      source,
    },
    { mute: true }
  );
}

export function fetchInviteOverview(signal?: AbortSignal) {
  return http.get<InviteOverview>('/invite-referral/overview', {
    signal,
    mute: true,
  });
}

function captureGrantedRewards(records: InviteRecord[]) {
  try {
    for (const record of records) {
      if (!record.id || record.grant_status !== 'granted') continue;
      const key = 'posthog:referral_reward_granted:' + record.id;
      if (localStorage.getItem(key)) continue;
      const captured = captureBusiness('referral_reward_granted', {
        settlement_id: record.id,
        task_code: record.task_code,
        completed_at: record.completed_at,
        callback_source: 'invite_records',
      });
      if (captured) localStorage.setItem(key, '1');
    }
  } catch {
    // Reporting must not interfere with the invite records response.
  }
}

export async function fetchInviteRecords(
  offset = 0,
  limit = 20,
  signal?: AbortSignal
) {
  const page = await http.get<InviteRecordsPage>(
    `/invite-referral/records?offset=${offset}&limit=${limit}`,
    {
      signal,
      mute: true,
    }
  );
  if (page?.items) captureGrantedRewards(page.items);
  return page;
}
