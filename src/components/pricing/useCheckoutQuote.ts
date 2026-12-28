import { useEffect, useMemo, useRef, useState } from 'react';

import { http } from '@/lib/request';

import {
  checkoutQuote,
  matchesPreview,
  type Preview,
  type Quote,
} from './checkoutQuote';
import {
  type CheckoutProduct,
  type CheckoutSelection,
  productLocale,
} from './h5Checkout';

async function fetchPreview(
  namespaceId: string,
  quote: Quote,
  promotionCode?: string
) {
  const data: Preview = await http.post(
    'orders/preview',
    { namespaceId, items: quote.order.items, promotionCode },
    { mute: true, timeout: 6000 }
  );
  if (!matchesPreview(quote, data)) throw new Error('Mismatched preview');
  return data;
}

export function useCheckoutQuote(
  locale: string,
  selection: CheckoutSelection,
  namespaceId: string
) {
  const [products, setProducts] = useState<CheckoutProduct[]>();
  const [reload, setReload] = useState(0);
  const [promo, setPromo] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{
    quote: Quote;
    base: Preview | null;
    discounted?: Preview;
    code?: string;
  }>();
  const generation = useRef(0);
  useEffect(() => {
    let active = true;
    http
      .get('products?locale=' + encodeURIComponent(productLocale(locale)), {
        mute: true,
        timeout: 8000,
      })
      .then(data => {
        if (active) setProducts(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setProducts([]);
      });
    return () => {
      active = false;
    };
  }, [locale, reload]);

  const { tab, planId, renewal, quantities } = selection;
  const quote = useMemo(
    () =>
      products && checkoutQuote(products, { tab, planId, renewal, quantities }),
    [products, tab, planId, renewal, quantities]
  );
  // Never expose an earlier selection's amount, even during the debounce window.
  const current = result?.quote === quote ? result : undefined;
  useEffect(() => {
    const id = ++generation.current;
    setPending(false);
    setInvalid(false);
    if (!quote) return;
    const load = async () => {
      const base = await fetchPreview(namespaceId, quote).catch(() => null);
      if (id === generation.current) setResult({ quote, base });
    };
    const timer = tab === 'addon' ? setTimeout(load, 150) : undefined;
    if (tab !== 'addon') void load();
    return () => {
      clearTimeout(timer);
      generation.current++;
    };
  }, [namespaceId, quote, tab]);

  function clear(value = '') {
    if (pending) generation.current++;
    setPromo(value);
    setInvalid(false);
    setPending(false);
    setResult(prev => prev && { quote: prev.quote, base: prev.base });
  }

  async function redeem() {
    const code = promo.trim();
    if (!quote || !current?.base || !code || pending) return;
    const id = ++generation.current;
    setPending(true);
    setInvalid(false);
    try {
      const discounted = await fetchPreview(namespaceId, quote, code);
      if (id !== generation.current) return;
      setResult({ quote, base: current.base, discounted, code });
      return 'valid';
    } catch (error) {
      if (id !== generation.current) return;
      const response = (
        error as { response?: { status: number; data?: { code?: string } } }
      ).response;
      if (
        response &&
        response.status >= 400 &&
        response.status < 500 &&
        /^(PROMOTION_|MIN_PURCHASE_AMOUNT_NOT_MET|MAX_PURCHASE_AMOUNT_EXCEEDED|NO_APPLICABLE_PRODUCTS|HAS_EXCLUDED_PRODUCTS)/i.test(
          response.data?.code ?? ''
        )
      ) {
        setInvalid(true);
        setResult({ quote, base: current.base });
        return 'invalid';
      }
      setResult({ quote, base: null });
    } finally {
      if (id === generation.current) setPending(false);
    }
  }

  return {
    products,
    quote,
    preview: current?.discounted ?? current?.base,
    promotionCode: current?.code,
    promo,
    invalid,
    pending,
    clear,
    redeem,
    retry: () => {
      clear();
      setProducts(undefined);
      setReload(n => n + 1);
    },
  };
}
