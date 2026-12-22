import { useTranslation } from 'react-i18next';

import ConfirmDeleteDialog from '@/components/confirm-delete-dialog';

interface IProps {
  data: {
    id: string;
    title: string;
    open: boolean;
  };
  namespaceId: string;
  onFinish: () => void;
  onOpenChange: (open: boolean) => void;
}

export default function RemoveHistory(props: IProps) {
  const { data, namespaceId, onFinish, onOpenChange } = props;
  const { t } = useTranslation();

  return (
    <ConfirmDeleteDialog
      dialogAnalytics={{
        'data-product-dialog': 'chat_delete_dialog',
        'data-dialog-params': JSON.stringify({
          chat_id: data.id,
          entry: 'history',
        }),
      }}
      open={data.open}
      targetName={t('chat.conversations.name')}
      itemTitle={data.title}
      chatId={data.id}
      deleteUrl={`namespaces/${namespaceId}/conversations/${data.id}`}
      successMessage={t('chat.conversations.deleted')}
      successDescription={t('chat.conversations.deleted_description')}
      cancelTrackName="chat_conversation_cancel"
      confirmTrackName="chat_conversation_confirm"
      onOpenChange={onOpenChange}
      onSuccess={onFinish}
    />
  );
}
