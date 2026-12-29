import type { NamespaceTier } from '@/interface';

/** A paywall trigger. Every scene maps to one Figma copy block. */
export type PaywallScene =
  | 'storage_limit'
  | 'credits_low'
  | 'credits_limit'
  | 'namespace_create'
  | 'search_filter_limit'
  | 'smart_filter_limit'
  | 'rss_link_limit'
  | 'smart_folder_limit'
  | 'rss_folder_limit'
  | 'namespace_expired';

export type PaywallDismissReason =
  'close' | 'dismiss' | 'escape' | 'automatic' | 'acknowledge' | 'navigate';

export interface ShowPaywallOptions {
  namespaceId?: string;
  tier?: NamespaceTier;
  /** Resolved by the caller when the namespace is account-level or already loaded. */
  isOwner?: boolean;
  /** Where the trigger happened, for analytics. */
  trigger?: string;
  /** The event that led here, such as a rejected request. Defaults to the current click. */
  parentEventId?: string;
  /** Whether the trigger is a spent quota. Defaults to the scene definition. */
  quotaExhausted?: boolean;
  /** Credits-low experiment metadata, used by the prompt analytics. */
  experimentVariant?: string;
  thresholdCredits?: number;
  remainingCredits?: number;
  /** Runs once for any dismissal so callers can persist prompt fatigue. */
  onDismiss?: (reason: PaywallDismissReason) => void;
}

export interface PaywallRequest extends ShowPaywallOptions {
  id: number;
  scene: PaywallScene;
}

export interface PaywallSceneDefinition {
  priority: number;
  entry: string;
  tiered: boolean;
  /** Premium fair-use caps have nothing to buy; the CTA only acknowledges. */
  premiumUpgrade?: boolean;
  /** Default for `quota_exhausted`; expiry-only gates opt out. */
  quotaExhausted?: boolean;
}
