import { captureRegistration } from '@/lib/businessEvents';
import { getAuthSuccessRedirect } from '@/page/user/authRedirect';
import { setGlobalCredential } from '@/page/user/util';
import { hasActiveNewcomerGift } from '@/service/inviteReferral';

import {
  type InviteRegistrationContext,
  markInviteReferralLanding,
  markNewcomerGiftLanding,
  registerInviteAfterLogin,
} from './registration';

export async function completeAuthRedirect(
  response: {
    id: string;
    access_token: string;
    is_new_user?: boolean;
    registration_reported?: boolean;
    invite?: InviteRegistrationContext;
  },
  redirect?: string | null,
  signupMethod?: string
) {
  setGlobalCredential(response.id, response.access_token);
  if (
    signupMethod &&
    !(signupMethod === 'wechat' && response.registration_reported === true)
  )
    captureRegistration(response, signupMethod);
  const invite = await registerInviteAfterLogin(
    response.is_new_user === true,
    response.id,
    response.invite
  );
  const target = await getAuthSuccessRedirect(redirect ?? null);
  if (invite.result) {
    markInviteReferralLanding(invite.result.requires_phone_binding);
    location.href = target.startsWith('/oauth/authorize?') ? target : '/';
    return;
  }
  // Only replace a normal home landing. Explicit callbacks (e.g. OAuth,
  // WeChat binding, namespace invitations) keep their own destination.
  const path = target.split(/[?#]/, 1)[0];
  if (
    response.is_new_user === true &&
    (path === '/' || /^\/[^/]+\/chat\/?$/.test(path)) &&
    localStorage.getItem('uid') === response.id
  ) {
    const activated =
      ('activation' in invite && invite.activation) ||
      (signupMethod === 'wechat' &&
        response.invite?.result === null &&
        (await hasActiveNewcomerGift().catch(() => false)));
    if (localStorage.getItem('uid') !== response.id) return;
    if (activated) {
      markNewcomerGiftLanding(response.id);
      location.href = '/';
      return;
    }
  }
  location.href = target;
}
