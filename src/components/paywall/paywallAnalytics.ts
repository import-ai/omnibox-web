import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import { captureBusiness } from '@/lib/businessEvents';
import { elementProperties } from '@/lib/elementViewed';

import type { PaywallRequest } from './paywallTypes';

const exposures = new WeakMap<PaywallRequest, string>();

export function exposePaywall(
  request: PaywallRequest,
  role: string,
  tier: string
) {
  if (!posthog.__loaded || exposures.has(request) || document.hidden) return;
  const exposure_id = uuid();
  exposures.set(request, exposure_id);
  captureBusiness('$element_viewed', {
    ...elementProperties('paywall'),
    exposure_id,
    scene: request.scene,
    trigger: request.trigger ?? request.scene,
    dialog_id: 'paywall_dialog',
    namespace_id: request.namespaceId,
    role,
    namespace_tier: tier,
    experiment_variant: request.experimentVariant,
  });
}

export function paywallExposure(request: PaywallRequest) {
  return exposures.get(request);
}

export function endPaywall(request: PaywallRequest, reason: string) {
  const exposure_id = exposures.get(request);
  if (exposure_id) {
    captureBusiness('paywall_dismiss', {
      exposure_id,
      scene: request.scene,
      reason,
      trigger: request.trigger ?? request.scene,
    });
    exposures.delete(request);
  } else {
    captureBusiness('paywall_suppressed', {
      attempt_id: uuid(),
      scene: request.scene,
      reason,
      trigger: request.trigger ?? request.scene,
    });
  }
}
