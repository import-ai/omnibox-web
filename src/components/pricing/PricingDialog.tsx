import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import { usePublicSiteOrigin } from '@/hooks/publicSiteContext';
import useApp from '@/hooks/useApp';
import {
  invalidateNamespaceInfo,
  useNamespaceInfo,
} from '@/hooks/useNamespaceInfo';
import useQuota from '@/hooks/useQuota';
import { NamespaceTier } from '@/interface';
import { track } from '@/lib/sendTrackEvent';
import { cn } from '@/lib/utils';

import { AddonCards, AddonDetails } from './AddonSection';
import { BenefitTable } from './BenefitTable';
import {
  type AddonSku,
  clampAddonQuantity,
  formatYuan,
  type PricingRequest,
  remainingCreditsMicro,
  type UpgradePlanId,
  upgradeTabKey,
} from './catalog';
import { buildCheckoutUrl, productsForSelection } from './checkoutQuote';
import { featurePrice, startAlipayBrowserPayment } from './h5Checkout';
import { Agreement, PaymentPanel } from './PaymentPanel';
import { PaymentSheet } from './PaymentSheet';
import { PlanScroller } from './PlanScroller';
import { type PricingDismissReason, usePricing } from './pricingContext';
import { PromoField } from './PromoField';
import { useCheckoutQuote } from './useCheckoutQuote';
import { usePaymentSession } from './usePaymentSession';
import { startWechatH5Payment } from './wechatH5';

export function PricingDialog() {
  const { request, hidePricing } = usePricing();
  if (!request) return null;
  return (
    <PricingDialogBody
      key={request.id}
      request={request}
      onClose={hidePricing}
    />
  );
}

