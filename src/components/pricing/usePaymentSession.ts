import { useEffect, useMemo, useRef, useState } from 'react';

import { http } from '@/lib/request';

import { blocksSignup } from './checkoutQuote';

const DAY = 86400000;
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
  | 'checkout_canceled'
  | 'checkout_settlement'
  | 'failed'
  | 'fulfillment_failed';
type State = {
  scanned?: boolean;
  retryBlocked?: boolean;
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
  onPaid: () => void,
  selection = ''
) {
  const [generation, restart] = useState(0);
  const key = useMemo(
    () => ({ namespaceId, enabled, auto, selection, generation }),
    [namespaceId, enabled, auto, selection, generation]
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
    let retryBlocked = false;
    let errors = 0;
    let issue: Issue | undefined;
    let session: Session | undefined;
    let pap: Signup | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let refreshTimer: ReturnType<typeof setTimeout>;
    const publish = () => {
      if (!stopped)
        setState({ key, session, issue, pap, scanned, retryBlocked });
    };
    const finish = () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(refreshTimer);
    };

    async function refresh() {
      if (!session || stopped || refreshing || scanned || pap?.status || issue)
        return;
      clearTimeout(refreshTimer);
      const remaining = Date.parse(session.expires_at) - Date.now();
      if (remaining > DAY) {
        refreshTimer = setTimeout(
          refresh,
          Math.min(remaining - DAY, 2147483647)
        );
        return;
      }
      refreshing = true;
      if (remaining <= 0) publish();
      try {
        const next: Code = await http.post(
          sessions + '/' + session.session_id + '/code',
          undefined,
          options
        );
        if (stopped) return;
        if (!usable(next)) throw new Error('Invalid session code');
        session = { ...session, code: next.code, expires_at: next.expires_at };
        refreshTimer = setTimeout(
          refresh,
          Math.max(60000, Date.parse(next.expires_at) - Date.now() - DAY)
        );
      } catch {
        if (!scanned) issue = 'refresh';
      } finally {
        refreshing = false;
        publish();
      }
    }

    async function poll() {
      if (
        stopped ||
        !session ||
        polling ||
        document.hidden ||
        issue === 'query'
      )
        return;
      clearTimeout(timer);
      polling = true;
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
        // A mobile event is not proof of settlement. Keep polling even
        // after a cancellation in case a confirmed payment arrives late.
        if (result.status === 'paying' || result.status === 'failed') {
          scanned = true;
          clearTimeout(refreshTimer);
          if (result.status === 'failed') {
            issue =
              result.reason === 'fulfillment_failed'
                ? 'checkout_settlement'
                : result.reason === 'canceled'
                  ? 'checkout_canceled'
                  : 'checkout_failed';
          } else if (issue !== 'cancel') {
            issue = undefined;
          }
          publish();
        }
        if (
          auto &&
          pap?.status !== 'completed' &&
          issue !== 'checkout_settlement'
        ) {
          const next: Signup = await http.get(signup + '/' + id, options);
          if (stopped) return;
          if (next.status) {
            pap = next;
            if (
              ['failed', 'expired', 'canceled', 'fulfillment_failed'].includes(
                next.status
              )
            ) {
              issue =
                next.status === 'fulfillment_failed'
                  ? 'fulfillment_failed'
                  : next.status === 'canceled'
                    ? 'checkout_canceled'
                    : 'failed';
              finish();
              setState({ key, session, issue, pap, scanned, retryBlocked });
              return;
            }
            if (issue !== 'cancel' || next.status !== 'signing')
              issue = undefined;
            publish();
          }
        }
        errors = 0;
      } catch (error) {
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
      }
      if (!stopped) timer = setTimeout(poll, delay);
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
        const next: Session = await http.post(
          sessions,
          { track: true },
          options
        );
        if (stopped) return;
        if (!next?.session_id || !usable(next))
          throw new Error('Invalid session');
        session = next;
        publish();
        void refresh();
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

    async function prepareRetry() {
      if (!session || canceling || stopped) return;
      canceling = true;
      try {
        const response = await http.post(
          sessions + '/' + session.session_id + '/retry',
          undefined,
          options
        );
        if (stopped) return;
        if (response.can_retry === true) {
          finish();
          restart(n => n + 1);
          return;
        }
      } catch {
        // An uncertain close must never start a second payment.
      } finally {
        canceling = false;
      }
      retryBlocked = true;
      publish();
      void poll();
    }

    function resume() {
      if (document.hidden || stopped) return;
      void poll();
      void refresh();
    }
    action.current = () => {
      if (issue === 'fulfillment_failed' || issue === 'checkout_settlement')
        return;
      if (
        !session ||
        issue === 'failed' ||
        (pap?.status === 'canceled' && issue === 'checkout_canceled')
      ) {
        restart(n => n + 1);
        return;
      }
      if (issue === 'query' || issue === 'refresh') {
        issue = undefined;
        errors = 0;
        publish();
        resume();
      } else if (pap?.status === 'signing') void cancel();
      else if (scanned) void prepareRetry();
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
  const { session, issue, pap, scanned, retryBlocked } = current;
  const locked =
    (!!pap?.status || !!scanned) &&
    issue !== 'failed' &&
    pap?.status !== 'canceled';
  return {
    issue,
    locked,
    retryBlocked,
    canRefresh: (pap?.status === 'signing' || (!!scanned && !auto)) && !issue,
    pap,
    code:
      !issue && !locked && session && usable(session)
        ? session.code
        : undefined,
    retry: () => action.current(),
  };
}
