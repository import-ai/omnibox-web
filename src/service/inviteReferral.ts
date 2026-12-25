import { http } from '@/lib/request';

export type InviteSource = 'manual' | 'link' | 'qr_code';
export type InviteTaskCode =
  | 'phone_bound'
  | 'file_uploaded'
  | 'conversation_completed'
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
  reward_credits?: number;
  status: 'completed' | 'pending' | 'locked' | 'granting';
  action:
    | 'phone_binding'
    | 'upload_file'
    | 'home'
    | 'wechat_assistant_binding'
    | 'wechat_oa_binding'
    | null;
}

export interface InviteRewardRule {
  task_code: InviteTaskCode;
  task_text: string;
  reward_text: string;
  reward_credits?: number;
}

export interface InviteOverview {
  invite_code: string;
  invite_url: string | null;
  stats: {
    received_reward_days: number;
    qualified_invitee_count: number;
  };
  newcomer_tasks: {
    campaign_version?: number;
    code_type?: 'friend' | 'channel';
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
    { mute: true }
  );
}

const taskHeaders = { 'X-Invite-Tasks-Version': '2' };

const signupOptions = {
  mute: true,
  skipAuthRedirect: true,
  headers: taskHeaders,
  timeout: 2500,
};

export async function activateNewcomerGift(userId: string) {
  const config = await http.get('/config', {
    mute: true,
    skipAuthRedirect: true,
    timeout: 1500,
  });
  if (!config.commercial || localStorage.getItem('uid') !== userId)
    return false;
  const gift = await http.post<{
    is_invited_new_user: false;
    task_expires_at: string;
  } | null>('/invite-referral/activate', { user_id: userId }, signupOptions);
  return (
    gift?.is_invited_new_user === false &&
    Date.parse(gift.task_expires_at) > Date.now()
  );
}

// H5 can enroll on the server and return null for both a gift and no campaign.
export async function hasActiveNewcomerGift() {
  const overview = await http.get<InviteOverview>(
    '/invite-referral/overview',
    signupOptions
  );
  const tasks = overview?.newcomer_tasks;
  return (
    tasks?.audience === 'activation' &&
    tasks.campaign_version === 2 &&
    !tasks.code_type &&
    tasks.items?.length > 0 &&
    Date.parse(tasks.expires_at) > Date.now()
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
    signupOptions
  );
}

export function fetchInviteOverview(signal?: AbortSignal) {
  return http.get<InviteOverview>('/invite-referral/overview', {
    headers: taskHeaders,
    signal,
    mute: true,
  });
}

/**
 * Lists the inviter's settled rewards. `referral_reward_granted` is reported
 * by the server when a settlement commits, not when these records are viewed.
 */
export function fetchInviteRecords(
  offset = 0,
  limit = 20,
  signal?: AbortSignal
) {
  return http.get<InviteRecordsPage>(
    `/invite-referral/records?offset=${offset}&limit=${limit}`,
    {
      signal,
      mute: true,
    }
  );
}
