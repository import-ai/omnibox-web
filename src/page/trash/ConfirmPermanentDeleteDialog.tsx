import { useTranslation } from 'react-i18next';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { trackButtonClick } from '@/lib/trackButtonClick';

interface ConfirmPermanentDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  resourceId?: string | null;
  isClearAll?: boolean;
}

export function ConfirmPermanentDeleteDialog({
  open,
  onOpenChange,
  onConfirm,
  resourceId,
  isClearAll = false,
}: ConfirmPermanentDeleteDialogProps) {
  const { t } = useTranslation();

  const title = isClearAll
    ? t('trash.confirm.clear_title')
    : t('trash.confirm.single_title');
  const description = isClearAll
    ? t('trash.confirm.clear_description')
    : t('trash.confirm.single_description');

  const handleConfirm = () => {
    trackButtonClick('trash_item_confirm');
    onConfirm();
    onOpenChange(false);
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        data-product-dialog="trash_permanent_delete_dialog"
        data-dialog-params={JSON.stringify({
          mode: isClearAll ? 'all' : 'single',
          resource_id: isClearAll ? undefined : (resourceId ?? undefined),
        })}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            onClick={() => trackButtonClick('trash_item_cancel')}
          >
            {t('cancel')}
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={handleConfirm}>
            {t('delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
