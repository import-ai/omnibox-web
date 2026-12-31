import { useEffect, useMemo, useRef, useState } from 'react';

import { http } from '@/lib/request';

import { blocksSignup } from './checkoutQuote';

const REFRESH_THRESHOLD_MS = 10 * 60 * 1000;
const sessions = 'payments/sessions';
const signup = 'payments/wechat/pap/signup';
const options = { mute: true, timeout: 6000 };
type Code = { code: string; expires_at: string };
type Session = Code & { session_id: string };
type Signup = {
  status: string | null;
  order_id: string | null;
  amount: number | null;
};
type Issue =
  | 'create'
  | 'refresh'
  | 'query'
  | 'unavailable'
  | 'cancel'
  | 'checkout_failed'
  | 'checkout_settlement'
  | 'failed'
  | 'fulfillment_failed';
type State = {
  scanned?: boolean;
  refreshing?: boolean;
  session?: Session;
  issue?: Issue;
  pap?: Signup;
};

function usable(value: Code) {
  return !!value?.code && Date.parse(value.expires_at) > Date.now();
}

export function usePaymentSession(
  namespaceId: string,
  enabled: boolean,
  auto: boolean,
  onPaid: () => void
) {
  // Keep the regular checkout alive across product, coupon and signing changes.
  const [started, setStarted] = useState(enabled && !auto);
  useEffect(() => {
    if (enabled && !auto) setStarted(true);
  }, [enabled, auto]);
  const completed = useRef(false);
  function finishOnce() {
    if (completed.current) return;
    completed.current = true;
    onPaid();
  }
  const regular = useSessionFlow(
    namespaceId,
    enabled && (started || !auto),
    false,
    finishOnce
  );
  const signing = useSessionFlow(
    namespaceId,
    enabled && auto,
    true,
    finishOnce
  );
  return auto ? signing : regular;
}

