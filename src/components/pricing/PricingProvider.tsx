import { type ReactNode, useCallback, useRef, useState } from 'react';

import { track } from '@/lib/sendTrackEvent';

import type {
  PaymentPhase,
  PricingRequest,
  ShowPricingOptions,
} from './catalog';
import { PricingContext, type PricingDismissReason } from './pricingContext';
import { PricingDialog } from './PricingDialog';
import { PricingSuccessDialog } from './PricingSuccessDialog';

export function PricingProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PricingRequest | null>(null);
  const [paymentPhase, setPhase] = useState<PaymentPhase>('idle');
  const [paymentMessage, setPaymentMessage] = useState<string>();
  const [successOpen, setSuccessOpen] = useState(false);
  const nextId = useRef(0);
  const requestRef = useRef<PricingRequest | null>(null);
  requestRef.current = request;

  const hidePricing = useCallback(
    (reason: PricingDismissReason = 'outside') => {
      const current = requestRef.current;
      if (!current) return;
      void track('pricing_dialog_close', {
        reason,
        namespace_id: current.namespaceId,
        entry: current.entry,
        tab: current.tab,
      }).catch(() => undefined);
      setRequest(null);
      setPhase('idle');
      setPaymentMessage(undefined);
    },
    []
  );

  const showPricing = useCallback((options: ShowPricingOptions) => {
    nextId.current += 1;
    setSuccessOpen(false);
    setPhase('idle');
    setPaymentMessage(undefined);
    setRequest({
      id: nextId.current,
      namespaceId: options.namespaceId,
      tab: options.tab ?? 'upgrade',
      entry: options.entry,
      initialAddons: options.initialAddons,
    });
  }, []);

  const setPaymentPhase = useCallback(
    (phase: PaymentPhase, message?: string) => {
      setPhase(phase);
      setPaymentMessage(message);
      if (phase === 'failed') {
        void track('pricing_payment_failed_view', {
          namespace_id: requestRef.current?.namespaceId,
          reason: message,
        }).catch(() => undefined);
      }
    },
    []
  );

  const showPricingSuccess = useCallback(() => {
    setRequest(null);
    setPhase('idle');
    setPaymentMessage(undefined);
    setSuccessOpen(true);
    void track('pricing_success_view', {
      namespace_id: requestRef.current?.namespaceId,
    }).catch(() => undefined);
  }, []);

  const hidePricingSuccess = useCallback(() => {
    setSuccessOpen(false);
  }, []);

  return (
    <PricingContext.Provider
      value={{
        request,
        showPricing,
        hidePricing,
        paymentPhase,
        paymentMessage,
        setPaymentPhase,
        successOpen,
        showPricingSuccess,
        hidePricingSuccess,
      }}
    >
      {children}
      <PricingDialog />
      <PricingSuccessDialog />
    </PricingContext.Provider>
  );
}
