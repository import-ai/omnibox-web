import { useTranslation } from 'react-i18next';

interface PromoFieldProps {
  value: string;
  error?: string;
  onChange: (value: string) => void;
  onRedeem: () => void;
}

export function PromoField({
  value,
  error,
  onChange,
  onRedeem,
}: PromoFieldProps) {
  const { t } = useTranslation();
  const showRedeem = value.trim().length > 0;

  return (
    <div className="relative">
      <form
        className="flex h-10 items-center rounded-[12px] border border-[#3b82f6] bg-background pr-1 pl-3 md:h-[38px] md:pl-5"
        onSubmit={event => {
          event.preventDefault();
          if (showRedeem) onRedeem();
        }}
      >
        <span className="shrink-0 text-xs leading-[18px] font-semibold text-muted-foreground md:text-[11.5px] md:leading-none">
          {t('pricing.promo.label')}
        </span>
        <span
          aria-hidden
          className="mx-2.5 h-4 w-px shrink-0 bg-[#3b82f6] md:mr-3 md:ml-[22px] md:h-[18px]"
        />
        <input
          value={value}
          onChange={event => onChange(event.target.value)}
          placeholder={t('pricing.promo.placeholder')}
          aria-label={t('pricing.promo.label')}
          className="min-w-0 flex-1 bg-transparent text-xs leading-[18px] font-normal text-foreground outline-none placeholder:text-muted-foreground md:text-[11.5px] md:leading-normal"
        />
        {showRedeem && (
          <button
            type="submit"
            className="ml-2 h-7 w-16 shrink-0 rounded-[8px] bg-foreground text-xs md:text-[11.5px] font-semibold text-background"
          >
            {t('pricing.promo.redeem')}
          </button>
        )}
      </form>
      {error && (
        <p className="absolute inset-x-0 top-full mt-1 text-right text-[10px] leading-[14px] text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
