import { Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { BillingRulesDialog } from '@/components/omnibox/BillingRulesDialog';
import { cn } from '@/lib/utils';

import { type AddonSku, clampAddonQuantity, formatYuan } from './catalog';

const ADDON_COPY: Record<
  AddonSku,
  { title: string; price: string; line: string }
> = {
  credits: {
    title: 'pricing.addon.credits_title',
    price: 'pricing.addon.credits_price',
    line: 'pricing.addon.credits_line',
  },
  storage: {
    title: 'pricing.addon.storage_title',
    price: 'pricing.addon.storage_price',
    line: 'pricing.addon.storage_line',
  },
};

interface AddonSectionProps {
  unitPrices: Record<AddonSku, number | undefined>;
  quantities: Record<AddonSku, number>;
  onChange: (sku: AddonSku, quantity: number) => void;
}

export function AddonCards({
  quantities,
  onChange,
  unitPrices,
}: AddonSectionProps) {
  return (
    <div className="grid grid-cols-2 gap-2 pt-6 pb-[22px] md:mt-6 md:gap-[22px] md:py-0 md:pr-2">
      {(Object.keys(ADDON_COPY) as AddonSku[]).map(sku => (
        <AddonCard
          unitPrice={unitPrices[sku]}
          key={sku}
          sku={sku}
          quantity={quantities[sku]}
          onChange={quantity => onChange(sku, quantity)}
        />
      ))}
    </div>
  );
}

function AddonCard({
  unitPrice,
  sku,
  quantity,
  onChange,
}: {
  unitPrice: number | undefined;
  sku: AddonSku;
  quantity: number;
  onChange: (quantity: number) => void;
}) {
  const { t } = useTranslation();
  const selected = quantity > 0;
  const copy = ADDON_COPY[sku];

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => {
        if (quantity === 0) onChange(1);
      }}
      onKeyDown={event => {
        if ((event.key === 'Enter' || event.key === ' ') && quantity === 0) {
          event.preventDefault();
          onChange(1);
        }
      }}
      className={cn(
        'relative flex h-[107px] cursor-pointer flex-col items-center overflow-hidden rounded-[8px] border bg-background pt-[18px] text-center md:h-[118px] md:pt-[25px]',
        selected ? 'border-foreground' : 'border-neutral-300'
      )}
    >
      <div className="flex items-center gap-1 text-xs leading-[17px] font-semibold text-[#171717] md:text-sm md:leading-5">
        {t(copy.title)}
        {sku === 'credits' && (
          <span onClick={event => event.stopPropagation()}>
            <BillingRulesDialog
              buttonClassName="size-4"
              iconClassName="size-4"
            />
          </span>
        )}
      </div>
      <p className="mt-2 text-sm leading-5 font-semibold text-[#171717] md:text-base md:leading-[22px]">
        {t(copy.price, { value: unitPrice ?? '—' })}
      </p>
      <div
        className={cn(
          'absolute inset-x-0 bottom-0 flex h-6 items-center justify-center gap-2',
          selected
            ? 'bg-foreground text-background'
            : 'bg-neutral-100 text-neutral-600'
        )}
        onClick={event => event.stopPropagation()}
      >
        <StepperButton
          label={t('pricing.addon.decrease')}
          disabled={quantity <= 0}
          selected={selected}
          onClick={() => onChange(quantity - 1)}
        >
          <Minus className="size-3.5" />
        </StepperButton>
        <input
          aria-label={t('pricing.addon.quantity')}
          inputMode="numeric"
          value={String(quantity)}
          onChange={event =>
            onChange(clampAddonQuantity(Number(event.target.value)))
          }
          className={cn(
            'w-8 bg-transparent text-center text-sm leading-5 font-normal outline-none',
            selected ? 'text-background' : 'text-neutral-600'
          )}
        />
        <StepperButton
          label={t('pricing.addon.increase')}
          disabled={false}
          selected={selected}
          onClick={() => onChange(quantity + 1)}
        >
          <Plus className="size-3.5" />
        </StepperButton>
      </div>
    </div>
  );
}

function StepperButton({
  label,
  disabled,
  selected,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex size-4 items-center justify-center rounded-[8px] border disabled:opacity-45',
        selected
          ? 'border-transparent bg-background text-foreground'
          : 'border-current'
      )}
    >
      {children}
    </button>
  );
}

export function AddonDetails({
  quantities,
  subtotals,
}: {
  subtotals: Record<AddonSku, number | undefined>;
  quantities: Record<AddonSku, number>;
}) {
  const { t } = useTranslation();
  const lines = (Object.keys(ADDON_COPY) as AddonSku[]).filter(
    sku => quantities[sku] > 0
  );

  return (
    <div className="mt-0.5 md:mt-[25px]">
      <div className="flex flex-col gap-2 px-3 md:gap-3.5 md:px-[18px] md:py-4">
        <h3 className="text-sm leading-[22px] font-semibold text-foreground md:text-base md:text-[#171717]">
          {t('pricing.addon.notes_title')}
        </h3>
        <p className="-mt-px mb-1.5 text-xs leading-[21px] md:my-0 font-normal text-[#475569] md:text-sm md:leading-5">
          {t('pricing.addon.note_credits')}
        </p>
        <p className="text-xs leading-[19px] font-normal text-[#475569] md:text-sm md:leading-5">
          {t('pricing.addon.note_storage')}
        </p>
        <p className="text-xs leading-[19px] font-normal text-[#475569] md:text-sm md:leading-5">
          {t('pricing.addon.note_order')}
        </p>
      </div>
      {lines.length > 0 && (
        <div className="mt-[35px] flex flex-col gap-[7px] px-3 md:mt-[19px] md:gap-3.5 md:px-[18px] md:py-4">
          <h3 className="text-sm leading-[22px] font-semibold text-foreground md:text-base md:text-[#171717]">
            {t('pricing.addon.summary_title')}
          </h3>
          {lines.map(sku => (
            <div key={sku}>
              <div className="flex items-center text-xs leading-[18px] md:hidden">
                <span className="min-w-0 flex-1 font-normal text-[#475569]">
                  {t(ADDON_COPY[sku].line)} × {quantities[sku]}
                </span>
                <span className="shrink-0 font-semibold text-foreground">
                  {formatYuan(subtotals[sku], true)}
                </span>
              </div>
              <div className="hidden items-center text-sm leading-5 md:flex">
                <span className="min-w-0 flex-1 font-normal text-[#171717]">
                  {t(ADDON_COPY[sku].line)}
                </span>
                <span className="w-[45px] shrink-0 text-right font-normal text-[#475569]">
                  × {quantities[sku]}
                </span>
                <span className="ml-[35px] w-[59px] shrink-0 text-right font-semibold text-[#171717]">
                  {formatYuan(subtotals[sku])}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
