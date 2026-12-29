import {
  fetchInviteOverview,
  type InviteOverview,
} from '@/service/inviteReferral';

export const overviewUpdated = 'invite:overview-updated';
const actionFinished = 'invite:action-finished';

export function checkInviteTasks(uid: string | null) {
  if (uid && uid === localStorage.getItem('uid'))
    window.dispatchEvent(new Event(actionFinished));
}

export function publishOverview(overview: InviteOverview) {
  window.dispatchEvent(new CustomEvent(overviewUpdated, { detail: overview }));
}

// One in-flight read per session. Actions during the read require a trailing read.
export function watchInviteActions(uid: string) {
  const controller = new AbortController();
  let busy = false;
  let pending = false;
  const active = () =>
    !controller.signal.aborted && localStorage.getItem('uid') === uid;
  const refresh = async () => {
    if (!active()) return;
    if (busy) {
      pending = true;
      return;
    }
    busy = true;
    do {
      pending = false;
      try {
        const result = await fetchInviteOverview(controller.signal);
        if (active()) publishOverview(result);
      } catch {
        // A failed refresh must not fail the original action. The server retries grants.
      }
    } while (pending && active());
    busy = false;
  };
  window.addEventListener(actionFinished, refresh);
  return () => {
    window.removeEventListener(actionFinished, refresh);
    controller.abort();
  };
}
