import { type Namespace, NamespaceTier } from '@/interface';

const SHOW_NAMESPACE_PURCHASE = false;

export function canCreateNamespace(commercial?: boolean): boolean {
  return (
    commercial === false || (commercial === true && SHOW_NAMESPACE_PURCHASE)
  );
}

export function getPricingEntryVariant(
  namespace?: Pick<Namespace, 'expired' | 'tier'>
): 'renew' | 'upgrade' | undefined {
  if (!namespace) return undefined;
  if (namespace.expired) return 'upgrade';
  if (!namespace.tier) return undefined;

  return namespace.tier === NamespaceTier.BASIC ? 'upgrade' : 'renew';
}
