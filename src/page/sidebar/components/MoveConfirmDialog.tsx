import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '@/components/ConfirmDialog';

interface MoveConfirmDialogProps {
  open: boolean;
  count: number;
  targetId?: string | null;
  targetName: string;
  loading?: boolean;
  onConfirm: () => Promise<void>;
  onOpenChange: (open: boolean) => void;
}

export function MoveConfirmDialog({
  open,
  count,
  targetId,
  targetName,
  loading = false,
  onConfirm,
  onOpenChange,
}: MoveConfirmDialogProps) {
  const { t } = useTranslation();

  return (
    <ConfirmDialog
      dialogAnalytics={{
        'data-product-dialog': 'resource_move_confirm_dialog',
        'data-dialog-params': JSON.stringify({
          selected_count: count,
          target_id: targetId,
        }),
      }}
      open={open}
      title={t('batch.move_confirm_title', {
        count,
        target: targetName,
      })}
      description={t('batch.move_confirm_description')}
      confirmText={t('batch.move_confirm')}
      loading={loading}
      cancelTrackName="sidebar_move_cancel"
      confirmTrackName="sidebar_move_confirm"
      onOpenChange={onOpenChange}
      onConfirm={onConfirm}
    />
  );
}
