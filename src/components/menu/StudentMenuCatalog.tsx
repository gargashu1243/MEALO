'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Clock,
  Info,
  Leaf,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { MenuItemImage } from '@/components/menu/MenuItemImage';
import { Badge } from '@/components/ui/badge';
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
  CAMPUS_INTERVAL_SLOTS,
  filterMenuItems,
  getCategoryLabel,
  getEffectiveItemAvailability,
  getPreBookingLabel,
  getPrepTypeBadgeLabel,
  sortMenuItems,
} from '@/lib/domain/menu';
import { MENU_SEED_ITEMS } from '@/lib/domain/menuSeed';
import { subscribeMenuItems } from '@/lib/firebase/menuService';
import { computeCartTotals, useCartStore } from '@/lib/store/cartStore';
import { MENU_CATEGORIES, type MenuCategory, type MenuItemDoc } from '@/types/firestore';

export function StudentMenuCatalog({
  isAuthenticated,
}: {
  isAuthenticated: boolean;
}) {
  const { locale } = useAppPreferences();
  const [liveItems, setLiveItems] = useState<MenuItemDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<'All' | MenuCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [vegOnly, setVegOnly] = useState(true);
  const [availableNowOnly, setAvailableNowOnly] = useState(false);
  const [preBookRecommendedOnly, setPreBookRecommendedOnly] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);

  const {
    items: cartItems,
    selectedSlotKey,
    setSelectedSlotKey,
    addItem,
    incrementItem,
    decrementItem,
    removeItem,
    clearCart,
  } = useCartStore();

  useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }

    const unsubscribe = subscribeMenuItems(
      (docs) => {
        setLiveItems(docs);
        setFirestoreError(null);
        setLoading(false);
      },
      (err) => {
        setFirestoreError(err.message);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [isAuthenticated]);

  const isPreviewFallback = !loading && liveItems.length === 0;
  const catalogItems: MenuItemDoc[] = useMemo(() => {
    if (liveItems.length > 0) return liveItems;
    return sortMenuItems(MENU_SEED_ITEMS.map((seed) => ({ ...seed })));
  }, [liveItems]);

  const filteredItems = useMemo(
    () =>
      filterMenuItems(catalogItems, {
        category: selectedCategory,
        searchQuery,
        vegOnly,
        availableNowOnly,
        preBookRecommendedOnly,
        slotKey: selectedSlotKey,
      }),
    [
      catalogItems,
      selectedCategory,
      searchQuery,
      vegOnly,
      availableNowOnly,
      preBookRecommendedOnly,
      selectedSlotKey,
    ]
  );

  const cartTotals = useMemo(() => computeCartTotals(cartItems), [cartItems]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of cartItems) {
      map.set(c.itemId, c.qty);
    }
    return map;
  }, [cartItems]);

  const handleAdd = (item: MenuItemDoc) => {
    const res = addItem(item, selectedSlotKey);
    if (!res.ok && res.reason) {
      toast.warning(res.reason);
    }
  };

  const handleIncrement = (item: MenuItemDoc) => {
    const effective = getEffectiveItemAvailability(item, selectedSlotKey);
    const maxQty =
      effective.status === 'LIMITED'
        ? (effective.limitedQtyRemaining ?? 0)
        : undefined;
    const res = incrementItem(item.id, maxQty);
    if (!res.ok && res.reason) {
      toast.warning(res.reason);
    }
  };

  return (
    <div className="space-y-6 pb-24 md:pb-8">
      {/* Header & Top Action Bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
            <Leaf className="h-3.5 w-3.5" />
            <span>
              {locale === 'hi'
                ? '100% शुद्ध शाकाहारी कैंपस रसोई'
                : '100% Pure Vegetarian Campus Kitchen'}
            </span>
          </div>
          <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
            {locale === 'hi' ? 'आज का कैंटीन मेनू' : "Today's Canteen Menu"}
          </h1>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            {locale === 'hi'
              ? 'लाइव उपलब्धता, तैयारी प्रकार और स्लॉट प्री-बुकिंग विकल्पों के साथ।'
              : 'Live dish availability, prep modes, and 10-minute interval pre-booking tags.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="student-slot-filter"
              className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mealo-muted)]"
            >
              {locale === 'hi' ? 'पिकअप विंडो' : 'Pickup Window'}
            </label>
            <select
              id="student-slot-filter"
              value={selectedSlotKey ?? ''}
              onChange={(e) =>
                setSelectedSlotKey(e.target.value ? e.target.value : null)
              }
              className="min-h-[44px] rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] px-3 text-sm font-medium text-[var(--mealo-charcoal)] focus:outline-none focus:ring-2 focus:ring-[#2F9E44]"
            >
              <option value="">
                {locale === 'hi' ? 'तुरंत / सामान्य समय' : 'Instant / Overall'}
              </option>
              {CAMPUS_INTERVAL_SLOTS.map((slot) => (
                <option key={slot} value={slot}>
                  {slot} Slot
                </option>
              ))}
            </select>
          </div>

          <Button
            asChild
            variant="outline"
            className="mt-auto"
          >
            <Link href="/student/orders">
              <QrCode className="h-4 w-4 text-[#2F9E44]" />
              <span>{locale === 'hi' ? 'मेरे ऑर्डर' : 'My Orders'}</span>
            </Link>
          </Button>

          <Button
            type="button"
            variant="accent"
            onClick={() => setCartOpen(true)}
            className="mt-auto hidden md:inline-flex"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="tabular-nums">
              {locale === 'hi' ? 'कार्ट' : 'Cart'} ({cartTotals.totalQty}) · ₹
              {cartTotals.subtotal}
            </span>
          </Button>
        </div>
      </div>

      {isPreviewFallback && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3.5 text-sm text-[var(--mealo-charcoal)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
          <span>
            Showing seeded campus menu catalog preview.{' '}
            {firestoreError
              ? 'Live Firestore menu sync will reflect updates once synced by Admin.'
              : 'Live updates appear automatically as soon as Admin initializes the canteen catalog.'}
          </span>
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
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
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
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                availableNowOnly
                  ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                  : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
              }`}
            >
              <span>{locale === 'hi' ? 'अभी उपलब्ध' : 'Available now'}</span>
            </button>

            <button
              type="button"
              onClick={() => setPreBookRecommendedOnly((prev) => !prev)}
              aria-pressed={preBookRecommendedOnly}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                preBookRecommendedOnly
                  ? 'border-[#FF8A3D] bg-[#FF8A3D] text-[#1F2937]'
                  : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#FF8A3D]/15'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>
                {locale === 'hi' ? 'प्री-बुक अनुशंसित' : 'Pre-book recommended'}
              </span>
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div
          role="tablist"
          aria-label="Menu categories"
          className="flex items-center gap-2 overflow-x-auto pb-1 pt-1"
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
                className={`min-h-[40px] whitespace-nowrap rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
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
      ) : filteredItems.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="font-heading text-lg font-semibold">
            {locale === 'hi'
              ? 'कोई मिलता-जुलता व्यंजन नहीं मिला'
              : 'No dishes match your active filters'}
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
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredItems.map((item) => {
            const effective = getEffectiveItemAvailability(item, selectedSlotKey);
            const isUnavailable = effective.status === 'UNAVAILABLE';
            const isLimited = effective.status === 'LIMITED';
            const qtyInCart = cartQtyMap.get(item.id) ?? 0;
            const dishName = locale === 'hi' ? item.nameHi : item.name;
            const dishDesc =
              locale === 'hi'
                ? item.descriptionHi || item.description
                : item.description;
            const prepLabel = getPrepTypeBadgeLabel(item.prepType, locale);
            const preBookLabel = getPreBookingLabel(item.preBookingType, locale);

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
                      {locale === 'hi' ? 'अभी उपलब्ध नहीं है' : 'Not available now'}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-1 flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--mealo-muted)]">
                        <span
                          aria-label="Vegetarian"
                          className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-[#2F9E44]"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-[#2F9E44]" />
                        </span>
                        <span>{getCategoryLabel(item.category, locale)}</span>
                      </span>

                      <Badge
                        variant={
                          item.prepType === 'D'
                            ? 'warning'
                            : item.prepType === 'A'
                              ? 'success'
                              : 'neutral'
                        }
                      >
                        {prepLabel}
                      </Badge>
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-heading text-base font-bold leading-snug text-[var(--mealo-charcoal)]">
                        {dishName}
                      </h2>
                      <span className="font-heading text-lg font-bold text-[#FF8A3D] tabular-nums shrink-0">
                        ₹{item.price}
                      </span>
                    </div>

                    {dishDesc && (
                      <p className="text-xs leading-relaxed text-[var(--mealo-muted)] line-clamp-2">
                        {dishDesc}
                      </p>
                    )}

                    <div className="pt-0.5 text-xs font-medium">
                      <span
                        className={
                          item.preBookingType === 'required'
                            ? 'text-[#B45309] dark:text-[#FBBF24]'
                            : item.preBookingType === 'recommended'
                              ? 'text-[#2F9E44]'
                              : 'text-[var(--mealo-muted)]'
                        }
                      >
                        {preBookLabel}
                      </span>
                    </div>

                    {isLimited && effective.limitedQtyRemaining !== undefined && (
                      <p className="text-xs font-semibold text-[#B45309] dark:text-[#FBBF24] tabular-nums">
                        {locale === 'hi'
                          ? `केवल ${effective.limitedQtyRemaining} शेष`
                          : `Only ${effective.limitedQtyRemaining} left`}
                        {effective.isSlotOverride && selectedSlotKey
                          ? ` (${selectedSlotKey})`
                          : ''}
                      </p>
                    )}
                  </div>

                  {/* Add-to-cart / Stepper */}
                  <div className="pt-1">
                    {isUnavailable ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled
                        className="w-full"
                      >
                        {locale === 'hi' ? 'अनुपलब्ध' : 'Not available now'}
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
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#2F9E44] hover:bg-[#2F9E44]/15"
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
                          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#2F9E44] hover:bg-[#2F9E44]/15"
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

      {/* Sticky Mobile Cart Bar (<= 15% mobile height) */}
      {cartTotals.totalQty > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--mealo-border)] bg-[var(--mealo-surface)]/95 px-4 py-2.5 backdrop-blur-md shadow-lg md:hidden">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--mealo-muted)]">
                {selectedSlotKey ? `Slot ${selectedSlotKey}` : 'Instant / Cart'}
              </p>
              <p className="font-heading text-base font-bold text-[var(--mealo-charcoal)] tabular-nums">
                {cartTotals.totalQty}{' '}
                {cartTotals.totalQty === 1 ? 'item' : 'items'} ·{' '}
                <span className="text-[#FF8A3D]">₹{cartTotals.subtotal}</span>
              </p>
            </div>
            <Button type="button" variant="accent" onClick={() => setCartOpen(true)}>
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
              <span>{locale === 'hi' ? 'आपका मीलो कार्ट' : 'Your Mealo Cart'}</span>
            </DialogTitle>
            <DialogDescription>
              {selectedSlotKey
                ? `Selected pickup window: ${selectedSlotKey}`
                : 'Instant counter order or select a 10-minute interval slot above.'}
            </DialogDescription>
          </DialogHeader>

          {cartItems.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--mealo-muted)]">
              {locale === 'hi'
                ? 'आपका कार्ट खाली है। मेनू से व्यंजन जोड़ें।'
                : 'Your cart is empty. Add vegetarian campus dishes from the menu.'}
            </div>
          ) : (
            <div className="space-y-4">
              {cartTotals.requiresPreBook && (
                <div className="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                  Cart includes an Advance Pre-Book item (Type D). Select a campus interval slot at checkout.
                </div>
              )}

              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {cartItems.map((entry) => (
                  <div
                    key={entry.itemId}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">
                        {locale === 'hi' ? entry.nameHi : entry.name}
                      </p>
                      <p className="text-xs font-semibold text-[#FF8A3D] tabular-nums">
                        ₹{entry.price} × {entry.qty} = ₹{entry.price * entry.qty}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Decrease ${entry.name}`}
                        onClick={() => decrementItem(entry.itemId)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--mealo-border)] bg-[var(--mealo-surface)]"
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
                          const res = incrementItem(entry.itemId);
                          if (!res.ok && res.reason) toast.warning(res.reason);
                        }}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--mealo-border)] bg-[var(--mealo-surface)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${entry.name}`}
                        onClick={() => removeItem(entry.itemId)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#EF4444] hover:bg-[#EF4444]/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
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
