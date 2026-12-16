'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Star,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { MenuItemImage } from '@/components/menu/MenuItemImage';
import { LiveEtaBadge } from '@/components/student/LiveEtaBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  filterMenuItems,
  getCategoryLabel,
  getEffectiveItemAvailability,
  getPreBookingLabel,
} from '@/lib/domain/menu';
import {
  calculateCartQueueEta,
  calculateItemPreviewEta,
} from '@/lib/domain/scheduling';
import { FALLBACK_MENU_ITEMS, subscribeMenuItems } from '@/lib/firebase/menuService';
import { subscribeQueueState } from '@/lib/firebase/orderService';
import {
  buildItemRatingMap,
  subscribeAllRatings,
} from '@/lib/firebase/ratingService';
import {
  DEFAULT_MANUAL_ACTIVE_LIMIT,
  resolveEffectiveQueueState,
} from '@/lib/firebase/queueHelpers';
import { computeCartTotals, useCartStore } from '@/lib/store/cartStore';
import {
  MENU_CATEGORIES,
  type MenuCategory,
  type MenuItemDoc,
  type QueueStateDoc,
  type RatingDoc,
} from '@/types/firestore';

export function StudentMenuCatalog({
  isAuthenticated,
}: {
  isAuthenticated: boolean;
}) {
  const { locale } = useAppPreferences();
  const [liveItems, setLiveItems] = useState<MenuItemDoc[]>(FALLBACK_MENU_ITEMS);
  const [queueState, setQueueState] = useState<QueueStateDoc | null>(null);
  const [ratings, setRatings] = useState<RatingDoc[]>([]);
  const [mountedNowMs, setMountedNowMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState<'All' | MenuCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [vegOnly, setVegOnly] = useState(true);
  const [availableNowOnly, setAvailableNowOnly] = useState(false);
  const [preBookRecommendedOnly, setPreBookRecommendedOnly] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const {
    items: cartItems,
    addItem,
    incrementItem,
    decrementItem,
    removeItem,
    clearCart,
  } = useCartStore();

  useEffect(() => {
    setMountedNowMs(Date.now());
    const id = window.setInterval(() => setMountedNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }

    const unsubscribeMenu = subscribeMenuItems(
      (docs) => {
        setLiveItems(docs.length > 0 ? docs : FALLBACK_MENU_ITEMS);
        setLoading(false);
      },
      () => {
        setLiveItems(FALLBACK_MENU_ITEMS);
        setLoading(false);
      }
    );

    const unsubscribeQueue = subscribeQueueState(
      (qDoc) => {
        setQueueState(qDoc);
      },
      () => {}
    );

    const unsubscribeRatings = subscribeAllRatings((rows) => {
      setRatings(rows);
    });

    return () => {
      unsubscribeMenu();
      unsubscribeQueue();
      unsubscribeRatings();
    };
  }, [isAuthenticated]);

  const ratingMap = useMemo(() => buildItemRatingMap(ratings), [ratings]);
  const catalogItems: MenuItemDoc[] = liveItems;

  const catalogMap = useMemo(() => {
    const map = new Map<string, MenuItemDoc>();
    for (const item of catalogItems) {
      map.set(item.id, item);
    }
    return map;
  }, [catalogItems]);

  const resolvedQueue = useMemo(
    () => resolveEffectiveQueueState(queueState, DEFAULT_MANUAL_ACTIVE_LIMIT),
    [queueState]
  );

  const etaContext = useMemo(
    () => ({
      kitchenDelayMinutes: resolvedQueue.kitchenDelayMinutes,
      queueStatus: resolvedQueue.queueStatus,
      busyReason: resolvedQueue.busyReason,
      delayNote: resolvedQueue.delayNote,
      nowMs: mountedNowMs ?? 0,
    }),
    [
      resolvedQueue.kitchenDelayMinutes,
      resolvedQueue.queueStatus,
      resolvedQueue.busyReason,
      resolvedQueue.delayNote,
      mountedNowMs,
    ]
  );

  const filteredItems = useMemo(
    () =>
      filterMenuItems(catalogItems, {
        category: selectedCategory,
        searchQuery,
        vegOnly,
        availableNowOnly,
        preBookRecommendedOnly,
      }),
    [
      catalogItems,
      selectedCategory,
      searchQuery,
      vegOnly,
      availableNowOnly,
      preBookRecommendedOnly,
    ]
  );

  const cartTotals = useMemo(() => computeCartTotals(cartItems), [cartItems]);

  const cartEta = useMemo(() => {
    const items = cartItems.map((entry) => {
      const live = catalogMap.get(entry.itemId);
      return {
        itemId: entry.itemId,
        name: entry.name,
        prepType: live?.prepType ?? entry.prepType,
        availabilityStatus: live?.availabilityStatus ?? 'AVAILABLE',
        qty: entry.qty,
        batchSize: live?.batchSize ?? entry.batchSize ?? 1,
        batchTimeMinutes: live?.batchTimeMinutes ?? entry.batchTimeMinutes ?? 5,
        bufferMinutes: live?.bufferMinutes ?? entry.bufferMinutes ?? 2,
      };
    });
    return calculateCartQueueEta(resolvedQueue.pendingQtyByItem, items, etaContext);
  }, [cartItems, catalogMap, resolvedQueue.pendingQtyByItem, etaContext]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of cartItems) {
      map.set(c.itemId, c.qty);
    }
    return map;
  }, [cartItems]);

  const handleAdd = (item: MenuItemDoc) => {
    const res = addItem(item);
    if (!res.ok && res.reason) {
      toast.warning(res.reason);
    }
  };

  const handleIncrement = (item: MenuItemDoc) => {
    const effective = getEffectiveItemAvailability(item, null);
    const maxQty =
      effective.status === 'LIMITED'
        ? (effective.limitedQtyRemaining ?? 0)
        : undefined;
    const res = incrementItem(item.id, maxQty);
    if (!res.ok && res.reason) {
      toast.warning(res.reason);
    }
  };

  const busyOrDelayActive =
    resolvedQueue.queueStatus === 'BUSY' || resolvedQueue.kitchenDelayMinutes > 0;

  return (
    <div className="space-y-5 pb-24">
      {/* Clean Header & Cart Summary */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-4 sm:p-5 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-bold sm:text-3xl">
            {locale === 'hi' ? 'आज का कैंटीन मेनू' : "Today's Canteen Menu"}
          </h1>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            {locale === 'hi'
              ? 'शुद्ध शाकाहारी कैंपस व्यंजन, ताज़ा तैयार।'
              : 'Fresh pure vegetarian dishes prepared to order.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {cartItems.length > 0 && (
            <LiveEtaBadge
              label={
                cartEta.kind === 'INSTANT'
                  ? cartEta.rangeText
                  : locale === 'hi'
                    ? `तैयार समय: ${cartEta.rangeText}`
                    : `Ready in ${cartEta.rangeText}`
              }
            />
          )}

          <Button
            type="button"
            variant="accent"
            onClick={() => setCartOpen(true)}
            className="hidden md:inline-flex"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="tabular-nums">
              {locale === 'hi' ? 'कार्ट' : 'Cart'} ({cartTotals.totalQty}) · ₹
              {cartTotals.subtotal}
            </span>
          </Button>
        </div>
      </div>

      {busyOrDelayActive && (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-2xl border p-3.5 text-xs ${
            resolvedQueue.queueStatus === 'BUSY'
              ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#B91C1C] dark:text-[#FCA5A5]'
              : 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#B45309] dark:text-[#FBBF24]'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-0.5">
            <p className="font-heading font-bold text-sm">
              {resolvedQueue.queueStatus === 'BUSY'
                ? 'Kitchen Currently Busy'
                : `Kitchen Running +${resolvedQueue.kitchenDelayMinutes} min Behind`}
            </p>
            <p>
              {resolvedQueue.queueStatus === 'BUSY'
                ? resolvedQueue.busyReason ||
                  'New orders are briefly paused while the kitchen clears active orders.'
                : resolvedQueue.delayNote ||
                  'Extra prep time is already reflected in your estimated ready times.'}
            </p>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="space-y-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-4 mealo-card-shadow">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
            <Input
              aria-label="Search menu items"
              placeholder={
                locale === 'hi'
                  ? 'डोसा, पोहा, थाली, चाय खोजें...'
                  : 'Search dosa, poha, thali, chai...'
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 pr-10"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--mealo-muted)] hover:text-[var(--mealo-charcoal)]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setVegOnly((prev) => !prev)}
              aria-pressed={vegOnly}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                vegOnly
                  ? 'border-[#2F9E44] bg-[#2F9E44]/12 text-[#2F9E44]'
                  : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-muted)]'
              }`}
            >
              <span className="inline-block h-2.5 w-2.5 rounded-sm border border-[#2F9E44] bg-[#2F9E44]" />
              <span>{locale === 'hi' ? 'शुद्ध शाकाहारी' : 'Pure Veg'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAvailableNowOnly((prev) => !prev)}
              aria-pressed={availableNowOnly}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                availableNowOnly
                  ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                  : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
              }`}
            >
              <span>{locale === 'hi' ? 'अभी उपलब्ध' : 'Available Now'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreBookRecommendedOnly((prev) => !prev)}
              aria-pressed={preBookRecommendedOnly}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                preBookRecommendedOnly
                  ? 'border-[#FF8A3D] bg-[#FF8A3D] text-[#1F2937]'
                  : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#FF8A3D]/15'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{locale === 'hi' ? 'प्री-ऑर्डर' : 'Pre-Order'}</span>
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div
          role="tablist"
          aria-label="Menu categories"
          className="flex items-center gap-2 overflow-x-auto pb-1 pt-0.5"
        >
          {(['All', ...MENU_CATEGORIES] as const).map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[38px] whitespace-nowrap rounded-xl border px-3.5 text-xs font-semibold transition-colors shrink-0 ${
                  active
                    ? 'border-[#2F9E44] bg-[#2F9E44] text-white shadow-sm'
                    : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
                }`}
              >
                {cat === 'All'
                  ? locale === 'hi'
                    ? 'सभी व्यंजन'
                    : 'All Items'
                  : getCategoryLabel(cat, locale)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Menu Grid */}
      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <Card key={idx} className="overflow-hidden p-4 space-y-3">
              <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-10 w-full rounded-xl" />
            </Card>
          ))}
        </div>
      ) : liveItems.length === 0 ? (
        <Card className="p-10 text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2F9E44]/10 text-[#2F9E44]">
            <UtensilsCrossed className="h-6 w-6" />
          </div>
          <p className="font-heading text-lg font-semibold pt-2">
            {locale === 'hi' ? 'अभी कोई मेनू आइटम नहीं है' : 'Menu is opening soon'}
          </p>
          <p className="mx-auto max-w-md text-sm text-[var(--mealo-muted)]">
            {locale === 'hi'
              ? 'आज के ताज़ा व्यंजन जल्द ही यहाँ दिखाई देंगे।'
              : "Today's freshly prepared dishes will appear here shortly."}
          </p>
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="font-heading text-lg font-semibold">
            {locale === 'hi'
              ? 'कोई मिलता-जुलता व्यंजन नहीं मिला'
              : 'No dishes match your filters'}
          </p>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            {locale === 'hi'
              ? 'खोज शब्द बदलें या फ़िल्टर रीसेट करें।'
              : 'Try clearing your search or switching category tabs.'}
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-4"
            onClick={() => {
              setSelectedCategory('All');
              setSearchQuery('');
              setAvailableNowOnly(false);
              setPreBookRecommendedOnly(false);
              setVegOnly(true);
            }}
          >
            {locale === 'hi' ? 'फ़िल्टर रीसेट करें' : 'Reset Filters'}
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
          {filteredItems.map((item) => {
            const effective = getEffectiveItemAvailability(item, null);
            const isUnavailable = effective.status === 'UNAVAILABLE';
            const isLimited = effective.status === 'LIMITED';
            const qtyInCart = cartQtyMap.get(item.id) ?? 0;
            const dishName = locale === 'hi' ? item.nameHi : item.name;
            const dishDesc =
              locale === 'hi'
                ? item.descriptionHi || item.description
                : item.description;
            const preBookLabel = getPreBookingLabel(item.preBookingType, locale);

            const singleUnitEta = calculateItemPreviewEta(
              resolvedQueue.pendingQtyByItem,
              {
                itemId: item.id,
                name: dishName,
                prepType: item.prepType,
                availabilityStatus: effective.status,
                qty: 1,
                batchSize: item.batchSize,
                batchTimeMinutes: item.batchTimeMinutes,
                bufferMinutes: item.bufferMinutes,
              },
              etaContext
            );

            const cardEtaLabel =
              singleUnitEta.kind === 'UNAVAILABLE'
                ? locale === 'hi'
                  ? 'अभी उपलब्ध नहीं'
                  : 'Sold out'
                : singleUnitEta.kind === 'INSTANT'
                  ? singleUnitEta.delayMinutes > 0
                    ? `~${singleUnitEta.delayMinutes} min`
                    : locale === 'hi'
                      ? 'तुरंत तैयार'
                      : 'Ready now'
                  : locale === 'hi'
                    ? `~${singleUnitEta.midpointMinutes} मि`
                    : `~${singleUnitEta.minMinutes}–${singleUnitEta.maxMinutes} min`;

            return (
              <Card
                key={item.id}
                className={`group flex flex-col overflow-hidden p-3.5 transition-all duration-200 ${
                  isUnavailable
                    ? 'opacity-70 bg-[var(--mealo-surface)]/80'
                    : 'hover:-translate-y-0.5 hover:shadow-md'
                }`}
              >
                <div className="relative">
                  <MenuItemImage
                    src={item.imageUrl}
                    alt={dishName}
                    category={item.category}
                    unavailable={isUnavailable}
                  />

                  {isUnavailable && (
                    <div className="mt-2 rounded-xl bg-[#1F2937]/90 px-3 py-1.5 text-center text-xs font-semibold text-white">
                      {locale === 'hi' ? 'अभी उपलब्ध नहीं है' : 'Sold out for now'}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-1 flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--mealo-muted)]">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-label="Vegetarian"
                          className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-[#2F9E44]"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-[#2F9E44]" />
                        </span>
                        <span>{getCategoryLabel(item.category, locale)}</span>
                      </span>

                      <LiveEtaBadge
                        label={cardEtaLabel}
                        unavailable={isUnavailable}
                        size="xs"
                      />
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-heading text-base font-bold leading-snug text-[var(--mealo-charcoal)]">
                        {dishName}
                      </h2>
                      <span className="font-heading text-lg font-bold text-[#FF8A3D] tabular-nums shrink-0">
                        ₹{item.price}
                      </span>
                    </div>

                    {ratingMap[item.id] && (
                      <div className="flex items-center gap-1 text-[11px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                        <Star className="h-3.5 w-3.5 fill-[#FF8A3D] text-[#FF8A3D]" />
                        <span className="tabular-nums">
                          {ratingMap[item.id].average.toFixed(1)}
                        </span>
                        <span className="text-[var(--mealo-muted)] font-normal tabular-nums">
                          ({ratingMap[item.id].count})
                        </span>
                      </div>
                    )}

                    {dishDesc && (
                      <p className="text-xs leading-relaxed text-[var(--mealo-muted)] line-clamp-2">
                        {dishDesc}
                      </p>
                    )}

                    {item.preBookingType === 'required' && (
                      <p className="text-[11px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                        {preBookLabel}
                      </p>
                    )}

                    {isLimited && effective.limitedQtyRemaining !== undefined && (
                      <p className="text-xs font-semibold text-[#B45309] dark:text-[#FBBF24] tabular-nums">
                        {locale === 'hi'
                          ? `केवल ${effective.limitedQtyRemaining} शेष`
                          : `Only ${effective.limitedQtyRemaining} left`}
                      </p>
                    )}
                  </div>

                  {/* Single consistent button / stepper */}
                  <div className="pt-1">
                    {isUnavailable ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled
                        className="w-full"
                      >
                        {locale === 'hi' ? 'अनुपलब्ध' : 'Sold out'}
                      </Button>
                    ) : qtyInCart === 0 ? (
                      <Button
                        type="button"
                        onClick={() => handleAdd(item)}
                        className="w-full"
                      >
                        <Plus className="h-4 w-4" />
                        <span>{locale === 'hi' ? 'कार्ट में जोड़ें' : 'Add to Cart'}</span>
                      </Button>
                    ) : (
                      <div className="flex min-h-[44px] items-center justify-between rounded-xl border border-[#2F9E44] bg-[#2F9E44]/8 px-2">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.name}`}
                          onClick={() => decrementItem(item.id)}
                          className="inline-flex min-h-[38px] min-w-[40px] items-center justify-center rounded-lg text-[#2F9E44] hover:bg-[#2F9E44]/15"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="font-heading text-sm font-bold text-[#2F9E44] tabular-nums">
                          {qtyInCart}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.name}`}
                          onClick={() => handleIncrement(item)}
                          className="inline-flex min-h-[38px] min-w-[40px] items-center justify-center rounded-lg text-[#2F9E44] hover:bg-[#2F9E44]/15"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Sticky Bottom Cart Bar */}
      {cartTotals.totalQty > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--mealo-border)] bg-[var(--mealo-surface)]/95 px-3 py-2.5 backdrop-blur-md shadow-lg sm:px-4">
          <div className="mx-auto flex max-w-2xl items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="font-heading text-sm sm:text-base font-bold text-[var(--mealo-charcoal)] tabular-nums truncate">
                {cartTotals.totalQty}{' '}
                {cartTotals.totalQty === 1 ? 'item' : 'items'} ·{' '}
                <span className="text-[#FF8A3D]">₹{cartTotals.subtotal}</span>
              </p>
              <p className="text-[11px] font-medium text-[#2F9E44] truncate">
                {cartEta.kind === 'INSTANT'
                  ? cartEta.rangeText
                  : mountedNowMs
                    ? `Ready in ${cartEta.rangeText} · by ${cartEta.expectedClockText}`
                    : `Ready in ${cartEta.rangeText}`}
              </p>
            </div>
            <Button
              type="button"
              variant="accent"
              size="sm"
              onClick={() => setCartOpen(true)}
              className="min-h-[42px] px-4 shrink-0"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>{locale === 'hi' ? 'कार्ट देखें' : 'View Cart'}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Cart Drawer / Modal */}
      <Dialog open={cartOpen} onOpenChange={setCartOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShoppingBag className="h-5 w-5 text-[#2F9E44]" />
              <span>{locale === 'hi' ? 'आपका मीलो कार्ट' : 'Your Cart'}</span>
            </DialogTitle>
            <DialogDescription>
              {cartTotals.requiresAdvanceApproval
                ? 'Contains a pre-order item. Choose your preferred pickup time at checkout.'
                : 'Review your dishes and proceed to checkout.'}
            </DialogDescription>
          </DialogHeader>

          {cartItems.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--mealo-muted)]">
              {locale === 'hi'
                ? 'आपका कार्ट खाली है। मेनू से व्यंजन जोड़ें।'
                : 'Your cart is empty. Add fresh dishes from the menu.'}
            </div>
          ) : (
            <div className="space-y-4">
              {cartTotals.requiresAdvanceApproval && (
                <div className="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                  Your cart includes a pre-order dish. Select your needed-by time on the checkout screen.
                </div>
              )}

              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {cartItems.map((entry) => {
                  const live = catalogMap.get(entry.itemId);
                  const effectiveStatus = live
                    ? getEffectiveItemAvailability(live, null).status
                    : 'AVAILABLE';
                  const entryEta = calculateItemPreviewEta(
                    resolvedQueue.pendingQtyByItem,
                    {
                      itemId: entry.itemId,
                      name: entry.name,
                      prepType: live?.prepType ?? entry.prepType,
                      availabilityStatus: effectiveStatus,
                      qty: entry.qty,
                      batchSize: live?.batchSize ?? entry.batchSize ?? 1,
                      batchTimeMinutes:
                        live?.batchTimeMinutes ?? entry.batchTimeMinutes ?? 5,
                      bufferMinutes:
                        live?.bufferMinutes ?? entry.bufferMinutes ?? 2,
                    },
                    etaContext
                  );

                  return (
                    <div
                      key={entry.itemId}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-sm truncate">
                          {locale === 'hi' ? entry.nameHi : entry.name}
                        </p>
                        <p className="text-xs font-semibold text-[#FF8A3D] tabular-nums">
                          ₹{entry.price} × {entry.qty} = ₹{entry.price * entry.qty}
                        </p>
                        <p className="text-[11px] text-[var(--mealo-muted)]">
                          {entryEta.rangeText}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Decrease ${entry.name}`}
                          onClick={() => decrementItem(entry.itemId)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--mealo-border)] bg-[var(--mealo-surface)]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center text-sm font-bold tabular-nums">
                          {entry.qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${entry.name}`}
                          onClick={() => {
                            const maxQty =
                              effectiveStatus === 'LIMITED'
                                ? (live?.limitedQtyRemaining ?? 0)
                                : undefined;
                            const res = incrementItem(entry.itemId, maxQty);
                            if (!res.ok && res.reason) toast.warning(res.reason);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--mealo-border)] bg-[var(--mealo-surface)]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${entry.name}`}
                          onClick={() => removeItem(entry.itemId)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#EF4444] hover:bg-[#EF4444]/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl border border-[#2F9E44]/25 bg-[#DCFCE7]/40 p-3 dark:bg-[#22C55E]/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#15803D] dark:text-[#86EFAC]">
                    Estimated Ready Time
                  </span>
                  <LiveEtaBadge
                    label={
                      cartEta.kind === 'INSTANT'
                        ? cartEta.rangeText
                        : mountedNowMs
                          ? `${cartEta.rangeText} (by ${cartEta.expectedClockText})`
                          : cartEta.rangeText
                    }
                  />
                </div>
                {busyOrDelayActive && (
                  <p className="mt-1 text-[11px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                    {resolvedQueue.queueStatus === 'BUSY'
                      ? 'Kitchen is currently busy. '
                      : ''}
                    {resolvedQueue.kitchenDelayMinutes > 0
                      ? `Includes +${resolvedQueue.kitchenDelayMinutes} min kitchen delay.`
                      : ''}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-[var(--mealo-border)] pt-3">
                <span className="text-sm font-medium text-[var(--mealo-muted)]">
                  Subtotal ({cartTotals.totalQty} items)
                </span>
                <span className="font-heading text-xl font-bold text-[#FF8A3D] tabular-nums">
                  ₹{cartTotals.subtotal}
                </span>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="outline"
                  onClick={clearCart}
                  className="sm:w-1/3"
                >
                  {locale === 'hi' ? 'कार्ट खाली करें' : 'Clear Cart'}
                </Button>
                <Button asChild variant="default" className="sm:w-2/3">
                  <Link href="/student/cart" onClick={() => setCartOpen(false)}>
                    <span>
                      {locale === 'hi' ? 'चेकआउट पर जाएं' : 'Proceed to Checkout'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