function useSessionFlow(
  namespaceId: string,
  enabled: boolean,
  auto: boolean,
  onPaid: () => void
) {
  const [generation, restart] = useState(0);
  const key = useMemo(
    () => ({ namespaceId, enabled, auto, generation }),
    [namespaceId, enabled, auto, generation]
  );
  const [state, setState] = useState<State & { key: typeof key }>({ key });
  const paid = useRef(onPaid);
  useEffect(() => {
    paid.current = onPaid;
  }, [onPaid]);
  const action = useRef<() => void>(() => {});

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let creating = false;
    let refreshing = false;
    let polling = false;
    let canceling = false;
    let scanned = false;
    let revision = 0;
    let errors = 0;
    let issue: Issue | undefined;
    let session: Session | undefined;
    let pap: Signup | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let refreshTimer: ReturnType<typeof setTimeout>;
    const publish = () => {
      if (!stopped) setState({ key, session, issue, pap, scanned, refreshing });
    };
    const finish = () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(refreshTimer);
    };

    function scheduleRefresh() {
      clearTimeout(refreshTimer);
      if (
        stopped ||
        !session ||
        scanned ||
        pap?.status ||
        issue ||
        document.hidden
      )
        return;
      const delay =
        Date.parse(session.expires_at) - Date.now() - REFRESH_THRESHOLD_MS;
      refreshTimer = setTimeout(
        () => void refresh(false),
        Math.min(Math.max(0, delay), 2147483647)
      );
    }

    async function refresh(manual: boolean) {
      if (
        !session ||
        stopped ||
        refreshing ||
        (!manual && (scanned || pap?.status || issue || document.hidden))
      )
        return;
      if (
        !manual &&
        Date.parse(session.expires_at) - Date.now() > REFRESH_THRESHOLD_MS
      ) {
        scheduleRefresh();
        return;
      }
      clearTimeout(refreshTimer);
      refreshing = true;
      revision++;
      publish();
      let checkPaid = false;
      try {
        const next: Code = await http.post(
          sessions + '/' + session.session_id + '/code',
          undefined,
          options
        );
        if (stopped) return;
        if (!usable(next)) throw new Error('Invalid session code');
        session = { ...session, code: next.code, expires_at: next.expires_at };
        scanned = false;
        issue = undefined;
        errors = 0;
        scheduleRefresh();
      } catch (error) {
        const code = (error as { response?: { data?: { code?: string } } })
          .response?.data?.code;
        if (code === 'SESSION_ALREADY_PAID') {
          scanned = true;
          issue = undefined;
          checkPaid = true;
        } else issue = 'refresh';
      } finally {
        refreshing = false;
        publish();
        if (checkPaid) void poll();
        else if (!stopped && !polling) {
          clearTimeout(timer);
          timer = setTimeout(poll, 1500);
        }
      }
    }

    async function poll() {
      if (
        stopped ||
        !session ||
        polling ||
        refreshing ||
        document.hidden ||
        issue === 'query'
      )
        return;
      clearTimeout(timer);
      polling = true;
      const atStart = revision;
      let delay = 1500;
      try {
        const id = session.session_id;
        const result = await http.get(sessions + '/' + id, options);
        if (stopped) return;
        if (result.paid === true && result.order_id) {
          finish();
          paid.current();
          return;
        }
        // A response started before rotation may still confirm a late payment,
        // but its unpaid state belongs to the previous code.
        if (atStart !== revision) return;
        if (result.status === 'paying' || result.status === 'failed') {
          scanned = true;
          clearTimeout(refreshTimer);
          if (result.status === 'failed') {
            issue =
              result.reason === 'fulfillment_failed'
                ? auto
                  ? 'fulfillment_failed'
                  : 'checkout_settlement'
                : 'checkout_failed';
          } else if (issue !== 'cancel' && issue !== 'refresh') {
            issue = undefined;
          }
          publish();
          if (
            issue === 'fulfillment_failed' ||
            issue === 'checkout_settlement'
          ) {
            finish();
            return;
          }
        }
        if (auto && pap?.status !== 'completed') {
          const next: Signup = await http.get(signup + '/' + id, options);
          if (stopped) return;
          if (next.status) {
            clearTimeout(refreshTimer);
            scanned = true;
            pap = next;
            if (
              ['failed', 'expired', 'canceled', 'fulfillment_failed'].includes(
                next.status
              )
            ) {
              issue =
                next.status === 'fulfillment_failed'
                  ? 'fulfillment_failed'
                  : 'failed';
              finish();
              setState({ key, session, issue, pap, scanned, refreshing });
              return;
            }
            if (issue !== 'cancel' || next.status !== 'signing')
              issue = undefined;
            publish();
          }
        }
        errors = 0;
      } catch (error) {
        if (atStart !== revision || stopped) return;
        if (
          (error as { response?: { status: number } }).response?.status === 429
        )
          delay = 6000;
        else if (++errors >= 3) {
          issue = 'query';
          publish();
          return;
        }
      } finally {
        polling = false;
        if (!stopped && issue !== 'query') timer = setTimeout(poll, delay);
      }
    }

    async function create() {
      if (creating || stopped) return;
      creating = true;
      try {
        if (auto) {
          const records = await http.get('auto-renewals', options);
          if (stopped) return;
          if (!Array.isArray(records) || blocksSignup(records, namespaceId)) {
            issue = 'unavailable';
            publish();
            return;
          }
        }
        const next: Session = await http.post(sessions, undefined, options);
        if (stopped) return;
        if (!next?.session_id || !usable(next))
          throw new Error('Invalid session');
        session = next;
        publish();
        scheduleRefresh();
        void poll();
      } catch {
        issue = 'create';
        publish();
      } finally {
        creating = false;
      }
    }

    async function cancel() {
      if (!session || canceling || !pap?.order_id || pap.status !== 'signing')
        return;
      canceling = true;
      try {
        const response = await http.post(
          signup + '/' + pap.order_id + '/cancel',
          { sessionId: session.session_id },
          options
        );
        if (stopped) return;
        if (response.canceled === true) {
          finish();
          restart(n => n + 1);
        } else void poll();
      } catch {
        issue = 'cancel';
        publish();
      } finally {
        canceling = false;
      }
    }

    function resume() {
      if (document.hidden || stopped) return;
      void poll();
      scheduleRefresh();
    }

    action.current = () => {
      if (
        refreshing ||
        canceling ||
        issue === 'fulfillment_failed' ||
        issue === 'checkout_settlement'
      )
        return;
      if (
        !session ||
        issue === 'failed' ||
        (auto && issue === 'checkout_failed' && !pap?.status)
      ) {
        restart(n => n + 1);
        return;
      }
      if (issue === 'query') {
        issue = undefined;
        errors = 0;
        publish();
        resume();
      } else if (pap?.status === 'signing') void cancel();
      else if (
        issue === 'refresh' ||
        (!auto && (scanned || issue === 'checkout_failed'))
      )
        void refresh(true);
    };
    // Defer the write until React has settled the mount and selection.
    const start = setTimeout(create, 150);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('focus', resume);
    return () => {
      finish();
      clearTimeout(start);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('focus', resume);
      action.current = () => {};
    };
  }, [key, namespaceId, auto, enabled]);

  const current: State = enabled && state.key === key ? state : {};
  const { session, issue, pap, scanned, refreshing } = current;
  const locked =
    (!!pap?.status || !!scanned) &&
    issue !== 'failed' &&
    pap?.status !== 'canceled';
  return {
    issue,
    locked,
    refreshing,
    canRefresh: (pap?.status === 'signing' || (!!scanned && !auto)) && !issue,
    pap,
    code:
      !issue && !locked && session && usable(session)
        ? session.code
        : undefined,
    retry: () => action.current(),
  };
}
