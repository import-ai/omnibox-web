import { Check } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { WeChatIcon } from '@/assets/icons/Wechat';
import alipayIcon from '@/assets/pricing/alipay.svg';
import { Spinner } from '@/components/ui/Spinner';
import { cn } from '@/lib/utils';

import { formatYuan } from './catalog';
import {
  type H5PayMethod,
  type H5PayMethodNote,
  h5PayMethodStates,
} from './h5PayMethods';
import { usePricing } from './pricingContext';
import type { WechatCheckout } from './wechatH5';

const LEGAL_LINKS = [
  {
    key: 'pricing.payment.terms',
    href: 'https://www.omnibox.pro/s/w3A0gJXVUI',
  },
  {
    key: 'pricing.payment.privacy',
    href: 'https://www.omnibox.pro/s/qYdPydLfW7',
  },
  {
    key: 'pricing.payment.membership',
    href: 'https://www.omnibox.pro/s/iTd5708YpD',
  },
] as const;

/** Monthly auto price metadata used by the product-page checkout. */
export const AUTO_RENEWAL_AGREEMENT_URL =
  'https://www.omnibox.pro/s/y8pkn5o6Oj';

export const MEMBERSHIP_AGREEMENT_URL = LEGAL_LINKS[2].href;

const NOTE_KEY: Record<H5PayMethodNote, string> = {
  browser: 'pricing.payment.browser_unavailable',
  auto_renewal: 'pricing.payment.auto_unavailable',
};

export function PaymentSheet({
  title,
  amount,
  canPay,
  autoRenewal,
  onAlipayPay,
  onWechatPay,
}: {
  title: string;
  amount: number;
  canPay: boolean;
  autoRenewal: boolean;
  onAlipayPay?: () => Promise<void> | void;
  onWechatPay?: () => Promise<WechatCheckout>;
}) {
  const { t } = useTranslation();
  const { showWechatCheckout } = usePricing();
  const availability = useMemo(
    () =>
      h5PayMethodStates(
        typeof navigator === 'undefined' ? '' : navigator.userAgent,
        autoRenewal
      ),
    [autoRenewal]
  );
  const [method, setMethod] = useState<H5PayMethod | null>(
    availability.selected
  );
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string>();
  const inFlight = useRef(false);
  useEffect(
    () => () => {
      inFlight.current = false;
    },
    []
  );
  const selected = availability.methods.find(item => item.method === method);
  const pay = method === 'wechat' ? onWechatPay : onAlipayPay;
  const payable = Boolean(
    selected && !selected.disabled && canPay && pay && failure !== 'unknown'
  );

  async function submit() {
    if (!payable || !pay || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setFailure(undefined);
    try {
      const checkout = await pay();
      if (checkout && inFlight.current) showWechatCheckout(checkout);
    } catch (error) {
      if (!inFlight.current) return;
      const response = (
        error as {
          response?: { status?: number; data?: { code?: string } };
        }
      )?.response;
      if (method === 'wechat') {
        const code = String(response?.data?.code ?? '').toUpperCase();
        if (code === 'USER_NOT_OWNER') setFailure('owner_only');
        else if (code === 'AUTO_RENEWAL_ALREADY_EXISTS') setFailure('existing');
        else
          setFailure(
            response?.status && response.status < 500
              ? 'unavailable'
              : 'unknown'
          );
      } else if (!response) {
        setFailure('alipay_error');
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }
  const hero =
    autoRenewal && Number.isInteger(amount)
      ? `¥ ${amount}`
      : `¥ ${amount.toFixed(2)}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [&>*]:shrink-0">
      <h2 className="text-center text-sm leading-5 font-normal text-[#171717]">
        {title}
      </h2>
      <p className="mt-2.5 text-center text-[28px] leading-[39px] font-semibold text-[#0a0a0a]">
        {hero}
      </p>
      <div className="mt-[23px] rounded-[15px] bg-white px-3 pt-[11px] pb-[5px]">
        <p className="px-0.5 text-[13px] leading-[18px] font-normal text-[#171717]">
          {t('pricing.payment.choose')}
        </p>
        <div
          className="mt-[5px] space-y-px"
          role="radiogroup"
          aria-label={t('pricing.payment.choose')}
        >
          {availability.methods.map(item => (
            <MethodRow
              key={item.method}
              method={item.method}
              disabled={item.disabled || submitting}
              note={item.note ? t(NOTE_KEY[item.note]) : undefined}
              selected={item.method === method}
              label={t(
                item.method === 'wechat'
                  ? 'pricing.payment.wechat_pay'
                  : 'pricing.payment.alipay_pay'
              )}
              onSelect={() => {
                if (method === item.method) return;
                setFailure(undefined);
                setMethod(item.method);
              }}
            />
          ))}
        </div>
      </div>
      {(failure || !pay) && (
        <p
          role="alert"
          className="mt-2 text-center text-xs leading-5 text-destructive"
        >
          {t('pricing.payment.h5.' + (failure ?? 'unavailable'))}
        </p>
      )}
      <button
        type="button"
        disabled={!payable || submitting}
        aria-busy={submitting}
        data-pricing-pay-method={payable ? method : undefined}
        onClick={submit}
        className="mt-6 flex h-12 w-full items-center justify-center rounded-[30px] bg-[#0a0a0a] text-base leading-normal font-semibold text-[#fafafa] disabled:opacity-40"
      >
        {submitting && <Spinner className="mr-2" aria-hidden="true" />}
        {submitting && method === 'wechat'
          ? t('pricing.payment.h5.opening')
          : t('pricing.payment.pay', {
              amount: formatYuan(amount),
            })}
      </button>
      <div className="mt-3.5 flex items-center justify-center gap-1.5 text-xs leading-[17px] font-normal">
        {LEGAL_LINKS.map(link => (
          <a
            key={link.key}
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className="text-[#475569]"
          >
            {t(link.key)}
          </a>
        ))}
      </div>
      {autoRenewal ? (
        <a
          href={AUTO_RENEWAL_AGREEMENT_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-[5px] text-center text-[11px] leading-4 font-normal text-[#334155] underline"
        >
          {t('pricing.payment.auto_agreement')}
        </a>
      ) : null}
    </div>
  );
}

function MethodRow({
  method,
  selected,
  disabled,
  note,
  label,
  onSelect,
}: {
  method: H5PayMethod;
  selected: boolean;
  disabled: boolean;
  note?: string;
  label: string;
  onSelect: () => void;
}) {
  return (
    <div>
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        aria-disabled={disabled}
        disabled={disabled}
        onClick={onSelect}
        className={cn(
          'flex h-[39px] w-full items-center gap-2.5 pr-[9px] pl-0.5 text-left',
          disabled && 'opacity-45'
        )}
      >
        {method === 'wechat' ? (
          <WeChatIcon className="size-6 shrink-0" />
        ) : (
          <img src={alipayIcon} alt="" className="size-6 shrink-0" />
        )}
        <span className="min-w-0 flex-1 text-xs leading-[17px] font-normal text-[#171717]">
          {label}
        </span>
        <span
          className={cn(
            'flex size-[18px] items-center justify-center rounded-full border',
            selected
              ? 'border-[#2F6FED] bg-[#2F6FED] text-white'
              : 'border-slate-300 bg-white'
          )}
        >
          {selected ? <Check className="size-3" strokeWidth={3} /> : null}
        </span>
      </button>
      {note ? (
        <p
          data-payment-note=""
          className="relative -top-[5px] pb-1 pl-9 text-[11px] leading-4 font-normal text-amber-700"
        >
          {note}
        </p>
      ) : null}
    </div>
  );
}
