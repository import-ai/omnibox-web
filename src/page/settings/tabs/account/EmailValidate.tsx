import { zodResolver } from '@hookform/resolvers/zod';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import * as z from 'zod';

import { Button } from '@/components/Button';
import { CaptchaMount } from '@/components/captcha/CaptchaMount';
import { Input } from '@/components/input';
import { SupportedEmailLink } from '@/components/SupportedEmailLink';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from '@/components/ui/Form';
import { useCaptcha } from '@/hooks/useCaptcha';
import useUser from '@/hooks/useUser';
import {
  getOtpErrorMessage,
  useVerificationCode,
} from '@/hooks/useVerificationCode';
import {
  CAPTCHA_REQUEST_CONFIG,
  captchaResultFromError,
  withCaptchaParam,
} from '@/lib/captcha';
import { dialogFormSubmit } from '@/lib/dialogForm';
import isEmail from '@/lib/isEmail';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { OtpInput } from '@/page/user/components/OtpInput';

interface IProps {
  onFinish: (email: string, code: string) => Promise<void>;
}

const emailSchema = z.object({
  email: z
    .string()
    .min(1, 'form.email_required')
    .refine(val => isEmail(val), { message: 'form.email_invalid' }),
});

// Step 1: Input new email interface
function EmailInputStep({
  currentEmail,
  onSendCode,
  submitting,
}: {
  currentEmail: string;
  onSendCode: (email: string) => void;
  submitting: boolean;
}) {
  const { t } = useTranslation();

  const form = useForm<z.infer<typeof emailSchema>>({
    resolver: zodResolver(emailSchema),
    defaultValues: { email: '' },
  });

  const handleSubmit = (data: z.infer<typeof emailSchema>) => {
    onSendCode(data.email);
  };

  return (
    <div className="flex w-full max-w-96 flex-col items-center gap-5">
      <div className="flex w-full flex-col items-center gap-2.5">
        <p className="w-full text-center text-xl font-semibold text-foreground lg:text-2xl">
          {t('email.input_new_email')}
        </p>

        <div className="w-full text-center text-sm font-medium leading-relaxed text-muted-foreground">
          <p>
            <span>{t('email.current_email_is')} </span>
            <span className="font-semibold text-muted-foreground">
              {currentEmail || t('setting.not_bound')}
            </span>
          </p>
          <p>{t('email.will_send_verification')}</p>
        </div>

        <Form {...form}>
          <form
            onSubmit={dialogFormSubmit(
              'submit',
              form.handleSubmit,
              handleSubmit
            )}
            className="w-full"
          >
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <div className="relative">
                      <Input
                        {...field}
                        disabled={submitting}
                        placeholder={t('email.enter_new_email')}
                        className="h-10 w-full rounded-md pr-10 text-sm font-medium"
                      />
                      {field.value && (
                        <button
                          type="button"
                          onClick={event => {
                            trackButtonClick('settings_email_remove');
                            const handleClick = () =>
                              form.setValue('email', '');
                            if (typeof handleClick === 'function') {
                              (handleClick as (value?: typeof event) => void)(
                                event
                              );
                            }
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        >
                          <X className="size-5" />
                        </button>
                      )}
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="mt-2.5 w-full text-center text-xs font-medium text-muted-foreground">
              <SupportedEmailLink />
            </div>

            <Button
              trackName="settings_email_submit"
              type="submit"
              disabled={submitting}
              loading={submitting}
              className="mt-5 h-10 w-full bg-foreground text-background hover:bg-foreground/90"
            >
              {t('email.send_verification_code')}
            </Button>
          </form>
        </Form>
      </div>
    </div>
  );
}

// Step 2: Verification code interface
function VerificationCodeStep({
  email,
  onVerify,
  onResend,
  submitting,
  error,
  onClearError,
}: {
  email: string;
  onVerify: (code: string) => void;
  // Resolves true when a code was actually sent (the captcha was not dismissed).
  onResend: () => Promise<boolean>;
  submitting: boolean;
  error: string;
  onClearError: () => void;
}) {
  const { t } = useTranslation();
  const { code, countdown, canResend, handleCodeChange, handleResend } =
    useVerificationCode(error, onClearError);

  return (
    <div className="flex w-full max-w-96 flex-col items-start gap-5">
      <div className="flex w-full flex-col items-start gap-4">
        <div className="flex w-full flex-col items-center gap-2.5">
          <p className="w-full text-center text-xl font-semibold text-foreground lg:text-2xl">
            {t('email.input_verification_code')}
          </p>

          <p className="w-full text-center text-sm font-medium text-muted-foreground">
            {t('email.sent_code_to_account')}
            <span className="font-semibold text-muted-foreground">{email}</span>
          </p>
          <p className="text-sm font-medium text-muted-foreground">
            {t('email.sent_verification_code')}
          </p>
        </div>

        <div className="flex w-full flex-col items-center gap-2">
          <OtpInput
            value={code}
            onChange={handleCodeChange}
            onComplete={onVerify}
            error={error}
            disabled={submitting}
          />
        </div>

        <div className="flex w-full flex-col items-center justify-center gap-2.5">
          <p className="text-sm font-medium">
            <span className="text-muted-foreground">
              {t('email.not_received')}
            </span>
            {canResend ? (
              <span
                className="cursor-pointer text-foreground hover:underline"
                onClick={() => void handleResend(onResend)}
              >
                {' '}
                {t('email.resend')}
              </span>
            ) : (
              <span className="text-foreground">
                {' '}
                {t('email.resend_after_seconds', { seconds: countdown })}
              </span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function EmailValidate(props: IProps) {
  const { onFinish } = props;
  const { t } = useTranslation();
  const { user } = useUser();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [newEmail, setNewEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const captcha = useCaptcha({ scene: 'web', mode: 'popup' });

  const handleSendCode = async (email: string) => {
    await captcha.run(async captchaVerifyParam => {
      setSubmitting(true);
      try {
        await http.post(
          '/user/email/validate',
          withCaptchaParam({ email }, captchaVerifyParam),
          CAPTCHA_REQUEST_CONFIG
        );
        setNewEmail(email);
        setStep('code');
        setError('');
        toast.success(t('email.code_sent'), { position: 'bottom-right' });
        return { captchaResult: true, bizResult: true };
      } catch (err) {
        // Error is handled by the request library
        return captchaResultFromError(err);
      } finally {
        setSubmitting(false);
      }
    });
  };

  const handleResendCode = async () => {
    const result = await captcha.run(async captchaVerifyParam => {
      try {
        await http.post(
          '/user/email/validate',
          withCaptchaParam({ email: newEmail }, captchaVerifyParam),
          CAPTCHA_REQUEST_CONFIG
        );
        setError('');
        toast.success(t('email.code_sent'), { position: 'bottom-right' });
        return { captchaResult: true, bizResult: true };
      } catch (err) {
        // Error is handled by the request library
        return captchaResultFromError(err);
      }
    });
    return result.bizResult === true;
  };

  const handleVerify = async (code: string) => {
    setSubmitting(true);
    setError('');
    try {
      // Call onFinish to update user email with the verification code
      await onFinish(newEmail, code);
    } catch (err: any) {
      setSubmitting(false);
      setError(getOtpErrorMessage(err, t));
    }
  };

  const handleClearError = () => {
    setError('');
  };

  return (
    <>
      {step === 'email' ? (
        <EmailInputStep
          currentEmail={user?.email || ''}
          onSendCode={handleSendCode}
          submitting={submitting || captcha.running}
        />
      ) : (
        <VerificationCodeStep
          email={newEmail}
          onVerify={handleVerify}
          onResend={handleResendCode}
          submitting={submitting}
          error={error}
          onClearError={handleClearError}
        />
      )}
      <CaptchaMount captcha={captcha} />
    </>
  );
}
