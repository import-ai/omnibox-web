import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import * as z from 'zod';

import { Button } from '@/components/Button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/omnibox/Select';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/Form';
import { Group } from '@/interface';
import { http } from '@/lib/request';
import { onOverlayClose, trackButtonClick } from '@/lib/trackButtonClick';

const FormSchema = z.object({
  groupId: z.string(),
});

type FormValues = z.infer<typeof FormSchema>;

interface IProps {
  namespaceId: string;
  groups: Array<Group>;
  onFinish: () => void;
}

export function AddGroupInvitationForm(props: IProps) {
  const { namespaceId, groups, onFinish } = props;
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const form = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: {},
  });
  const handleSubmit = (val: FormValues) => {
    setLoading(true);
    http
      .post(`/namespaces/${namespaceId}/invitations`, {
        groupId: val.groupId,
      })
      .then(() => {
        onFinish();
      })
      .finally(() => {
        setLoading(false);
      });
  };

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(handleSubmit)}
        data-dialog-values={JSON.stringify({ group_id: form.watch('groupId') })}
        className="space-y-4 px-px"
      >
        <FormField
          control={form.control}
          name="groupId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('manage.group_name')}</FormLabel>
              <FormControl>
                <Select
                  defaultValue={field.value}
                  onValueChange={value => {
                    trackButtonClick('settings_group_select');
                    field.onChange(value);
                  }}
                >
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent
                    onPointerDownOutside={onOverlayClose(
                      'settings_overlay_close',
                      'group'
                    )}
                  >
                    {groups.map(group => (
                      <SelectItem key={group.id} value={group.id}>
                        {group.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button
          trackName="settings_invitation_submit"
          type="submit"
          disabled={loading}
          loading={loading}
        >
          {t('manage.submit')}
        </Button>
      </form>
    </Form>
  );
}
