import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { http } from '@/lib/request';
import { track } from '@/lib/sendTrackEvent';
import type { MeNamespaceResponseDto } from '@/lib/useNamespaceRole';

import type { PricingRequest, ShowPricingOptions } from './catalog';
import { PricingContext, type PricingDismissReason } from './pricingContext';
import { PricingDialog } from './PricingDialog';
import { PricingSuccessDialog } from './PricingSuccessDialog';
import {
  clearWechatReturn,
  currentWechatOrder,
  openWechatLink,
  returnedWechatCheckout,
  type WechatCheckout,
} from './wechatH5';
import { WechatH5Dialog } from './WechatH5Dialog';

export function PricingProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PricingRequest | null>(null);
  const [wechat, setWechat] = useState(returnedWechatCheckout);
  const [successNamespaceId, setSuccessNamespaceId] = useState<string | null>(
    null
  );
  const { t } = useTranslation();
  const nextId = useRef(0);
  const pending = useRef<{
    namespaceId: string;
    uid: string | null;
    path: string;
    options: ShowPricingOptions;
  } | null>(null);

  useEffect(
    () => () => {
      pending.current = null;
    },
    []
  );
  const requestRef = useRef<PricingRequest | null>(null);
  requestRef.current = request;

  const hidePricing = useCallback(
    (reason: PricingDismissReason = 'outside') => {
      pending.current = null;
      const current = requestRef.current;
      if (!current) return;
      void track('pricing_dialog_close', {
        reason,
        namespace_id: current.namespaceId,
        entry: current.entry,
        tab: current.tab,
      }).catch(() => undefined);
      setRequest(null);
    },
    []
  );

  const showPricing = useCallback(
    async (options: ShowPricingOptions) => {
      const { namespaceId } = options;
      const uid = localStorage.getItem('uid');
      const path = window.location.pathname;
      const current = pending.current;
      if (
        current &&
        current.namespaceId === namespaceId &&
        current.uid === uid &&
        current.path === path
      ) {
        current.options = options;
        return;
      }

      // Check the target before mounting checkout: mounting starts the quote and QR session.
      const check = { namespaceId, uid, path, options };
      pending.current = check;
      const me: MeNamespaceResponseDto | null = await http
        .get<MeNamespaceResponseDto>(
          `namespaces/${encodeURIComponent(namespaceId)}/me`,
          {
            mute: true,
            timeout: 8000,
          }
        )
        .catch(() => null);
      if (pending.current !== check) return;
      pending.current = null;
      if (
        path !== window.location.pathname ||
        uid !== localStorage.getItem('uid')
      )
        return;

      const notice = {
        id: 'pricing-access',
        position: 'bottom-right',
        duration: 3000,
      } as const;
      if (
        !me ||
        me.namespace_id !== namespaceId ||
        me.user_id !== uid ||
        !['owner', 'admin', 'member'].includes(me.role)
      ) {
        toast.error(t('pricing.permission_failed'), notice);
        return;
      }
      if (me.role !== 'owner') {
        toast.info(t('pricing.contact_owner'), notice);
        return;
      }

      nextId.current += 1;
      setSuccessNamespaceId(null);
      setRequest({
        ...check.options,
        id: nextId.current,
        tab: check.options.tab ?? 'upgrade',
      });
    },
    [t]
  );

  const showWechatCheckout = useCallback((checkout: WechatCheckout) => {
    if (!currentWechatOrder(checkout.order))
      throw new Error('Checkout changed');
    setRequest(null);
    const opened = checkout.link && openWechatLink(checkout);
    setWechat(
      checkout.link && !opened
        ? { ...checkout, notice: 'link_error' }
        : checkout
    );
  }, []);

  const hideWechatCheckout = useCallback(() => {
    setWechat(null);
    clearWechatReturn();
  }, []);

  const showPricingSuccess = useCallback(
    (namespaceId = requestRef.current?.namespaceId) => {
      setRequest(null);
      setSuccessNamespaceId(namespaceId ?? null);
      void track('pricing_success_view', {
        namespace_id: namespaceId,
      }).catch(() => undefined);
    },
    []
  );

  const hidePricingSuccess = useCallback(() => {
    setSuccessNamespaceId(null);
  }, []);

  return (
    <PricingContext.Provider
      value={{
        request,
        showPricing,
        hidePricing,
        successNamespaceId,
        showPricingSuccess,
        showWechatCheckout,
        hidePricingSuccess,
      }}
    >
      {children}
      <PricingDialog />
      {wechat && (
        <WechatH5Dialog
          checkout={wechat}
          onClose={hideWechatCheckout}
          onSuccess={() => {
            hideWechatCheckout();
            showPricingSuccess(wechat.order.namespaceId);
          }}
        />
      )}
      <PricingSuccessDialog />
    </PricingContext.Provider>
  );
}
