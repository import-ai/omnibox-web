import type { PaywallScene } from '@/components/paywall/paywallTypes';
import { type Namespace, NamespaceTier } from '@/interface';

export type PricingTab = 'upgrade' | 'addon';
export type UpgradePlanId = 'yearly' | 'monthly_auto' | 'quarterly' | 'monthly';
export type AddonSku = 'credits' | 'storage';
export type PaymentPhase = 'idle' | 'paying' | 'failed';
export type ScrollArrow = 'left' | 'right' | null;

export interface PricingRequest {
  id: number;
  namespaceId: string;
  tab: PricingTab;
  entry?: string;
  initialAddons?: Partial<Record<AddonSku, number>>;
}

export interface ShowPricingOptions {
  namespaceId: string;
  tab?: PricingTab;
  entry?: string;
  initialAddons?: Partial<Record<AddonSku, number>>;
}

/** List prices from the pricing dialog design, until checkout supplies them. */
export const UPGRADE_PLANS: { id: UpgradePlanId; amount: number }[] = [
  { id: 'yearly', amount: 369 },
  { id: 'monthly_auto', amount: 35 },
  { id: 'quarterly', amount: 109 },
  { id: 'monthly', amount: 39 },
];

export const ADDON_UNIT_PRICE: Record<AddonSku, number> = {
  credits: 1,
  storage: 1,
};

export const ADDON_MAX_QUANTITY = 999;

export const BENEFIT_ROWS = [
  'monthly_credits',
  'storage',
  'upload',
  'media',
  'pdf',
  'tasks',
  'wechat',
  'trash',
] as const;

export type BenefitRowId = (typeof BENEFIT_ROWS)[number];

export function upgradeTabKey(namespace?: Pick<Namespace, 'tier' | 'expired'>) {
  if (
    namespace &&
    !namespace.expired &&
    namespace.tier === NamespaceTier.PREMIUM
  ) {
    return 'pricing.tabs.renew';
  }
  return 'pricing.tabs.upgrade';
}

export function pricingTargetForPaywall(
  scene: PaywallScene,
  tier: NamespaceTier
): Pick<ShowPricingOptions, 'tab' | 'initialAddons'> {
  if (tier === NamespaceTier.PREMIUM && scene === 'storage_limit') {
    return { tab: 'addon', initialAddons: { storage: 1 } };
  }
  if (tier === NamespaceTier.PREMIUM && scene === 'credits_limit') {
    return { tab: 'addon', initialAddons: { credits: 1 } };
  }
  return { tab: 'upgrade' };
}

export function clampAddonQuantity(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(ADDON_MAX_QUANTITY, Math.max(0, Math.floor(value)));
}

export function addonAmount(quantities: Record<AddonSku, number>) {
  return (
    quantities.credits * ADDON_UNIT_PRICE.credits +
    quantities.storage * ADDON_UNIT_PRICE.storage
  );
}

/**
 * Right and left arrows never show together. The right arrow stays until the
 * row is scrolled to the end, then only the left arrow remains.
 */
export function exclusiveScrollArrow(metrics: {
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
}): ScrollArrow {
  const epsilon = 2;
  const maxScroll = metrics.scrollWidth - metrics.clientWidth;
  if (maxScroll <= epsilon) return null;
  if (metrics.scrollLeft < maxScroll - epsilon) return 'right';
  return 'left';
}

export function formatYuan(amount: number, compact = false) {
  return `¥${compact ? '' : ' '}${amount.toLocaleString('zh-CN')}`;
}

export function remainingCreditsMicro(usage: {
  total: number;
  self: number;
  other_users: number;
}) {
  return Math.max(0, usage.total - usage.self - usage.other_users);
}

/**
 * Checkout redemption is not in this app yet. A non-empty code cannot be
 * confirmed, so the dialog shows the existing invalid copy.
 */
export function redeemPromoCode(code: string) {
  return code.trim() ? 'invalid' : 'empty';
}
