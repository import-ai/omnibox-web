import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import { Spinner } from '@/components/ui/Spinner';
import useApp from '@/hooks/useApp';
import { invalidateNamespaceInfo } from '@/hooks/useNamespaceInfo';
import useQuota from '@/hooks/useQuota';
import { subscribeCredentials } from '@/page/user/util';

import { formatYuan } from './catalog';
import { usePricing } from './pricingContext';
import {
  continueWechatH5Payment,
  currentWechatOrder,
  forgetWechatOrder,
  openWechatLink,
  readWechatResult,
  type WechatCheckout,
} from './wechatH5';

type Result = Awaited<ReturnType<typeof readWechatResult>>;
type Notice =
  Result['status'] | NonNullable<WechatCheckout['notice']> | 'launched';

export function WechatH5Dialog({
  checkout,
  onClose,
  onSuccess,
}: {
  checkout: WechatCheckout;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const app = useApp();
  const { showPricing } = usePricing();
  const { order } = checkout;
  const { refresh } = useQuota(order.namespaceId);
  const [notice, setNotice] = useState<Notice>(checkout.notice ?? 'launched');
  const [amount, setAmount] = useState(checkout.updatedAmount ?? order.amount);
  const [busy, setBusy] = useState(false);
  const attempt = useRef(checkout);
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const credited = useRef(false);
  const paid = useRef(false);

  useEffect(() => {
    const unsubscribe = subscribeCredentials(credentials => {
      if (credentials?.userId !== order.userId) onClose();
    });
    return () => {
      ++version.current;
      clearTimeout(timer.current);
      unsubscribe();
    };
  }, [order.userId, onClose]);

  // A redirect, a focus event or returning from the app is not a payment
  // result. Only the buyer's confirmation initiates a gateway query.
  async function check(resume: boolean) {
    clearTimeout(timer.current);
    const id = ++version.current;
    const deadline = Date.now() + 30000;
    const active = () => {
      if (id !== version.current) return false;
      if (currentWechatOrder(order)) return true;
      onClose();
      return false;
    };
    setBusy(true);
    const read = async (queryGateway: boolean) => {
      try {
        const result = await readWechatResult(order, queryGateway);
        if (!active()) return;
        const status = result.status;
        if (
          paid.current &&
          (status === 'pending' || status === 'changed' || status === 'closed')
        )
          return;
        if (status === 'changed') setAmount(result.amount);
        if (
          queryGateway &&
          resume &&
          (status === 'pending' || status === 'changed')
        ) {
          const actual = status === 'changed' ? result.amount : order.amount;
          if (actual !== amount) {
            setAmount(actual);
            setNotice('changed');
            return;
          }
          const next = await continueWechatH5Payment(attempt.current);
          if (!active()) return;
          attempt.current = next;
          setNotice(openWechatLink(next) ? 'launched' : 'link_error');
          return;
        }
        if (
          [
            'processing',
            'settlement_error',
            'signing',
            'success',
            'unsigned',
          ].includes(status)
        ) {
          paid.current = true;
        }
        if (
          !credited.current &&
          ['signing', 'success', 'unsigned'].includes(status)
        ) {
          credited.current = true;
          invalidateNamespaceInfo(order.namespaceId);
          app.fire('namespaces_refetch');
          void refresh({ force: true });
        }
        if (['success', 'closed', 'unsigned', 'refunded'].includes(status)) {
          forgetWechatOrder(order);
        }
        if (status === 'success') {
          onSuccess();
          return;
        }
        setNotice(status);
        if (
          ['pending', 'processing', 'signing'].includes(status) &&
          Date.now() + 1500 <= deadline
        ) {
          timer.current = setTimeout(() => void read(false), 1500);
        }
      } catch {
        if (id === version.current && !paid.current) setNotice('check_error');
      } finally {
        if (id === version.current) setBusy(false);
      }
    };
    await read(true);
  }

  const done = ['closed', 'unsigned', 'refunded'].includes(notice);
  const canResume =
    !paid.current &&
    ['launched', 'pending', 'link_error', 'changed'].includes(notice);
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="pricing-light max-h-[90dvh] w-[90%] max-w-sm gap-4 overflow-y-auto rounded-[12px] bg-background p-5 text-center sm:w-[360px]">
        <DialogTitle className="px-6 text-lg font-semibold leading-7">
          {t(
            notice === 'closed'
              ? 'pricing.payment.failed'
              : 'pricing.payment.titles.monthly_auto'
          )}
        </DialogTitle>
        <DialogDescription
          role="status"
          className="text-sm leading-6 text-slate-600"
        >
          {t('pricing.payment.h5.' + notice, {
            amount: formatYuan(amount / 100),
          })}
        </DialogDescription>
        {done ? (
          <button
            type="button"
            className="h-11 w-full rounded-full bg-foreground font-semibold text-background"
            onClick={() => {
              onClose();
              if (notice === 'closed')
                showPricing({
                  namespaceId: order.namespaceId,
                  initialPlan: 'monthly_auto',
                });
            }}
          >
            {t(notice === 'closed' ? 'pricing.payment.retry' : 'close')}
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              aria-busy={busy}
              onClick={() => void check(false)}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-foreground font-semibold text-background disabled:opacity-50"
            >
              {busy && <Spinner aria-hidden="true" />}
              {t(
                busy
                  ? 'pricing.payment.h5.checking'
                  : 'pricing.payment.h5.confirm'
              )}
            </button>
            {canResume && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void check(true)}
                className="min-h-10 text-sm font-medium text-blue-600 disabled:opacity-50"
              >
                {t('pricing.payment.h5.resume', {
                  amount: formatYuan(amount / 100),
                })}
              </button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
