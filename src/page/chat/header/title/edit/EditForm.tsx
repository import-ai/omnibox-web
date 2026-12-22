import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import * as z from 'zod';

import { Button } from '@/components/Button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from '@/components/ui/Form';
import { Input } from '@/components/ui/input';
import { dialogFormSubmit } from '@/lib/dialogForm';
import { http } from '@/lib/request';

const FormSchema = z.object({
  title: z.string(),
});

type FormValues = z.infer<typeof FormSchema>;

interface IProps {
  data: {
    id?: string;
    title?: string;
    open: boolean;
  };
  namespaceId: string;
  onFinish: (val: string) => void;
}

export default function EditForm(props: IProps) {
  const { data, namespaceId, onFinish } = props;
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const form = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: {
      title: '',
    },
  });
  const handleSubmit = (val: FormValues) => {
    setLoading(true);
    http
      .patch(
        `namespaces/${namespaceId}/conversations/${data.id}`,
        {
          title: val.title,
        },
        { chatDisplay: { chatId: data.id } }
      )
      .then(() => {
        onFinish(val.title);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    if (!data.open) {
      return;
    }
    form.setValue('title', data.title || '');
  }, [data]);

  return (
    <Form {...form}>
      <form
        onSubmit={dialogFormSubmit('save', form.handleSubmit, handleSubmit)}
        className="space-y-4 px-px"
      >
        <FormField
          control={form.control}
          name="title"
          render={({ field }) => (
            <FormItem>
              <FormControl>
                <Input {...field} disabled={loading} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="flex justify-end">
          <Button
            trackName="chat_title_save"
            type="submit"
            disabled={loading}
            loading={loading}
          >
            {t('ok')}
          </Button>
        </div>
      </form>
    </Form>
  );
}
