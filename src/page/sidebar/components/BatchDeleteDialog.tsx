import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useTrashRetentionDays } from '@/page/sidebar/hooks/useTrashRetentionDays';
import type { BatchSelectionSummary } from '@/page/sidebar/store/utils';

interface BatchDeleteDialogProps {
  open: boolean;
  selection: BatchSelectionSummary;
  namespaceId: string;
  loading?: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

export default function BatchDeleteDialog({
  open,
  selection,
  namespaceId,
  loading = false,
  onConfirm,
  onCancel,
}: BatchDeleteDialogProps) {
  const { t } = useTranslation();
  const trashRetentionDays = useTrashRetentionDays(namespaceId, open);
  const titleKey = selection.hasOnlySmartFolders
    ? 'batch.delete_smart_folder_title'
    : 'batch.delete_title';
  const descriptionKey = selection.hasOnlySmartFolders
    ? 'batch.delete_smart_folder_description'
    : selection.isMixed
      ? 'batch.delete_mixed_description'
      : 'batch.delete_description';

  return (
    <ConfirmDialog
      dialogAnalytics={{
        'data-product-dialog': 'resource_batch_delete_dialog',
        'data-dialog-params': JSON.stringify({
          selected_count: selection.selectedCount,
        }),
      }}
      open={open}
      title={t(titleKey, { count: selection.selectedCount })}
      description={t(descriptionKey, {
        days: trashRetentionDays,
      })}
      confirmText={t('batch.delete')}
      loading={loading}
      variant="destructive"
      cancelTrackName="sidebar_batch_cancel"
      confirmTrackName="sidebar_batch_confirm"
      onOpenChange={nextOpen => {
        if (!nextOpen) {
          onCancel();
        }
      }}
      onConfirm={onConfirm}
    />
  );
}
