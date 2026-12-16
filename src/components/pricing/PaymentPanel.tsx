import { CircleCheck, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { WeChatIcon } from '@/assets/icons/Wechat';
import alipayIcon from '@/assets/pricing/alipay.svg';
import paymentFailed from '@/assets/pricing/payment-failed.png';
import { cn } from '@/lib/utils';

import { formatYuan, type PaymentPhase } from './catalog';
import {
  AUTO_RENEWAL_AGREEMENT_URL,
  MEMBERSHIP_AGREEMENT_URL,
} from './PaymentSheet';

interface PaymentPanelProps {
  amount: number;
  phase: PaymentPhase;
  failureMessage?: string;
  blocked?: boolean;
  autoRenewal?: boolean;
  onRefresh: () => void;
  onRetry: () => void;
}

export function PaymentPanel({
  amount,
  phase,
  failureMessage,
  blocked = false,
  autoRenewal = false,
  onRefresh,
  onRetry,
}: PaymentPanelProps) {
  const { t } = useTranslation();
  const showCheckout = phase === 'idle' || phase === 'paying';

  return (
    <section
      className={cn(
        'flex flex-col rounded-[8px] border border-neutral-200 bg-background px-4 pt-5 pb-3',
        autoRenewal && showCheckout ? 'min-h-[326px]' : 'min-h-[314px]'
      )}
    >
      <div className="flex flex-col items-center">
        {phase === 'failed' ? (
          <FailedPayment
            message={failureMessage || t('pricing.payment.failed_reason')}
            onRetry={onRetry}
          />
        ) : phase === 'paying' ? (
          <PayingState onRefresh={onRefresh} />
        ) : (
          <QrSlot
            hint={blocked ? t('pricing.payment.select_addon') : undefined}
          />
        )}
      </div>
      {showCheckout && (
        <div className="mt-auto pt-2 text-center">
          <p className="text-[10.5px] leading-[14px] font-medium text-slate-600">
            {autoRenewal
              ? t('pricing.payment.auto_amount_label', {
                  amount: formatYuan(amount),
                })
              : t('pricing.payment.amount_label')}
          </p>
          <p
            className={cn(
              'text-[35px] leading-[47px] font-normal',
              blocked ? 'text-muted-foreground' : 'text-red-600'
            )}
          >
            {formatYuan(amount)}
          </p>
          <PaymentMethods />
          <Agreement className="mt-[3px] leading-normal" />
          {autoRenewal && (
            <a
              href={AUTO_RENEWAL_AGREEMENT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 block text-xs text-slate-700 underline"
            >
              {t('pricing.payment.auto_agreement')}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

function QrSlot({ hint }: { hint?: string }) {
  const { t } = useTranslation();
  return (
    <div
      data-pricing-qr-slot=""
      className={cn(
        'relative grid min-h-[140px] min-w-[140px] place-items-center',
        hint && 'opacity-60'
      )}
    >
      <Corner className="top-0 left-0 rounded-tl-md border-t-2 border-l-2" />
      <Corner className="top-0 right-0 rounded-tr-md border-t-2 border-r-2" />
      <Corner className="bottom-0 left-0 rounded-bl-md border-b-2 border-l-2" />
      <Corner className="right-0 bottom-0 rounded-br-md border-r-2 border-b-2" />
      <span
        className={cn(
          'absolute inset-x-3 top-1/2 -translate-y-1/2 bg-background px-1 text-center text-foreground',
          hint
            ? 'text-sm leading-5 font-normal'
            : 'text-[10.5px] leading-[14px] font-medium'
        )}
      >
        {hint || t('pricing.payment.qr_placeholder')}
      </span>
    </div>
  );
}

function Corner({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={cn('absolute size-6 border-blue-500', className)}
    />
  );
}

function PayingState({ onRefresh }: { onRefresh: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[140px] flex-col items-center justify-center gap-3">
      <CircleCheck className="size-12 text-green-500" strokeWidth={1.75} />
      <p className="text-sm text-foreground">{t('pricing.payment.scanned')}</p>
      <button
        type="button"
        onClick={onRefresh}
        className="inline-flex items-center gap-1 text-sm text-blue-500"
      >
        {t('pricing.payment.refresh')}
        <RefreshCw className="size-3.5" />
      </button>
    </div>
  );
}

function FailedPayment({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[280px] w-full flex-col items-center pt-7">
      <img
        src={paymentFailed}
        alt=""
        width={80}
        height={79}
        className="mt-2 h-[79px] w-20 object-contain"
      />
      <p className="mt-3 text-lg font-medium text-red-600">
        {t('pricing.payment.failed')}
      </p>
      <p className="mt-2 text-center text-[13px] leading-5 font-medium text-neutral-500">
        {message}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-auto mb-2 h-9 w-full max-w-[260px] rounded-[8px] bg-foreground text-sm font-medium text-background"
      >
        {t('pricing.payment.retry')}
      </button>
    </div>
  );
}

function PaymentMethods() {
  const { t } = useTranslation();
  return (
    <p className="mt-1 flex items-center justify-center gap-1 text-xs leading-normal text-slate-600">
      <span>{t('pricing.payment.use')}</span>
      <WeChatIcon className="size-3.5" />
      <span>{t('pricing.payment.wechat')}</span>
      <img src={alipayIcon} alt="" width={14} height={14} />
      <span>{t('pricing.payment.alipay')}</span>
    </p>
  );
}

export function Agreement({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p className={cn('text-xs text-slate-600', className)}>
      {t('pricing.payment.agree')}{' '}
      <a
        href={MEMBERSHIP_AGREEMENT_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="text-slate-700 underline"
      >
        {t('pricing.payment.agreement')}
      </a>
    </p>
  );
}
