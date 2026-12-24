import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import catPeek from '@/assets/pricing/cat-peek.svg';
import { BillingRulesDialog } from '@/components/omnibox/BillingRulesDialog';
import { cn } from '@/lib/utils';

import { BENEFIT_ROWS } from './catalog';

export function BenefitTable() {
  const { t } = useTranslation();

  return (
    <section>
      <h3 className="mb-0 text-[15px] font-semibold leading-[22px] text-foreground md:sr-only">
        {t('pricing.benefits.title')}
      </h3>
      <div className="relative isolate pt-[7px] md:pt-12 md:[--pro-width:min(40%,212px)]">
        <div className="overflow-hidden rounded-[8px] ring-1 ring-inset ring-neutral-200 md:border md:border-neutral-200 md:ring-0 md:grid md:min-h-[357px] md:auto-rows-fr md:rounded-[20px]">
          <BenefitRow
            label={
              <>
                <span className="md:hidden">
                  {t('pricing.benefits.feature')}
                </span>
                <span className="hidden md:inline">
                  {t('pricing.benefits.title')}
                </span>
              </>
            }
            basic={t('pricing.benefits.basic')}
            premium={t('pricing.benefits.premium')}
            header
          />
          {BENEFIT_ROWS.map((row, index) => (
            <BenefitRow
              key={row}
              label={t(`pricing.benefits.rows.${row}.label`)}
              basic={t(`pricing.benefits.rows.${row}.basic`)}
              premium={t(`pricing.benefits.rows.${row}.premium`)}
              help={row === 'monthly_credits'}
              zebra={index % 2 === 1}
            />
          ))}
        </div>
        <div className="pointer-events-none absolute top-0 -bottom-2 right-0 z-10 w-[105px] rounded-[12px] bg-gradient-to-b from-neutral-900 to-neutral-700 shadow-[0_4px_10px_rgba(20,23,31,0.15)] md:top-[38px] md:-bottom-[9px] md:w-[var(--pro-width)] md:rounded-tl-lg md:rounded-tr-[15px] md:rounded-br-[15px] md:rounded-bl-[7px]">
          <img
            src={catPeek}
            alt=""
            width={57}
            height={54}
            className="absolute -top-7 right-1.5 h-[44px] w-[47px] object-contain md:-top-[29px] md:right-[11px] md:h-[54px] md:w-[57px]"
          />
        </div>
      </div>
    </section>
  );
}

function BenefitRow({
  label,
  basic,
  premium,
  header = false,
  help = false,
  zebra = false,
}: {
  label: ReactNode;
  basic: string;
  premium: string;
  header?: boolean;
  help?: boolean;
  zebra?: boolean;
}) {
  return (
    <div
      className={cn(
        'grid min-h-9 grid-cols-[minmax(0,1fr)_87px_105px] items-stretch py-2 text-xs leading-[18px] md:grid-cols-[minmax(0,1fr)_min(23%,119px)_var(--pro-width)] md:text-[11.5px] md:leading-4',
        header
          ? 'bg-[#f1f5f9] font-semibold'
          : zebra
            ? 'bg-[#f8fafc] font-normal'
            : 'bg-background font-normal'
      )}
    >
      <div className="flex min-w-0 items-center gap-1 pl-[9px] text-[#171717] md:pl-3">
        <span className="min-w-0 break-words">{label}</span>
        {help && (
          <BillingRulesDialog
            buttonClassName="size-3.5 shrink-0"
            iconClassName="size-3.5"
          />
        )}
      </div>
      <span className="flex items-center justify-center text-center text-[#475569]">
        {basic}
      </span>
      <span className="relative z-20 flex items-center justify-center text-center font-semibold text-neutral-50">
        {premium}
      </span>
    </div>
  );
}
