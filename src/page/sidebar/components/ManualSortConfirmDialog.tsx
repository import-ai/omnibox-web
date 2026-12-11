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

interface ManualSortConfirmDialogProps {
  open: boolean;
  loading: boolean;
  hasExistingManualSort: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
  spaceName: string;
}

export function ManualSortConfirmDialog({
  open,
  loading,
  hasExistingManualSort,
  onCancel,
  onConfirm,
  spaceName,
}: ManualSortConfirmDialogProps) {
  const { t } = useTranslation();

  return (
    <AlertDialog open={open}>
      <AlertDialogContent
        data-product-dialog="manual_sort_confirm_dialog"
        className="w-[85%] max-w-sm sm:max-w-sm"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{t('sidebar.sort.confirm_title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              hasExistingManualSort
                ? 'sidebar.sort.confirm_description'
                : 'sidebar.sort.confirm_initial_description',
              { space: spaceName }
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={loading}
            onClick={() => {
              trackButtonClick('sidebar_sort_cancel');
              onCancel();
            }}
          >
            {t('cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={loading}
            onClick={event => {
              event.preventDefault();
              trackButtonClick('sidebar_sort_confirm');
              void onConfirm();
            }}
          >
            {t('sidebar.sort.confirm_action')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
