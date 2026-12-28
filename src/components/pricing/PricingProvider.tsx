import { type ReactNode, useCallback, useRef, useState } from 'react';

import { track } from '@/lib/sendTrackEvent';

import type { PricingRequest, ShowPricingOptions } from './catalog';
import { PricingContext, type PricingDismissReason } from './pricingContext';
import { PricingDialog } from './PricingDialog';
import { PricingSuccessDialog } from './PricingSuccessDialog';

export function PricingProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PricingRequest | null>(null);
  const [successNamespaceId, setSuccessNamespaceId] = useState<string | null>(
    null
  );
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
    },
    []
  );

  const showPricing = useCallback((options: ShowPricingOptions) => {
    nextId.current += 1;
    setSuccessNamespaceId(null);
    setRequest({
      id: nextId.current,
      namespaceId: options.namespaceId,
      tab: options.tab ?? 'upgrade',
      entry: options.entry,
      initialAddons: options.initialAddons,
    });
  }, []);

  const showPricingSuccess = useCallback(() => {
    setRequest(null);
    setSuccessNamespaceId(requestRef.current?.namespaceId ?? null);
    void track('pricing_success_view', {
      namespace_id: requestRef.current?.namespaceId,
    }).catch(() => undefined);
  }, []);

  const hidePricingSuccess = useCallback(() => {
    setSuccessNamespaceId(null);
  }, []);

  return (
    <PricingContext.Provider
      value={{
        request,
        showPricing,
        hidePricing,
        successNamespaceId,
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
