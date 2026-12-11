import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import * as z from 'zod';

import { Button } from '@/components/Button';
import { CaptchaMount } from '@/components/captcha/CaptchaMount';
import { PhoneNumberInput } from '@/components/phone-input';
import { formatPhone } from '@/components/phone-input/utils.ts';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from '@/components/ui/Form';
import { useCaptcha } from '@/hooks/useCaptcha';
import { usePhoneConfig } from '@/hooks/usePhoneConfig';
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
import { http } from '@/lib/request';
import { phoneSchema } from '@/lib/validationSchemas';
import { OtpInput } from '@/page/user/components/OtpInput';

const PhoneSchema = z.object({
  phone: phoneSchema,
});

type PhoneFormValues = z.infer<typeof PhoneSchema>;

interface IProps {
  onFinish: () => void;
  currentPhone?: string;
}

// Step 1: Input phone number interface
function PhoneInputStep({
  currentPhone,
  onSendCode,
  submitting,
}: {
  currentPhone?: string;
  onSendCode: (phone: string) => void;
  submitting: boolean;
}) {
  const { t } = useTranslation();
  const { allowedCountries } = usePhoneConfig();
  const form = useForm<PhoneFormValues>({
    resolver: zodResolver(PhoneSchema),
    defaultValues: { phone: '' },
  });

  const handleSubmit = (data: PhoneFormValues) => {
    onSendCode(data.phone);
  };

  return (
    <div className="flex w-full max-w-96 flex-col items-center gap-5">
      <div className="flex w-full flex-col items-center gap-2.5">
        <p className="w-full text-center text-xl font-semibold text-foreground lg:text-2xl">
          {t('phone.input_phone')}
        </p>

        <div className="w-full text-center text-sm font-medium leading-relaxed text-muted-foreground">
          {currentPhone ? (
            <p>
              <span>{t('phone.current_phone_is')} </span>
              <span className="font-semibold text-muted-foreground">
                {currentPhone}
              </span>
            </p>
          ) : null}
          <p>{t('phone.will_send_verification')}</p>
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
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <PhoneNumberInput
                      value={field.value as any}
                      onChange={field.onChange}
                      disabled={submitting}
                      placeholder={t('phone.enter_phone')}
                      allowedCountries={allowedCountries}
                      className="border-line"
                      trackName="settings_country_open"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button
              trackName="settings_phone_submit"
              type="submit"
              disabled={submitting}
              loading={submitting}
              className="mt-5 h-10 w-full bg-foreground text-background hover:bg-foreground/90"
            >
              {t('phone.send_verification_code')}
            </Button>
          </form>
        </Form>
      </div>
    </div>
  );
}

// Step 2: Verification code interface
function VerificationCodeStep({
  phone,
  onVerify,
  onResend,
  submitting,
  error,
  onClearError,
}: {
  phone: string;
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
            {t('phone.input_verification_code')}
          </p>

          <p className="w-full text-center text-sm font-medium text-muted-foreground">
            {t('phone.sent_code_to')}
            <span className="font-semibold text-muted-foreground">
              {formatPhone(phone)}
            </span>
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
              {t('phone.not_received')}
            </span>
            {canResend ? (
              <span
                className="cursor-pointer text-foreground hover:underline"
                onClick={() => void handleResend(onResend)}
              >
                {' '}
                {t('phone.resend')}
              </span>
            ) : (
              <span className="text-foreground">
                {' '}
                {t('phone.resend_after_seconds', { seconds: countdown })}
              </span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function PhoneValidate(props: IProps) {
  const { onFinish, currentPhone } = props;
  const { t } = useTranslation();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const captcha = useCaptcha({ scene: 'web', mode: 'popup' });

  const handleSendCode = async (phoneNumber: string) => {
    await captcha.run(async captchaVerifyParam => {
      setSubmitting(true);
      try {
        await http.post(
          '/user/phone/send-code',
          withCaptchaParam({ phone: phoneNumber }, captchaVerifyParam),
          CAPTCHA_REQUEST_CONFIG
        );
        setPhone(phoneNumber);
        setStep('code');
        setError('');
        toast.success(t('phone.code_sent'), { position: 'bottom-right' });
        return { captchaResult: true, bizResult: true };
      } catch (err) {
        // Error toast is handled automatically by http client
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
          '/user/phone/send-code',
          withCaptchaParam({ phone }, captchaVerifyParam),
          CAPTCHA_REQUEST_CONFIG
        );
        setError('');
        toast.success(t('phone.code_sent'), { position: 'bottom-right' });
        return { captchaResult: true, bizResult: true };
      } catch (err) {
        // Error toast is handled automatically by http client
        return captchaResultFromError(err);
      }
    });
    return result.bizResult === true;
  };

  const handleVerify = async (code: string) => {
    setSubmitting(true);
    setError('');
    try {
      // Use mute: true since we handle errors in UI via setError
      await http.post('/user/phone/bind', { phone, code }, { mute: true });
      toast.success(t('phone.bind_success'), { position: 'bottom-right' });
      onFinish();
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
      {step === 'phone' ? (
        <PhoneInputStep
          currentPhone={currentPhone}
          onSendCode={handleSendCode}
          submitting={submitting || captcha.running}
        />
      ) : (
        <VerificationCodeStep
          phone={phone}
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
