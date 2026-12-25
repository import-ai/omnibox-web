import { CircleCheck, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { WeChatIcon } from '@/assets/icons/Wechat';
import alipayIcon from '@/assets/pricing/alipay.svg';
import paymentFailed from '@/assets/pricing/payment-failed.png';
import { cn } from '@/lib/utils';

import { formatYuan, type PaymentPhase } from './catalog';
import { CheckoutQr } from './CheckoutQr';
import {
  AUTO_RENEWAL_AGREEMENT_URL,
  MEMBERSHIP_AGREEMENT_URL,
} from './PaymentSheet';

interface PaymentPanelProps {
  amount: number;
  phase: PaymentPhase;
  failureMessage?: string;
  retryDisabled?: boolean;
  retryBlocked?: boolean;
  blocked?: boolean;
  autoRenewal?: boolean;
  url?: string;
  issue?: string;
  agreement?: string;
  onRefresh?: () => void;
  onRetry: () => void;
}

export function PaymentPanel({
  amount,
  phase,
  failureMessage,
  retryDisabled,
  retryBlocked,
  blocked = false,
  autoRenewal = false,
  url,
  issue,
  agreement,
  onRefresh,
  onRetry,
}: PaymentPanelProps) {
  const { t } = useTranslation();
  const showCheckout = phase === 'idle' || phase === 'paying';

  return (
    <section
      className={cn(
        'flex flex-col rounded-[8px] border border-neutral-200 bg-background px-4',
        autoRenewal && showCheckout
          ? 'min-h-[326px] pb-[6px]'
          : 'min-h-[314px] pb-3'
      )}
    >
      {/* Align the lower edge across different QR densities and payment states. */}
      <div
        className={cn(
          'flex flex-col items-center',
          showCheckout && 'h-[180px] shrink-0 justify-end'
        )}
      >
        {phase === 'failed' ? (
          <FailedPayment
            message={
              retryBlocked && !retryDisabled
                ? t('pricing.payment.retry_blocked')
                : failureMessage || t('pricing.payment.failed_reason')
            }
            onRetry={retryDisabled ? undefined : onRetry}
          />
        ) : phase === 'paying' ? (
          <PayingState onRefresh={onRefresh} retryBlocked={retryBlocked} />
        ) : (
          <QrSlot
            url={url}
            issue={issue}
            retry={onRetry}
            hint={blocked ? t('pricing.payment.select_addon') : undefined}
          />
        )}
      </div>
      {showCheckout && (
        <div className="mt-3 text-center">
          <p className="text-[10.607px] leading-[15px] font-medium text-[#475569]">
            {t('pricing.payment.amount_label')}
          </p>
          <p
            className={cn(
              'mt-[5px] text-[35px] leading-[47px] font-normal',
              blocked ? 'text-muted-foreground' : 'text-[#dc2626]'
            )}
          >
            {formatYuan(amount)}
          </p>
          <PaymentMethods autoRenewal={autoRenewal} />
          <Agreement className="mt-[3px] leading-[17px]" />
          {autoRenewal && (
            <a
              href={agreement ?? AUTO_RENEWAL_AGREEMENT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-0.5 block text-xs leading-4 text-[#334155] underline"
            >
              {t('pricing.payment.auto_agreement')}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

function QrSlot({
  hint,
  url,
  issue,
  retry,
}: {
  hint?: string;
  url?: string;
  issue?: string;
  retry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      data-pricing-qr-slot=""
      className={cn(
        'relative grid min-h-[142px] min-w-[142px] place-items-center',
        hint && 'text-[#171717] [&>span]:opacity-60'
      )}
    >
      <Corner className="top-0 left-0 rounded-tl-md border-t-2 border-l-2" />
      <Corner className="top-0 right-0 rounded-tr-md border-t-2 border-r-2" />
      <Corner className="bottom-0 left-0 rounded-bl-md border-b-2 border-l-2" />
      <Corner className="right-0 bottom-0 rounded-br-md border-r-2 border-b-2" />
      {url && !hint && !issue ? (
        <CheckoutQr url={url} />
      ) : (
        <div role="status" className="w-[140px] text-center text-sm leading-5">
          {hint ?? issue ?? t('pricing.payment.qr_loading')}
          {!hint && issue && (
            <button
              type="button"
              onClick={retry}
              className="mx-auto block text-blue-600 underline"
            >
              {t('pricing.payment.retry_action')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Corner({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={cn('absolute z-[1] size-5 border-[#3b82f6]', className)}
    />
  );
}

function PayingState({
  onRefresh,
  retryBlocked,
}: {
  onRefresh?: () => void;
  retryBlocked?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex h-[134px] flex-col items-center">
      <CircleCheck className="size-10 text-green-500" strokeWidth={1.75} />
      <p className="mt-3.5 text-sm leading-5 font-medium text-[#475569]">
        {t(
          retryBlocked
            ? 'pricing.payment.retry_blocked'
            : 'pricing.payment.scanned'
        )}
      </p>
      {onRefresh && (
        <button
          type="button"
          onClick={onRefresh}
          className="mt-1.5 inline-flex h-8 w-[136px] items-center justify-center gap-1.5 text-[13px] leading-[18px] font-medium text-[#3b82f6]"
        >
          {t('pricing.payment.refresh')}
          <RefreshCw className="size-3.5" />
        </button>
      )}
    </div>
  );
}

function FailedPayment({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[293px] w-full flex-col items-center pt-12">
      <img
        src={paymentFailed}
        alt=""
        width={80}
        height={79}
        className="h-[79px] w-20 object-contain"
      />
      <p className="mt-3 text-lg leading-[25px] font-medium text-[#e7000b]">
        {t('pricing.payment.failed')}
      </p>
      <p className="mt-[13px] max-w-[260px] text-center text-[13px] leading-5 font-medium text-[#475569]">
        {message}
      </p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-auto h-9 w-full max-w-[260px] rounded-[8px] bg-foreground text-sm font-medium text-[#fafafa]"
        >
          {t('pricing.payment.retry')}
        </button>
      )}
    </div>
  );
}

function PaymentMethods({ autoRenewal }: { autoRenewal: boolean }) {
  const { t } = useTranslation();
  return (
    <p className="mt-1 flex items-center justify-center gap-1 text-xs leading-[17px] text-[#475569]">
      <span>{t('pricing.payment.use')}</span>
      <WeChatIcon className="size-3.5" />
      {autoRenewal ? (
        <span>{t('pricing.payment.wechat_sign')}</span>
      ) : (
        <>
          {' '}
          <span>{t('pricing.payment.wechat')}</span>
          <img src={alipayIcon} alt="" width={14} height={14} />
          <span>{t('pricing.payment.alipay')}</span>
        </>
      )}
    </p>
  );
}

export function Agreement({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p className={cn('text-xs text-[#475569]', className)}>
      {t('pricing.payment.agree')}{' '}
      <a
        href={MEMBERSHIP_AGREEMENT_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[#334155] underline"
      >
        {t('pricing.payment.agreement')}
      </a>
    </p>
  );
}
