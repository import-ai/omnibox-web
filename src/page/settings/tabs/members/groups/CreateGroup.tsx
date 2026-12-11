import { VisuallyHidden } from 'radix-ui';
import { useTranslation } from 'react-i18next';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import { SettingPageButton } from '@/components/omnibox/SettingPageButton';

import AddGroupForm from './AddGroupForm';

interface IProps {
  data: {
    id?: string;
    title?: string;
    open: boolean;
  };
  onFinish: () => void;
  onToggle: (open: boolean) => void;
}

export default function CreateGroup(props: IProps) {
  const { data, onFinish, onToggle } = props;
  const { t } = useTranslation();
  const title = data.id ? t('manage.edit_group') : t('manage.create_group');

  return (
    <>
      <SettingPageButton
        trackName="settings_group_create"
        onClick={() => onToggle(true)}
      >
        {t('manage.add')}
      </SettingPageButton>
      <Dialog open={data.open} onOpenChange={onToggle}>
        <DialogContent
          data-product-dialog="member_group_form_dialog"
          data-dialog-params={JSON.stringify({
            mode: data.id ? 'edit' : 'create',
            group_id: data.id,
          })}
          outsideCloseTrackName="settings_overlay_close"
          outsideCloseTarget="group"
          className="w-[90%] max-w-sm sm:max-w-sm p-4 sm:p-6"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <VisuallyHidden.Root>
              <DialogDescription></DialogDescription>
            </VisuallyHidden.Root>
          </DialogHeader>
          <AddGroupForm data={data} onFinish={onFinish} />
        </DialogContent>
      </Dialog>
    </>
  );
}
