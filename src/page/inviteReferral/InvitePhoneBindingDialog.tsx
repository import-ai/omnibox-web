import { zodResolver } from '@hookform/resolvers/zod';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import * as z from 'zod';

import bindPhoneCatDark from '@/assets/inviteReferral/bindPhoneCatDark.svg';
import bindPhoneCatLight from '@/assets/inviteReferral/bindPhoneCatLight.svg';
import logoSvg from '@/assets/logo.svg';
import { Button } from '@/components/Button';
import { CaptchaMount } from '@/components/captcha/CaptchaMount';
import {
  Dialog,
  DialogDescription,
  DialogPortal,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import { PhoneNumberInput } from '@/components/phone-input';
import { formatPhone } from '@/components/phone-input/utils';
import { LanguageToggle } from '@/components/toggle/LanguageToggle';
import { ThemeToggle } from '@/components/toggle/ThemeToggle';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from '@/components/ui/Form';
import { useCaptcha } from '@/hooks/useCaptcha';
import { usePhoneConfig } from '@/hooks/usePhoneConfig';
import useTheme from '@/hooks/useTheme';
import { getOtpErrorMessage } from '@/hooks/useVerificationCode';
import {
  CAPTCHA_REQUEST_CONFIG,
  captchaResultFromError,
  withCaptchaParam,
} from '@/lib/captcha';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { phoneSchema } from '@/lib/validationSchemas';
import { OtpInput } from '@/page/user/components/OtpInput';

const PhoneSchema = z.object({
  phone: phoneSchema,
});

type PhoneFormValues = z.infer<typeof PhoneSchema>;

interface InvitePhoneBindingDialogProps {
  onBound?: () => Promise<void> | void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

export function InvitePhoneBindingDialog({
  onBound,
  onOpenChange,
  open,
}: InvitePhoneBindingDialogProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const isDark = theme.content === 'dark';
  const { allowedCountries } = usePhoneConfig();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [countdown, setCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);
  const resendPending = useRef(false);
  const [isResending, setIsResending] = useState(false);
  // `/user/phone/send-code` is captcha-protected; the web client never gets the
  // mobile "please update" grace path, so a send without a param is a hard 400.
  const captcha = useCaptcha({ scene: 'web', mode: 'popup' });

  const form = useForm<PhoneFormValues>({
    resolver: zodResolver(PhoneSchema),
    defaultValues: { phone: '' },
  });
  const { reset } = form;

  useEffect(() => {
    if (!open) return;
    setStep('phone');
    setPhone('');
    setCode('');
    setError('');
    setSubmitting(false);
    reset({ phone: '' });
  }, [open, reset]);

  useEffect(() => {
    if (!open || step !== 'code' || countdown <= 0) {
      return;
    }
    const timer = window.setTimeout(
      () => setCountdown(value => value - 1),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [open, step, countdown]);

  useEffect(() => {
    if (step === 'code' && countdown <= 0) {
      setCanResend(true);
    }
  }, [countdown, step]);

  const startCountdown = () => {
    setCountdown(60);
    setCanResend(false);
  };

  const skip = () => onOpenChange(false);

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
        setCode('');
        setError('');
        startCountdown();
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
    if (!canResend || resendPending.current || captcha.running) return;
    resendPending.current = true;
    setIsResending(true);
    try {
      await captcha.run(async captchaVerifyParam => {
        try {
          await http.post(
            '/user/phone/send-code',
            withCaptchaParam({ phone }, captchaVerifyParam),
            CAPTCHA_REQUEST_CONFIG
          );
          setError('');
          startCountdown();
          toast.success(t('phone.code_sent'), { position: 'bottom-right' });
          return { captchaResult: true, bizResult: true };
        } catch (err) {
          // Error toast is handled automatically by http client
          return captchaResultFromError(err);
        }
      });
    } finally {
      resendPending.current = false;
      setIsResending(false);
    }
  };

  const handleVerify = async () => {
    if (code.length !== 6) return;
    setSubmitting(true);
    setError('');
    try {
      await http.post('/user/phone/bind', { phone, code }, { mute: true });
      toast.success(t('phone.bind_success'), { position: 'bottom-right' });
      await onBound?.();
      onOpenChange(false);
    } catch (err) {
      setError(getOtpErrorMessage(err, t));
      setSubmitting(false);
    }
  };

  const sending = submitting || captcha.running;
  const canBind = code.length === 6 && !submitting;

  return (
    <Dialog
      open={open}
      onOpenChange={nextOpen => {
        if (nextOpen) onOpenChange(true);
      }}
    >
      <DialogPortal>
        <DialogPrimitive.Content
          data-product-dialog="referral_phone_binding_dialog"
          className="fixed inset-0 z-50 flex h-full w-full max-w-none translate-x-0 translate-y-0 flex-col overflow-y-auto rounded-none border-0 bg-background p-4 shadow-none outline-hidden"
          onOpenAutoFocus={event => event.preventDefault()}
          onCloseAutoFocus={event => event.preventDefault()}
          onPointerDownOutside={event => event.preventDefault()}
          onInteractOutside={event => event.preventDefault()}
          onEscapeKeyDown={event => event.preventDefault()}
        >
          <DialogTitle className="sr-only">
            {t('inviteReferral.phoneBinding.title')}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('inviteReferral.phoneBinding.bubble')}
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <LanguageToggle />
            <ThemeToggle />
          </div>
          <div className="flex flex-1 flex-col items-center px-0 py-6 sm:justify-center">
            <div className="relative my-auto w-full max-w-[510px] shrink-0">
              <div className="mb-8 flex justify-center items-center gap-2 font-medium text-black dark:text-white sm:absolute sm:bottom-full sm:left-1/2 sm:mb-[148px] sm:-translate-x-1/2">
                <div className="flex items-center justify-center rounded-md bg-primary text-primary-foreground">
                  <img src={logoSvg} alt="" className="size-6" />
                </div>
                {t('login.product_name')}
              </div>
              <div
                className={cn(
                  'relative w-full min-w-0 rounded-[18px] bg-popover shadow-lg',
                  step === 'phone' ? 'min-h-[316px]' : 'min-h-[309px]'
                )}
              >
                <button
                  type="button"
                  className="absolute right-[18px] top-[15px] z-30 text-[14px] font-normal leading-[23px] text-muted-foreground hover:text-foreground"
                  onClick={event => {
                    trackButtonClick('invite_referral_phone_close');
                    const handleClick = skip;
                    if (typeof handleClick === 'function') {
                      (handleClick as (value?: typeof event) => void)(event);
                    }
                  }}
                >
                  {t('inviteReferral.phoneBinding.skip')}
                </button>
                {step === 'phone' ? (
                  <>
                    {/* The header ends at the input edge and clips the cat there. */}
                    <div className="relative mx-5 flex items-end gap-2 overflow-hidden pt-16 sm:mx-auto sm:min-h-[146px] sm:w-[335px] sm:items-start sm:pl-[120px] sm:pt-[53px]">
                      <img
                        src={isDark ? bindPhoneCatDark : bindPhoneCatLight}
                        alt=""
                        width={isDark ? 95 : 89}
                        height={isDark ? 99 : 93}
                        className={cn(
                          'pointer-events-none h-24 w-[84px] shrink-0 translate-y-6 object-contain object-bottom sm:absolute sm:translate-y-0',
                          isDark
                            ? 'sm:-bottom-[27px] sm:left-[9px] sm:h-[99px] sm:w-[95px]'
                            : 'sm:-bottom-[24px] sm:left-[12px] sm:h-[93px] sm:w-[89px]'
                        )}
                      />
                      <div className="relative mb-4 min-w-0 flex-1 sm:mb-0 sm:max-w-[207px]">
                        <svg
                          aria-hidden
                          viewBox="0 0 207.054 71.424"
                          preserveAspectRatio="none"
                          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                        >
                          <path
                            d="M43.9105 0.5H171.694C190.946 0.500113 206.554 16.1076 206.554 35.3604C206.554 54.5161 191.097 70.0831 171.942 70.2197L73.2396 70.9229L57.2894 70.9189L41.6292 70.9131L7.17804 70.9014C1.78122 70.8993 -1.37783 64.8212 1.72198 60.4033L6.98175 52.9062C8.55904 50.6582 9.34822 47.9514 9.22491 45.208L8.86261 37.1582C7.9647 17.1844 23.9165 0.5 43.9105 0.5Z"
                            className="fill-popover stroke-border"
                            strokeWidth={1}
                          />
                        </svg>
                        <p className="relative py-4 pl-6 pr-4 text-sm font-medium leading-[18px] text-muted-foreground sm:min-h-[71px] sm:pl-[41px] sm:pr-5 dark:text-foreground">
                          {t('inviteReferral.phoneBinding.bubble')}
                        </p>
                      </div>
                    </div>
                    <Form {...form}>
                      <form
                        className="mx-5 min-w-0 pb-5 sm:mx-auto sm:w-[335px]"
                        onSubmit={form.handleSubmit(
                          values => void handleSendCode(values.phone)
                        )}
                      >
                        <FormField
                          control={form.control}
                          name="phone"
                          render={({ field }) => (
                            <FormItem>
                              <FormControl>
                                <PhoneNumberInput
                                  value={field.value as never}
                                  onChange={field.onChange}
                                  trackName="invite_referral_country_open"
                                  disabled={sending}
                                  placeholder={t('phone.enter_phone')}
                                  allowedCountries={allowedCountries}
                                  variant="bind"
                                  className="h-[52px] rounded-lg border-input bg-background opacity-100 focus-within:ring-0 disabled:opacity-100 [&_input]:min-w-0 [&_input]:text-base sm:[&_input]:text-[14px] disabled:[&_input]:opacity-100"
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                        <Button
                          trackName="invite_referral_phone_submit"
                          type="submit"
                          className="mt-5 h-[49px] w-full rounded-lg bg-primary text-[14px] font-medium"
                          loading={sending}
                          disabled={sending}
                        >
                          {t('phone.send_verification_code')}
                        </Button>
                        <p className="mt-2.5 text-center text-[10px] leading-[18px] text-muted-foreground">
                          {t('phone.will_send_verification')}
                        </p>
                      </form>
                    </Form>
                  </>
                ) : (
                  <div className="flex min-h-[309px] w-full flex-col pb-5 pt-6">
                    <h2 className="pl-7 pr-20 text-[18px] font-bold leading-normal text-foreground">
                      {t('phone.input_verification_code')}
                    </h2>
                    <div className="mx-auto flex w-full max-w-[335px] flex-col px-4 sm:px-0">
                      <p className="mt-8 text-center text-[15px] font-normal leading-[23px] text-muted-foreground">
                        {t('phone.sent_code_to')}
                        <span className="font-bold">{formatPhone(phone)}</span>
                      </p>
                      <div className="mt-4 flex min-h-[56px] items-center justify-center">
                        <OtpInput
                          value={code}
                          disabled={submitting}
                          error={error}
                          errorAlign="center"
                          onChange={value => {
                            setCode(value);
                            if (error) setError('');
                          }}
                        />
                      </div>
                      <Button
                        trackName="invite_referral_phone_confirm"
                        type="button"
                        className="mt-[30px] h-[49px] w-full rounded-lg bg-primary text-[15px] font-medium leading-[23px]"
                        loading={submitting}
                        disabled={!canBind}
                        onClick={() => void handleVerify()}
                      >
                        {t('inviteReferral.phoneBinding.submit')}
                      </Button>
                      <p className="mt-2.5 text-center text-[12px] font-normal leading-[18px]">
                        <span className="text-muted-foreground">
                          {t('phone.not_received')}
                        </span>
                        {canResend ? (
                          <button
                            type="button"
                            className="font-medium text-foreground hover:underline"
                            onClick={event => {
                              trackButtonClick('invite_referral_phone_retry');
                              const handleClick = () => void handleResendCode();
                              if (typeof handleClick === 'function') {
                                (handleClick as (value?: typeof event) => void)(
                                  event
                                );
                              }
                            }}
                            disabled={isResending || captcha.running}
                          >
                            {t('phone.resend')}
                          </button>
                        ) : (
                          <span className="font-medium text-foreground">
                            {t('phone.resend_after_seconds', {
                              seconds: countdown,
                            })}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          {/* The SDK renders its challenge on <body>; this only has to exist.
              The dialog already prevents every outside-interaction dismissal
              (onPointerDownOutside / onInteractOutside above), so clicks on the
              slider cannot tear this dialog down, and the `body > aliyunCaptcha`
              rule in src/index.css restores pointer events on the popup. */}
          <CaptchaMount captcha={captcha} />
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
