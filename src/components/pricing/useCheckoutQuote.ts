import { useEffect, useRef, useState } from 'react';

import { http } from '@/lib/request';

import { checkoutQuote, type Discount } from './checkoutQuote';
import {
  type CheckoutProduct,
  type CheckoutSelection,
  productLocale,
} from './h5Checkout';

export function useCheckoutQuote(
  locale: string,
  selection: CheckoutSelection,
  namespaceId: string
) {
  const [products, setProducts] = useState<CheckoutProduct[]>();
  const [reload, setReload] = useState(0);
  const [promo, setPromo] = useState('');
  const [discount, setDiscount] = useState<Discount>();
  const [pending, setPending] = useState(false);
  const [invalid, setInvalid] = useState(false);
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
      generation.current++;
      setPending(false);
      setDiscount(undefined);
    };
  }, [locale, reload]);
  const base = products && checkoutQuote(products, selection);
  const priceId = base?.auto ? base.order.items[0].priceId : undefined;
  const [preview, setPreview] = useState<{ id: string; amount: number }>();
  useEffect(() => {
    if (!priceId) return;
    let active = true;
    http
      .get(
        'namespaces/' +
          encodeURIComponent(namespaceId) +
          '/auto-renewal/preview?price_id=' +
          encodeURIComponent(priceId),
        { mute: true, timeout: 6000 }
      )
      .then(data => {
        if (!active) return;
        const valid =
          data?.tier === 'premium' &&
          data.currency === 'CNY' &&
          Number.isSafeInteger(data.renew_amount) &&
          data.renew_amount > 0;
        setPreview({ id: priceId, amount: valid ? data.renew_amount : 0 });
      })
      .catch(() => {
        if (active) setPreview({ id: priceId, amount: 0 });
      });
    return () => {
      active = false;
      setPreview(undefined);
    };
  }, [priceId, namespaceId]);
  const quote = !base?.auto
    ? base
    : preview?.id !== priceId || !preview
      ? undefined
      : preview.amount
        ? {
            ...base,
            total: preview.amount,
            orderItems: base.orderItems.map(item => ({
              ...item,
              unitPrice: preview.amount,
            })),
          }
        : null;
  function clear(value = '') {
    generation.current++;
    setPromo(value);
    setDiscount(undefined);
    setPending(false);
    setInvalid(false);
  }
  async function redeem() {
    if (!quote || !promo.trim() || pending) return;
    const id = ++generation.current;
    const code = promo.trim();
    setPending(true);
    setInvalid(false);
    try {
      const result = await http.post(
        'promotions/validate',
        { code, orderItems: quote.orderItems, orderTotal: quote.total },
        { mute: true, timeout: 6000 }
      );
      if (id !== generation.current) return;
      if (
        !Number.isSafeInteger(result.final_amount) ||
        result.final_amount < 0 ||
        result.final_amount > quote.total
      )
        throw new Error('Invalid quote');
      setDiscount({ code, amount: Math.max(1, result.final_amount) });
      return 'valid';
    } catch {
      if (id !== generation.current) return;
      setDiscount(undefined);
      setInvalid(true);
      return 'invalid';
    } finally {
      if (id === generation.current) setPending(false);
    }
  }
  return {
    products,
    quote,
    promo,
    discount,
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
