import { lazy, Suspense, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import logoSvg from '@/assets/logo.svg';
import { LanguageToggle } from '@/components/toggle/LanguageToggle';
import { ThemeToggle } from '@/components/toggle/ThemeToggle';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { cn } from '@/lib/utils';
import {
  isEditableElement,
  KEYBOARD_INSET_CHANGE_EVENT,
} from '@/lib/visualViewport';

const AppDownload = lazy(() => import('./components/appDownload/AppDownload'));

interface WrapperPageProps {
  showAppDownload?: boolean;
  useCard?: boolean;
  /** `bare` renders only the full-screen scroll container with no header or toggles. */
  layout?: 'card' | 'split' | 'bare';
  contentClassName?: string;
  /** The card layout's brand link (logo + product name). */
  showLogo?: boolean;
  /** The card layout's language/theme toggles. */
  showToggles?: boolean;
  mobileLanguageOnly?: boolean;
  /** Vertical alignment of the card layout's content. */
  contentAlign?: 'center' | 'start' | 'golden';
  extra?: React.ReactNode;
  children: React.ReactNode;
}

function scrollFocusedFieldIntoView(scroller: HTMLElement) {
  const active = document.activeElement;
  if (
    !isEditableElement(active) ||
    !(active instanceof HTMLElement) ||
    !scroller.contains(active)
  ) {
    return;
  }
  active.scrollIntoView({ block: 'center', inline: 'nearest' });
}

export default function WrapperPage(props: WrapperPageProps) {
  const {
    useCard = true,
    layout = 'card',
    showLogo = true,
    showToggles = true,
    contentAlign = 'center',
    extra,
    children,
    showAppDownload = false,
  } = props;
  const { t, i18n } = useTranslation();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentClassName = cn(
    'flex w-full flex-col gap-6',
    layout === 'split' ? 'max-w-xs' : 'max-w-sm',
    props.contentClassName
  );
  const logo = (
    <a
      data-product-button="auth_header_brand_home_button"
      href={i18n.language.includes('zh') ? '/zh-cn' : '/'}
      className="flex items-center gap-2 font-medium text-foreground"
    >
      <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <img src={logoSvg} alt="OmniBox Logo" className="size-6" />
      </div>
      {t('login.product_name')}
    </a>
  );
  const toggles = (
    <div className="flex justify-end gap-2">
      <LanguageToggle />
      {props.mobileLanguageOnly ? (
        <div className="hidden md:block">
          <ThemeToggle />
        </div>
      ) : (
        <ThemeToggle />
      )}
    </div>
  );

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;

    const onFocusIn = () => {
      requestAnimationFrame(() => scrollFocusedFieldIntoView(scroller));
    };
    const onKeyboardInset = () => scrollFocusedFieldIntoView(scroller);

    scroller.addEventListener('focusin', onFocusIn);
    document.addEventListener(KEYBOARD_INSET_CHANGE_EVENT, onKeyboardInset);
    return () => {
      scroller.removeEventListener('focusin', onFocusIn);
      document.removeEventListener(
        KEYBOARD_INSET_CHANGE_EVENT,
        onKeyboardInset
      );
    };
  }, []);

  if (layout === 'bare') {
    return (
      <div
        ref={scrollerRef}
        className="absolute inset-0 overflow-y-auto bg-background"
      >
        {children}
      </div>
    );
  }

  if (layout === 'split') {
    return (
      <div
        ref={scrollerRef}
        className="auth-split absolute inset-0 overflow-y-auto bg-background"
      >
        <div className="flex min-h-full flex-col gap-4 p-6 md:p-10">
          <div className="flex shrink-0 items-center justify-between gap-2">
            {logo}
            {toggles}
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-6 py-8">
            <div className={contentClassName}>
              {children}
              {extra && <div className="mt-6">{extra}</div>}
            </div>
          </div>
        </div>
        {showAppDownload && (
          <Suspense fallback={null}>
            <AppDownload />
          </Suspense>
        )}
      </div>
    );
  }

  return (
    <div
      ref={scrollerRef}
      className="absolute inset-0 overflow-y-auto bg-muted"
    >
      {/* Center the brand and content at 38.2% when they fit; tall forms grow below the toolbar. */}
      <div
        className={
          contentAlign === 'golden'
            ? 'relative flex min-h-[76.4dvh] flex-col px-6 py-16 md:px-10 md:py-20'
            : 'flex min-h-full flex-col gap-6 p-6 md:p-10'
        }
      >
        {showToggles &&
          (contentAlign === 'golden' ? (
            <div className="absolute top-6 right-6 md:top-10 md:right-10">
              {toggles}
            </div>
          ) : (
            toggles
          ))}
        <div
          className={cn(
            'flex flex-1 flex-col items-center gap-6',
            contentAlign === 'start' ? 'justify-start' : 'justify-center'
          )}
        >
          {showLogo && <div className="flex gap-2">{logo}</div>}
          {useCard ? (
            <div className={contentClassName}>
              <Card>
                <CardHeader className="hidden">
                  <CardTitle></CardTitle>
                  <CardDescription></CardDescription>
                </CardHeader>
                <CardContent>{children}</CardContent>
              </Card>
              {extra}
            </div>
          ) : (
            <div className={contentClassName}>
              {children}
              {extra}
            </div>
          )}
        </div>
        {showAppDownload && (
          <Suspense fallback={null}>
            <AppDownload />
          </Suspense>
        )}
      </div>
    </div>
  );
}
