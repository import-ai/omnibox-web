import { NamespaceTier } from '@/interface';

import {
  addonAmount,
  clampAddonQuantity,
  exclusiveScrollArrow,
  pricingTargetForPaywall,
  redeemPromoCode,
  upgradeTabKey,
} from './catalog';

describe('pricing catalog', () => {
  it('labels premium spaces as renewal and everyone else as upgrade', () => {
    expect(upgradeTabKey({ tier: NamespaceTier.PREMIUM })).toBe(
      'pricing.tabs.renew'
    );
    expect(upgradeTabKey({ tier: NamespaceTier.PREMIUM, expired: true })).toBe(
      'pricing.tabs.upgrade'
    );
    expect(upgradeTabKey({ tier: NamespaceTier.BASIC })).toBe(
      'pricing.tabs.upgrade'
    );
    expect(upgradeTabKey(undefined)).toBe('pricing.tabs.upgrade');
  });

  it('opens add-on packs from premium storage and credit limits', () => {
    expect(
      pricingTargetForPaywall('storage_limit', NamespaceTier.PREMIUM)
    ).toEqual({ tab: 'addon', initialAddons: { storage: 1 } });
    expect(
      pricingTargetForPaywall('credits_limit', NamespaceTier.PREMIUM)
    ).toEqual({ tab: 'addon', initialAddons: { credits: 1 } });
    expect(
      pricingTargetForPaywall('credits_limit', NamespaceTier.BASIC)
    ).toEqual({ tab: 'upgrade' });
    expect(
      pricingTargetForPaywall('namespace_expired', NamespaceTier.BASIC)
    ).toEqual({ tab: 'upgrade' });
  });

  it('shows only one scroll direction, and none when the row fits', () => {
    expect(
      exclusiveScrollArrow({
        scrollLeft: 0,
        clientWidth: 400,
        scrollWidth: 400,
      })
    ).toBeNull();
    expect(
      exclusiveScrollArrow({
        scrollLeft: 0,
        clientWidth: 300,
        scrollWidth: 440,
      })
    ).toBe('right');
    expect(
      exclusiveScrollArrow({
        scrollLeft: 140,
        clientWidth: 300,
        scrollWidth: 440,
      })
    ).toBe('left');
  });

  it('prices selected add-on quantities and clamps manual input', () => {
    expect(addonAmount({ credits: 2, storage: 1 })).toBe(3);
    expect(clampAddonQuantity(1.8)).toBe(1);
    expect(clampAddonQuantity(-4)).toBe(0);
    expect(clampAddonQuantity(Number.NaN)).toBe(0);
    expect(redeemPromoCode('  ')).toBe('empty');
    expect(redeemPromoCode('SAVE')).toBe('invalid');
  });
});
