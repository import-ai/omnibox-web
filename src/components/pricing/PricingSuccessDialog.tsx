import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import paymentSuccess from '@/assets/pricing/payment-success.png';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import useApp from '@/hooks/useApp';
import { track } from '@/lib/sendTrackEvent';

import { type PricingSuccessDismissReason, usePricing } from './pricingContext';

export function PricingSuccessDialog() {
  const { t } = useTranslation();
  const app = useApp();
  const { successNamespaceId, hidePricingSuccess } = usePricing();
  if (!successNamespaceId) return null;

  const close = (reason: PricingSuccessDismissReason) => {
    void track('pricing_success_close', {
      reason,
      namespace_id: successNamespaceId,
    }).catch(() => undefined);
    hidePricingSuccess(reason);
    if (reason === 'usage') {
      app.fire('open_settings', { tab: 'usage' });
    }
  };

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close('outside');
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="pricing-light w-[360px] max-w-[calc(100vw-2rem)] gap-0 rounded-[8px] bg-background p-5 text-center ring-1 ring-slate-200"
      >
        <button
          type="button"
          aria-label={t('close')}
          onClick={() => close('close')}
          className="absolute top-3 right-3 flex size-8 items-center justify-center text-foreground"
        >
          <X className="size-4" />
        </button>
        <img
          src={paymentSuccess}
          alt=""
          width={80}
          height={63}
          className="mx-auto h-[63px] w-20 object-contain"
        />
        <DialogTitle className="mt-[9px] text-[22px] font-medium leading-[30px] text-foreground">
          {t('pricing.success.title')}
        </DialogTitle>
        <DialogDescription className="mt-[9px] text-sm leading-[21px] font-medium text-blue-500">
          {t('pricing.success.credited')}
        </DialogDescription>
        <p className="mt-0.5 text-[13px] font-medium leading-5 text-slate-600">
          {t('pricing.success.hint')}
        </p>
        <button
          type="button"
          onClick={() => close('usage')}
          className="mt-[18px] h-10 w-full rounded-[8px] bg-foreground text-sm font-medium text-neutral-50"
        >
          {t('pricing.success.view')}
        </button>
      </DialogContent>
    </Dialog>
  );
}
