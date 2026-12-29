import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import { UpgradeActionButton } from '@/components/upgrade-action-button';
import useApp from '@/hooks/useApp';
import { useNamespaceInfo } from '@/hooks/useNamespaceInfo';
import { NamespaceTier } from '@/interface';

export function CreditShortageActions({
  namespaceId,
}: {
  namespaceId: string;
}) {
  const { t } = useTranslation();
  const app = useApp();
  const { namespace } = useNamespaceInfo(namespaceId);
  const tier = namespace?.tier ?? NamespaceTier.BASIC;
  const labelKey =
    tier === NamespaceTier.PREMIUM
      ? 'chat.agent_credits.buy_button'
      : 'chat.agent_credits.upgrade_button';
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        className="h-6 text-xs"
        trackName="credit_shortage_view_usage"
        onClick={() => app.fire('open_settings', { tab: 'usage' })}
      >
        {t('quota.view_usage')}
      </Button>
      <UpgradeActionButton
        namespaceId={namespaceId}
        labelKey={labelKey}
        trackName="credit_shortage_upgrade"
        className="h-6 bg-blue-500 text-xs text-white hover:bg-blue-600"
      />
    </span>
  );
}
