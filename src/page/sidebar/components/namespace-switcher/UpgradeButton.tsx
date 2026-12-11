import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import { UpgradeIcon } from '@/assets/icons/UpgradeIcon';
import useProNamespaces from '@/hooks/useProNamespaces';
import { NamespaceTier } from '@/interface';
import { trackProductAction } from '@/lib/buttonInteraction';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { getUpgradeLink } from '@/lib/upgradeLink';
import { cn } from '@/lib/utils';

export function UpgradeButton() {
  const { t, i18n } = useTranslation();
  const params = useParams();
  const namespaceId = params.namespace_id;
  const { data } = useProNamespaces();

  const currentNamespace = data.find(item => item.id === namespaceId);

  if (
    !currentNamespace ||
    currentNamespace.tier !== NamespaceTier.BASIC ||
    !currentNamespace.is_owner
  ) {
    return null;
  }

  const handleClick = () => {
    window.open(
      getUpgradeLink(i18n, namespaceId, 'settings_sidebar'),
      '_blank'
    );
  };

  return (
    <button
      onClick={() => {
        if (
          new URL(
            getUpgradeLink(i18n, namespaceId, 'settings_sidebar'),
            location.href
          ).origin === location.origin
        )
          trackProductAction('product:sidebar_upgrade_button');
        trackButtonClick('sidebar_plan_upgrade');
        handleClick();
      }}
      className={cn(
        'flex h-[30px] w-auto items-center gap-3 rounded px-3 text-left lg:w-full',
        'hover:bg-sidebar-accent'
      )}
    >
      <UpgradeIcon className="size-4 shrink-0 text-blue-500" />
      <span className="whitespace-nowrap text-sm font-medium text-blue-500">
        {t('namespace.upgrade')}
      </span>
    </button>
  );
}
