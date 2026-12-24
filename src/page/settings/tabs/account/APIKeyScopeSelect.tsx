import { useTranslation } from 'react-i18next';

import { ResourceSelect } from '@/components/resourceSelect';
import { cn } from '@/lib/utils';

export interface APIKeyScopeSelection {
  root_resource_id: string;
  resource_scope?: 'resource' | 'personal_and_team';
}

export function APIKeyScopeSelect({
  className,
  namespaceId,
  value,
  loading,
  onChange,
}: {
  className?: string;
  namespaceId: string;
  value: APIKeyScopeSelection;
  loading: boolean;
  onChange: (selection: APIKeyScopeSelection) => void;
}) {
  const { t } = useTranslation();
  const combined = value.resource_scope === 'personal_and_team';
  return (
    <>
      <ResourceSelect
        outsideCloseTrackName="settings_overlay_close"
        outsideCloseTarget="resource"
        includePersonalAndTeam
        enableManagedFolders
        namespaceId={namespaceId}
        resourceId={combined ? 'personal_and_team' : value.root_resource_id}
        loading={loading}
        className={cn('w-full', className)}
        onChange={id =>
          onChange({
            root_resource_id:
              id === 'personal_and_team' ? value.root_resource_id : id,
            resource_scope:
              id === 'personal_and_team' ? 'personal_and_team' : 'resource',
          })
        }
        placeholder={t('api_key.root_resource_id_placeholder')}
      />
      {combined && (
        <p className="text-xs text-muted-foreground">
          {t('api_key.personal_and_team_hint')}
        </p>
      )}
    </>
  );
}
