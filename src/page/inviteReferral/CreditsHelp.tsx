import { CircleHelp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/omnibox/Dialog';

import { creditExamples } from './taskState';
export function CreditsHelp({
  taskCode,
  credits,
  split,
}: {
  taskCode: string;
  credits?: number;
  split: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (
    credits == null &&
    ![
      'phone_bound',
      'file_uploaded',
      'conversation_completed',
      'file_conversation_completed',
    ].includes(taskCode)
  )
    return null;
  const amount =
    credits ??
    (split
      ? undefined
      : taskCode === 'phone_bound'
        ? 600
        : taskCode === 'file_conversation_completed'
          ? 1000
          : undefined);
  const examples = creditExamples(amount);
  const lines = examples
    ? t('inviteReferral.creditsHelp.examples', examples).split('\n')
    : [];
  return (
    <>
      <button
        aria-label={
          examples
            ? t('inviteReferral.creditsHelp.label', examples)
            : t('inviteReferral.creditsHelp.title')
        }
        type="button"
        data-product-button="credits_help"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
      >
        <CircleHelp className="size-4" strokeWidth={1.8} aria-hidden />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          data-product-dialog="referral_credits_help_dialog"
          data-dialog-params={JSON.stringify({ amount })}
          className="max-h-[85dvh] max-w-[420px] overflow-y-auto"
          showCloseButton={false}
        >
          <DialogTitle>{t('inviteReferral.creditsHelp.title')}</DialogTitle>
          <DialogDescription className="text-sm text-foreground">
            {t('inviteReferral.creditsHelp.description')}
          </DialogDescription>
          {examples && (
            <div className="text-sm leading-6 text-foreground">
              <p>{lines[0]}</p>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                {lines.slice(1).map(line => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
              <p className="mt-4">{t('inviteReferral.creditsHelp.note')}</p>
            </div>
          )}
          {(['rewards', 'details'] as const).map(key => (
            <p key={key} className="text-sm leading-6">
              {t(`inviteReferral.creditsHelp.${key}`)}
            </p>
          ))}
          <Button
            data-dialog-button="close"
            className="w-full"
            onClick={() => setOpen(false)}
          >
            {t('inviteReferral.creditsHelp.confirm')}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
