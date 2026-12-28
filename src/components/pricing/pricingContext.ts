import { createContext, useContext } from 'react';

import type { PricingRequest, ShowPricingOptions } from './catalog';

export type PricingDismissReason = 'close' | 'escape' | 'outside';
export type PricingSuccessDismissReason = 'close' | 'outside' | 'usage';

export interface PricingContextValue {
  request: PricingRequest | null;
  showPricing: (options: ShowPricingOptions) => void;
  hidePricing: (reason?: PricingDismissReason) => void;
  successNamespaceId: string | null;
  showPricingSuccess: () => void;
  hidePricingSuccess: (reason?: PricingSuccessDismissReason) => void;
}

export const PricingContext = createContext<PricingContextValue | null>(null);

export function usePricing() {
  const context = useContext(PricingContext);
  if (!context) {
    throw new Error('usePricing must be used within PricingProvider');
  }
  return context;
}