export function PricingDialogBody({
  request,
  onClose,
}: {
  request: PricingRequest;
  onClose: (reason?: PricingDismissReason) => void;
}) {
  const { t, i18n } = useTranslation();
  const { namespace } = useNamespaceInfo(request.namespaceId);
  const { data: usage, refresh } = useQuota(request.namespaceId);
  const { showPricingSuccess } = usePricing();
  const [tab, setTab] = useState(request.tab);
  const tabEntrance = cn(
    'motion-safe:animate-in motion-safe:fade-in-50 motion-safe:duration-150 motion-safe:ease-out',
    tab === 'upgrade'
      ? 'motion-safe:slide-in-from-left-2'
      : 'motion-safe:slide-in-from-right-2'
  );
  const [planId, setPlanId] = useState<UpgradePlanId>(
    request.initialPlan ?? 'yearly'
  );
  const app = useApp();
  const origin = usePublicSiteOrigin();
  const [desktop, setDesktop] = useState(
    () => window.matchMedia?.('(min-width: 48rem)').matches ?? false
  );
  const [quantities, setQuantities] = useState<Record<AddonSku, number>>({
    credits: request.initialAddons?.credits ?? 0,
    storage: request.initialAddons?.storage ?? 0,
  });
  const [sheetOpen, setSheetOpen] = useState(false);
  const dismissReason = useRef<PricingDismissReason>('outside');

  const addonUnselected =
    tab === 'addon' && !quantities.credits && !quantities.storage;
  const autoRenewal = tab === 'upgrade' && planId === 'monthly_auto';
  const renewal =
    namespace?.tier === NamespaceTier.PREMIUM && !namespace.expired;
  const checkout = useCheckoutQuote(
    i18n.language,
    {
      tab,
      planId,
      renewal,
      quantities,
    },
    request.namespaceId
  );
  const { quote, preview, promotionCode } = checkout;
  const { plan: planProduct, addon } = productsForSelection(
    checkout.products ?? [],
    renewal
  );
  const addonPrice = (sku: AddonSku) => addon && featurePrice(addon, sku);
  const unitPrice = (sku: AddonSku) => {
    const cents = addonPrice(sku)?.unit_price;
    return cents ? cents / 100 : undefined;
  };
  const subtotal = (sku: AddonSku) => {
    const row = preview?.items.find(
      item => item.price_id === addonPrice(sku)?.id
    );
    return row && row.total / 100;
  };
  const ready = !!(quote && preview && namespace?.tier && !checkout.pending);
  const [wasDesktop, setWasDesktop] = useState(desktop);
  useEffect(() => {
    if (desktop) setWasDesktop(true);
  }, [desktop]);
  const session = usePaymentSession(
    request.namespaceId,
    (desktop || wasDesktop) && !!origin?.startsWith('https://'),
    autoRenewal,
    () => {
      invalidateNamespaceInfo(request.namespaceId);
      app.fire('namespaces_refetch');
      void refresh({ force: true });
      showPricingSuccess();
    }
  );
  const amount = addonUnselected
    ? 0
    : preview
      ? preview.final_amount / 100
      : undefined;
  const url =
    ready && quote && preview && origin && session.code
      ? buildCheckoutUrl(
          origin,
          i18n.language,
          request.namespaceId,
          request.entry,
          quote,
          session.code,
          preview,
          promotionCode
        )
      : undefined;
  const quoteFailed = !addonUnselected && (quote === null || preview === null);
  const issue =
    session.issue ??
    (quoteFailed
      ? 'create'
      : !origin?.startsWith('https://')
        ? 'origin'
        : !namespace?.tier && checkout.products
          ? 'create'
          : undefined);
  const settlementIssue =
    issue === 'fulfillment_failed' || issue === 'checkout_settlement';
  const failed =
    settlementIssue || issue === 'failed' || issue === 'checkout_failed';
  useEffect(() => {
    if (failed)
      void track('pricing_payment_failed_view', {
        namespace_id: request.namespaceId,
        reason: issue,
      }).catch(() => undefined);
  }, [failed, issue, request.namespaceId]);
  const locked = session.locked;
  const payLabelKey =
    tab === 'addon'
      ? 'pricing.payment.pay_addon'
      : planId === 'monthly_auto'
        ? 'pricing.payment.pay_auto'
        : 'pricing.payment.pay_upgrade';
  const tier = namespace?.tier ?? NamespaceTier.BASIC;
  const upgradeLabel = t(upgradeTabKey(namespace));
  const remaining = useMemo(() => {
    if (!usage) return undefined;
    const micro = remainingCreditsMicro(usage.agent_credits);
    return (micro / 1_000_000).toLocaleString(i18n.language, {
      maximumFractionDigits: 2,
    });
  }, [i18n.language, usage]);
  const tierLabel = namespace?.expired
    ? t('namespace.tier.expired')
    : t(
        tier === NamespaceTier.PREMIUM
          ? 'namespace.tier.premium'
          : 'namespace.tier.basic'
      );

  useEffect(() => {
    void track('pricing_view', {
      namespace_id: request.namespaceId,
      entry: request.entry,
      tab: request.tab,
    }).catch(() => undefined);
  }, [request.entry, request.namespaceId, request.tab]);

  useEffect(() => {
    const started = Date.now();
    void track('pricing_tab_view', {
      namespace_id: request.namespaceId,
      entry: request.entry,
      tab,
    }).catch(() => undefined);
    return () => {
      void track('pricing_tab_dwell', {
        namespace_id: request.namespaceId,
        entry: request.entry,
        tab,
        duration_ms: Date.now() - started,
      }).catch(() => undefined);
    };
  }, [request.entry, request.namespaceId, tab]);

  const selectPlan = (id: UpgradePlanId) => {
    if (locked) return;
    if (id !== planId) checkout.clear();
    setPlanId(id);
    void track('pricing_plan_select', {
      namespace_id: request.namespaceId,
      plan: id,
    }).catch(() => undefined);
  };

  const changeQuantity = (sku: AddonSku, quantity: number) => {
    if (locked || quantities[sku] === quantity) return;
    const next = clampAddonQuantity(quantity);
    if (next !== quantities[sku]) checkout.clear();
    setQuantities(current => ({ ...current, [sku]: next }));
    void track('pricing_addon_change', {
      namespace_id: request.namespaceId,
      sku,
      quantity: next,
    }).catch(() => undefined);
  };

  const redeem = async () => {
    const result = await checkout.redeem();
    if (!result) return;
    void track('pricing_promo_redeem', {
      namespace_id: request.namespaceId,
      result,
    }).catch(() => undefined);
  };

  useEffect(() => {
    if (!window.matchMedia) return;
    const desktop = window.matchMedia('(min-width: 48rem)');
    const closeOnDesktop = () => {
      setDesktop(desktop.matches);
      if (desktop.matches) setSheetOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  const openSheet = () => {
    setSheetOpen(true);
    void track('pricing_pay_sheet_view', {
      namespace_id: request.namespaceId,
      tab,
      amount,
    }).catch(() => undefined);
  };

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose(dismissReason.current);
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onEscapeKeyDown={() => {
          dismissReason.current = 'escape';
        }}
        onPointerDownOutside={() => {
          dismissReason.current = 'outside';
        }}
        className="pricing-light top-0 left-0 flex h-dvh max-h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none bg-background p-0 ring-1 ring-slate-200 sm:max-w-none md:top-1/2 md:left-1/2 md:h-[min(685px,calc(100dvh-2rem))] md:w-[min(930px,calc(100vw-2rem))] md:max-w-[min(930px,calc(100vw-2rem))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[8px]"
      >
        <DialogTitle className="sr-only">{upgradeLabel}</DialogTitle>
        <DialogDescription className="sr-only">
          {t('pricing.benefits.title')}
        </DialogDescription>
        <header className="flex items-center gap-3 px-4 pt-[22px] pr-3.5 md:h-[67px] md:shrink-0 md:px-[38px] md:pt-[17px]">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 md:flex-none md:gap-[13px]">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-neutral-900 text-sm font-semibold text-neutral-50 md:size-[25px] md:text-xs">
              {namespace?.name?.charAt(0)?.toUpperCase() || '·'}
            </div>
            <div className="min-w-0 md:max-w-[220px]">
              <p className="truncate text-[15px] font-semibold leading-[22px] text-foreground md:text-xs md:leading-4">
                {namespace?.name}
              </p>
              <p className="mt-0.5 truncate text-xs leading-[18px] font-normal text-[#171717] md:text-[10px] md:leading-[14px]">
                <span className="md:hidden">
                  {tierLabel}
                  {' | '}
                  {t('pricing.remaining')} {remaining ?? '—'}
                </span>
                <span className="hidden md:inline">{tierLabel}</span>
              </p>
            </div>
          </div>
          <div className="hidden shrink-0 items-center gap-3 text-[13px] leading-[18px] text-[#171717] md:flex">
            <span aria-hidden className="h-4 w-px bg-neutral-900" />
            <span className="flex items-center gap-1.5">
              <span className="font-normal">{t('pricing.remaining')}</span>
              <span className="font-bold">{remaining ?? '—'}</span>
            </span>
          </div>
          <div className="hidden flex-1 md:block" />
          <button
            type="button"
            aria-label={t('close')}
            onClick={() => {
              dismissReason.current = 'close';
              onClose('close');
            }}
            className="flex size-8 shrink-0 items-center justify-center text-foreground"
          >
            <X className="size-4 md:size-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 md:px-7 md:pb-3">
          <div
            inert={locked}
            role="tablist"
            className="relative mt-3.5 flex h-10 rounded-full bg-neutral-100 p-1 md:mt-2"
          >
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-background motion-safe:transition-transform motion-safe:duration-180 motion-safe:ease-out',
                tab === 'addon' && 'translate-x-full'
              )}
            />
            <TabButton
              selected={tab === 'upgrade'}
              onClick={() => {
                if (locked) return;
                if (tab !== 'upgrade') checkout.clear();
                setTab('upgrade');
                setSheetOpen(false);
              }}
            >
              {upgradeLabel}
            </TabButton>
            <TabButton
              selected={tab === 'addon'}
              onClick={() => {
                if (locked) return;
                if (tab !== 'addon') checkout.clear();
                setTab('addon');
                setSheetOpen(false);
              }}
            >
              {t('pricing.tabs.addon')}
            </TabButton>
          </div>

          <div key={tab} inert={locked} className={tabEntrance}>
            {tab === 'upgrade' ? (
              <PlanScroller
                prices={planProduct?.prices}
                selectedId={planId}
                onSelect={selectPlan}
              />
            ) : (
              <AddonCards
                unitPrices={{
                  credits: unitPrice('credits'),
                  storage: unitPrice('storage'),
                }}
                quantities={quantities}
                onChange={changeQuantity}
              />
            )}
          </div>

          <div className="grid gap-x-5 gap-y-6 md:grid-cols-[minmax(0,1fr)_300px] md:items-start md:gap-x-[30px] md:pr-2">
            <div key={tab} className={cn('order-2 md:order-1', tabEntrance)}>
              {tab === 'upgrade' ? (
                <BenefitTable />
              ) : (
                <AddonDetails
                  subtotals={{
                    credits: subtotal('credits'),
                    storage: subtotal('storage'),
                  }}
                  quantities={quantities}
                />
              )}
            </div>
            <div className="order-1 md:order-2 md:mt-[31px] md:space-y-[22px]">
              <div inert={locked}>
                <PromoField
                  value={checkout.promo}
                  error={checkout.invalid ? t('pricing.promo.invalid') : ''}
                  onChange={checkout.clear}
                  onRedeem={redeem}
                />
              </div>
              <div className="hidden md:block">
                <PaymentPanel
                  amount={amount}
                  url={url}
                  issue={issue ? t('pricing.payment.qr_' + issue) : undefined}
                  agreement={quote?.agreement}
                  phase={
                    failed ? 'failed' : locked && !issue ? 'paying' : 'idle'
                  }
                  retryDisabled={settlementIssue}
                  failureMessage={
                    failed ? t('pricing.payment.qr_' + issue) : undefined
                  }
                  blocked={addonUnselected}
                  autoRenewal={autoRenewal}
                  refreshing={session.refreshing}
                  onRefresh={session.canRefresh ? session.retry : undefined}
                  onRetry={() => {
                    if (!session.issue && !locked) checkout.retry();
                    else session.retry();
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        <footer className="min-h-[107px] bg-background px-4 pt-3 pb-4 md:hidden">
          <button
            type="button"
            disabled={locked || addonUnselected || !ready}
            onClick={openSheet}
            className="flex h-[46px] w-full items-center justify-center rounded-full bg-foreground text-[15px] font-semibold text-neutral-50 disabled:bg-neutral-300 disabled:text-neutral-500"
          >
            {addonUnselected
              ? t('pricing.payment.choose_addon')
              : t(payLabelKey, { amount: formatYuan(amount) })}
          </button>
          {quoteFailed && (
            <button
              type="button"
              className="w-full text-xs text-red-600"
              onClick={checkout.retry}
            >
              {t('pricing.payment.retry_action')}
            </button>
          )}
          <Agreement className="mt-2.5 text-center text-[11px] leading-4" />
        </footer>

        {sheetOpen && ready && amount !== undefined && !locked && (
          <div className="absolute inset-0 z-10 flex items-end bg-black/40 md:hidden">
            <button
              type="button"
              aria-label={t('close')}
              className="absolute inset-0"
              onClick={() => {
                setSheetOpen(false);
                void track('pricing_pay_sheet_close', {
                  namespace_id: request.namespaceId,
                  reason: 'outside',
                }).catch(() => undefined);
              }}
            />
            <div
              className={cn(
                'relative z-10 flex max-h-full w-full flex-col rounded-t-[24px] bg-[#f8fafc] px-4 pt-[9px] pb-4',
                autoRenewal
                  ? 'h-[409px]'
                  : 'h-[369px] has-[[data-payment-note]]:h-[389px]'
              )}
            >
              <button
                type="button"
                aria-label={t('close')}
                onClick={() => {
                  setSheetOpen(false);
                  void track('pricing_pay_sheet_close', {
                    namespace_id: request.namespaceId,
                    reason: 'close',
                  }).catch(() => undefined);
                }}
                className="absolute top-[11px] right-2 z-10 flex size-8 items-center justify-center text-[#171717]"
              >
                <X className="size-4" />
              </button>
              <div className="mx-auto mb-[25px] h-1 w-[39px] shrink-0 rounded-[2px] bg-slate-300" />
              <PaymentSheet
                key={`${tab}-${planId}`}
                title={t(
                  tab === 'addon'
                    ? 'pricing.payment.titles.addon'
                    : `pricing.payment.titles.${planId}`
                )}
                amount={amount}
                canPay={tab === 'upgrade' || amount > 0}
                autoRenewal={autoRenewal}
                onWechatPay={
                  autoRenewal &&
                  quote?.auto &&
                  preview &&
                  window.location.protocol === 'https:' &&
                  !/micromessenger/i.test(navigator.userAgent)
                    ? () =>
                        startWechatH5Payment({
                          namespaceId: request.namespaceId,
                          quote,
                          preview,
                          promotionCode,
                          entry: request.entry,
                        })
                    : undefined
                }
                onAlipayPay={() => {
                  const returnUrl = new URL(window.location.href);
                  returnUrl.searchParams.set('payment_method', 'alipay');
                  return startAlipayBrowserPayment({
                    promotionCode,
                    locale: i18n.language,
                    namespaceId: request.namespaceId,
                    entry: request.entry,
                    returnUrl: returnUrl.toString(),
                    selection: {
                      tab,
                      planId,
                      renewal:
                        namespace?.tier === NamespaceTier.PREMIUM &&
                        !namespace.expired,
                      quantities,
                    },
                  });
                }}
              />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TabButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={cn(
        'relative h-8 flex-1 rounded-full text-xs leading-[18px] font-semibold motion-safe:transition-colors motion-safe:duration-150 md:text-sm md:leading-[17px]',
        selected ? 'text-foreground' : 'text-muted-foreground'
      )}
    >
      {children}
    </button>
  );
}
