import { VisuallyHidden } from 'radix-ui';
import { useTranslation } from 'react-i18next';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/omnibox/Dialog';

import EditForm from './EditForm';

interface IProps {
  data: {
    id: string;
    title: string;
    open: boolean;
  };
  onFinish: (val: string) => void;
  namespaceId: string;
  onOpenChange: (open: boolean) => void;
}

export default function editHistory(props: IProps) {
  const { data, namespaceId, onFinish, onOpenChange } = props;
  const { t } = useTranslation();

  return (
    <Dialog open={data.open} onOpenChange={onOpenChange}>
      <DialogContent
        data-product-dialog="conversation_rename_dialog"
        data-dialog-params={JSON.stringify({
          conversation_id: data.id,
          entry: 'header',
        })}
        outsideCloseTrackName="chat_overlay_close"
        outsideCloseTarget="title"
        className="w-[90%] sm:w-1/2 max-w-7xl sm:max-w-7xl p-4 sm:p-6"
        onOpenAutoFocus={event => {
          const input = (
            event.target as HTMLElement
          ).querySelector<HTMLInputElement>('input[name="title"]');
          if (!input) return;
          event.preventDefault();
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {t('chat.conversations.rename.dialog.title')}
          </DialogTitle>
          <VisuallyHidden.Root>
            <DialogDescription></DialogDescription>
          </VisuallyHidden.Root>
        </DialogHeader>
        <EditForm data={data} namespaceId={namespaceId} onFinish={onFinish} />
      </DialogContent>
    </Dialog>
  );
}
