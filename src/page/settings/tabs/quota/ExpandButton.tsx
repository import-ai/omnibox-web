import { useTranslation } from 'react-i18next';

import { SettingPageButton } from '@/components/omnibox/SettingPageButton';
import { usePricing } from '@/components/pricing/pricingContext';
import useProNamespaces from '@/hooks/useProNamespaces';

interface ExpandButtonProps {
  namespaceId: string;
}

export function ExpandButton({ namespaceId }: ExpandButtonProps) {
  const { t } = useTranslation();
  const { showPricing } = usePricing();
  const { data } = useProNamespaces();

  const currentNamespace = data.find(item => item.id === namespaceId);

  if (!currentNamespace || !currentNamespace.is_owner) {
    return <div className="h-1" />;
  }

  return (
    <div className="flex justify-end">
      <SettingPageButton
        trackName="settings_quota_upgrade"
        onClick={() =>
          showPricing({
            namespaceId,
            tab: 'upgrade',
            entry: 'settings_usage',
          })
        }
      >
        {t('quota.expand_button')}
      </SettingPageButton>
    </div>
  );
}
