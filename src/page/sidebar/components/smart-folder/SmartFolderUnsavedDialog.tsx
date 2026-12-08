import { useTranslation } from 'react-i18next';

import { AlertDescription } from '@/components/ui/Alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { trackButtonClick } from '@/lib/trackButtonClick';

interface SmartFolderUnsavedDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}

export function SmartFolderUnsavedDialog(props: SmartFolderUnsavedDialogProps) {
  const { open, onOpenChange, onConfirm } = props;
  const { t } = useTranslation();

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        data-product-dialog="smart_folder_discard_dialog"
        className="max-w-[560px] sm:max-w-[560px]"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('smart_folder.create.unsaved_title')}
          </AlertDialogTitle>
          <AlertDescription className="text-muted-foreground text-sm">
            {t('smart_folder.create.unsaved_description')}
          </AlertDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="cancel-btn-outline"
            onClick={() => trackButtonClick('sidebar_folder_cancel')}
          >
            {t('cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              trackButtonClick('sidebar_folder_confirm');
              onConfirm();
            }}
          >
            {t('ok')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
