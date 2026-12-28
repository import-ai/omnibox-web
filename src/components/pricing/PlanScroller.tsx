import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

import {
  exclusiveScrollArrow,
  type ScrollArrow,
  UPGRADE_PLAN_IDS,
  type UpgradePlanId,
} from './catalog';

const PLAN_COPY: Record<
  UpgradePlanId,
  { price: string; detail: string; daily: string }
> = {
  yearly: {
    price: 'pricing.plans.yearly_price',
    detail: 'pricing.plans.yearly_detail',
    daily: 'pricing.plans.yearly_daily',
  },
  monthly_auto: {
    price: 'pricing.plans.auto_price',
    detail: 'pricing.plans.auto_detail',
    daily: 'pricing.plans.auto_daily',
  },
  quarterly: {
    price: 'pricing.plans.quarter_price',
    detail: 'pricing.plans.quarter_detail',
    daily: 'pricing.plans.quarter_daily',
  },
  monthly: {
    price: 'pricing.plans.month_price',
    detail: 'pricing.plans.month_detail',
    daily: 'pricing.plans.month_daily',
  },
};

interface PlanScrollerProps {
  prices?: import('./h5Checkout').CheckoutPrice[];
  selectedId: UpgradePlanId;
  onSelect: (id: UpgradePlanId) => void;
}

export function PlanScroller({
  selectedId,
  onSelect,
  prices,
}: PlanScrollerProps) {
  const { t } = useTranslation();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [arrow, setArrow] = useState<ScrollArrow>(null);

  const updateArrow = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    setArrow(
      exclusiveScrollArrow({
        scrollLeft: scroller.scrollLeft,
        clientWidth: scroller.clientWidth,
        scrollWidth: scroller.scrollWidth,
      })
    );
  }, []);

  useEffect(() => {
    updateArrow();
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateArrow);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [updateArrow]);

  const revealCard = (card: HTMLElement) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const scrollerBox = scroller.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    // Keep the revealed card clear of the 32px arrow sitting on the edge.
    const clearance = 36;
    let delta = 0;
    if (cardBox.right > scrollerBox.right - 1) {
      delta = cardBox.right - scrollerBox.right + clearance;
    } else if (cardBox.left < scrollerBox.left + 1) {
      delta = cardBox.left - scrollerBox.left - clearance;
    }
    if (delta === 0) return;
    const maxScroll = scroller.scrollWidth - scroller.clientWidth;
    const next = Math.min(maxScroll, Math.max(0, scroller.scrollLeft + delta));
    scroller.scrollTo({ left: next, behavior: 'smooth' });
  };

  const scrollOne = (direction: ScrollArrow) => {
    const scroller = scrollerRef.current;
    const card = scroller?.querySelector<HTMLElement>('[data-plan-card]');
    if (!scroller || !card || !direction) return;
    const styles = window.getComputedStyle(scroller);
    const gap = Number.parseFloat(styles.columnGap || styles.gap) || 0;
    const step = card.offsetWidth + gap;
    scroller.scrollBy({
      left: direction === 'right' ? step : -step,
      behavior: 'smooth',
    });
  };

  return (
    <div className="relative md:mt-6">
      <div
        ref={scrollerRef}
        onScroll={updateArrow}
        className="flex gap-2 overflow-x-auto scroll-smooth pt-6 pb-[22px] [scrollbar-width:none] md:gap-[22px] md:py-0 [&::-webkit-scrollbar]:hidden"
      >
        {UPGRADE_PLAN_IDS.map(id => {
          const selected = id === selectedId;
          const copy = PLAN_COPY[id];
          const cents = prices?.find(
            p => p.active && p.billing_period === id
          )?.amount;
          const days = id === 'yearly' ? 372 : id === 'quarterly' ? 93 : 31;
          return (
            <button
              key={id}
              type="button"
              data-plan-card=""
              aria-pressed={selected}
              onClick={event => {
                onSelect(id);
                revealCard(event.currentTarget);
              }}
              className={cn(
                'relative flex h-[107px] w-[104px] shrink-0 flex-col overflow-hidden rounded-[8px] border text-center md:h-[118px] md:w-[200px]',
                selected
                  ? 'border-foreground bg-neutral-50'
                  : 'border-neutral-300 bg-background'
              )}
            >
              <span className="px-1 pt-5 text-xs leading-[21px] font-semibold text-foreground md:pt-7 md:text-base md:leading-6 md:font-medium">
                {t(copy.price, { value: cents ? cents / 100 : '—' })}
              </span>
              <span className="px-1 text-[11px] leading-4 font-medium text-neutral-500 md:text-base md:leading-6">
                {t(copy.detail)}
              </span>
              <span
                className={cn(
                  'absolute inset-x-0 bottom-0 flex h-[25px] items-center justify-center text-[11px] font-medium leading-4 md:text-xs md:leading-6',
                  selected
                    ? 'bg-foreground text-white'
                    : 'bg-neutral-100 text-neutral-600'
                )}
              >
                {t(copy.daily, {
                  value: cents
                    ? (Math.floor(cents / days) / 100).toFixed(2)
                    : '—',
                })}
              </span>
            </button>
          );
        })}
      </div>
      {arrow && (
        <button
          type="button"
          aria-label={t(
            arrow === 'right'
              ? 'pricing.payment.scroll_next'
              : 'pricing.payment.scroll_prev'
          )}
          onClick={() => scrollOne(arrow)}
          className={cn(
            'absolute top-1/2 z-10 flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-transparent bg-white text-neutral-800 shadow-[0_4px_12px_rgba(15,23,42,0.16)] transition-colors hover:border-blue-500 hover:text-blue-500 hover:shadow-[0_2px_6px_rgba(0,0,0,0.12)]',
            arrow === 'right' ? 'right-1' : 'left-1'
          )}
        >
          {arrow === 'right' ? (
            <ChevronRight className="size-4" strokeWidth={1.8} />
          ) : (
            <ChevronLeft className="size-4" strokeWidth={1.8} />
          )}
        </button>
      )}
    </div>
  );
}
