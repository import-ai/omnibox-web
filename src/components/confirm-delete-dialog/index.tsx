import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { actionButtonClassName } from '@/components/sonner';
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
import { Spinner } from '@/components/ui/Spinner';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';

interface IProps {
  dialogAnalytics?: {
    'data-product-dialog': string;
    'data-dialog-params'?: string;
  };
  open: boolean;
  titleKey?: string;
  descriptionKey?: string;
  targetName?: string;
  itemTitle: string;
  deleteUrl: string;
  chatId?: string;
  restoreUrl?: string;
  successMessage?: string;
  successDescription?: string;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
  onRestoreSuccess?: (response?: any) => void;
  onError?: (error: any) => void;
  cancelTrackName?: string;
  confirmTrackName?: string;
}

export default function ConfirmDeleteDialog(props: IProps) {
  const {
    open,
    titleKey,
    descriptionKey,
    itemTitle,
    deleteUrl,
    restoreUrl,
    successMessage,
    successDescription,
    onOpenChange,
    onSuccess,
    onRestoreSuccess,
    onError,
    cancelTrackName,
    confirmTrackName,
  } = props;

  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);

  const handleConfirm = () => {
    setLoading(true);
    const deletion = props.chatId
      ? http.delete(deleteUrl, { chatDisplay: { chatId: props.chatId } })
      : http.delete(deleteUrl);
    deletion
      .then(() => {
        onSuccess?.();

        if (!restoreUrl) {
          toast.success(successMessage, {
            description: successDescription,
            position: 'bottom-right',
          });
          return;
        }

        // show success message
        const toastOptions: {
          description?: string;
          action?: { label: string; onClick: () => void };
          classNames?: { actionButton: string };
        } = {
          description: successDescription,
        };

        if (restoreUrl) {
          toastOptions.action = {
            label: t('undo'),
            onClick: () => {
              http.post(restoreUrl).then(response => {
                if (onRestoreSuccess) {
                  onRestoreSuccess(response);
                } else {
                  onSuccess?.();
                }
              });
            },
          };
          toastOptions.classNames = { actionButton: actionButtonClassName };
        }

        toast(successMessage, toastOptions);
      })
      .catch(error => {
        onError?.(error);
        toast.error(t('error.title'), {
          description: error.message || t('request.failed'),
        });
      })
      .finally(() => {
        setLoading(false);
      });
  };

  const targetTitle = (itemTitle: string) => {
    if (itemTitle.length > 50) {
      return itemTitle.slice(0, 10) + '...' + itemTitle.slice(-10);
    }
    return itemTitle;
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        {...props.dialogAnalytics}
        className="w-[85%] max-w-sm sm:max-w-sm"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans i18nKey={titleKey || 'common.dialog.delete.title'} />
          </AlertDialogTitle>
          <AlertDialogDescription>
            <Trans
              i18nKey={descriptionKey || 'common.dialog.delete.description'}
              values={{ title: targetTitle(itemTitle) }}
              components={{
                strong: <strong className="font-bold" />,
              }}
            />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="cancel-btn-outline"
            onClick={() => {
              if (cancelTrackName) trackButtonClick(cancelTrackName);
            }}
          >
            {t('cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={loading}
            onClick={() => {
              if (confirmTrackName) trackButtonClick(confirmTrackName);
              handleConfirm();
            }}
          >
            {loading && <Spinner className="mr-2" />}
            {t('delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
