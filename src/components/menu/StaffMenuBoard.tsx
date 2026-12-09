'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  RotateCcw,
  Search,
  Slash,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import { MenuItemImage } from '@/components/menu/MenuItemImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  CAMPUS_INTERVAL_SLOTS,
  filterMenuItems,
  getEffectiveItemAvailability,
  getPrepTypeBadgeLabel,
} from '@/lib/domain/menu';
import {
  staffUpdateItemAvailability,
  subscribeMenuItems,
  type MenuActor,
} from '@/lib/firebase/menuService';
import {
  MENU_CATEGORIES,
  type AvailabilityStatus,
  type MenuCategory,
  type MenuItemDoc,
} from '@/types/firestore';

export function StaffMenuBoard({ actor }: { actor: MenuActor }) {
  const [items, setItems] = useState<MenuItemDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSlotKey, setSelectedSlotKey] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<'All' | MenuCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [limitedDrafts, setLimitedDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    const unsubscribe = subscribeMenuItems(
      (docs) => {
        setItems(docs);
        setLoading(false);
      },
      (err) => {
        toast.error('Failed to load kitchen menu', { description: err.message });
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const filteredItems = useMemo(
    () =>
      filterMenuItems(items, {
        category: selectedCategory,
        searchQuery,
        vegOnly: false,
        availableNowOnly: false,
        preBookRecommendedOnly: false,
        slotKey: selectedSlotKey,
      }),
    [items, selectedCategory, searchQuery, selectedSlotKey]
  );

  const handleStatusChange = async (
    item: MenuItemDoc,
    nextStatus: AvailabilityStatus | 'RESET_SLOT',
    explicitQty?: number
  ) => {
    setSavingId(item.id);
    try {
      await staffUpdateItemAvailability({
        item,
        actor,
        status: nextStatus,
        limitedQtyRemaining: explicitQty,
        slotKey: selectedSlotKey,
      });
      toast.success(
        nextStatus === 'RESET_SLOT'
          ? `${item.name} reset to default for ${selectedSlotKey}`
          : `${item.name} marked ${nextStatus}${selectedSlotKey ? ` (${selectedSlotKey})` : ''}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update item status.';
      toast.error('Availability update failed', { description: msg });
    } finally {
      setSavingId(null);
    }
  };

  const handleLimitedSave = async (item: MenuItemDoc) => {
    const effective = getEffectiveItemAvailability(item, selectedSlotKey);
    const raw =
      limitedDrafts[item.id] ??
      String(effective.limitedQtyRemaining ?? 10);
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 2000) {
      toast.error('Enter a valid remaining portion count (0–2000).');
      return;
    }
    await handleStatusChange(item, 'LIMITED', parsed);
  };

  const counts = useMemo(() => {
    let available = 0;
    let limited = 0;
    let unavailable = 0;
    for (const item of items) {
      const eff = getEffectiveItemAvailability(item, selectedSlotKey);
      if (eff.status === 'AVAILABLE') available += 1;
      else if (eff.status === 'LIMITED') limited += 1;
      else unavailable += 1;
    }
    return { available, limited, unavailable };
  }, [items, selectedSlotKey]);

  return (
    <div className="space-y-6">
      {/* Header & Forward-only rule notice */}
      <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 mealo-card-shadow space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-heading text-2xl font-bold sm:text-3xl">
              Kitchen Availability Controls
            </h1>
            <p className="mt-1 text-sm text-[var(--mealo-muted)]">
              Toggle item availability globally or per 10-minute interval slot. Every change is logged.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-[#22C55E]/30 bg-[#22C55E]/10 px-3 py-2">
              <p className="text-[11px] font-semibold text-[#15803D]">Available</p>
              <p className="font-heading text-lg font-bold tabular-nums">{counts.available}</p>
            </div>
            <div className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-3 py-2">
              <p className="text-[11px] font-semibold text-[#B45309]">Limited</p>
              <p className="font-heading text-lg font-bold tabular-nums">{counts.limited}</p>
            </div>
            <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 px-3 py-2">
              <p className="text-[11px] font-semibold text-[#B91C1C]">Unavailable</p>
              <p className="font-heading text-lg font-bold tabular-nums">{counts.unavailable}</p>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-[#2F9E44]/30 bg-[#2F9E44]/8 p-3 text-xs font-medium text-[var(--mealo-charcoal)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2F9E44]" />
          <span>
            Forward-only safeguard: Marking an item Unavailable or Limited affects new orders only. Existing orders and pickup tokens are never cancelled or altered.
          </span>
        </div>
      </div>

      {/* Slot Selector + Search + Category Filters */}
      <div className="space-y-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-4 mealo-card-shadow">
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
            <Clock className="h-3.5 w-3.5 text-[#FF8A3D]" />
            <span>Target Window (Overall or 10-Min Slot)</span>
          </p>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedSlotKey(null)}
              className={`min-h-[44px] whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-semibold transition-colors shrink-0 ${
                selectedSlotKey === null
                  ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                  : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
              }`}
            >
              Overall / Default
            </button>
            {CAMPUS_INTERVAL_SLOTS.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setSelectedSlotKey(slot)}
                className={`min-h-[44px] whitespace-nowrap rounded-xl border px-4 py-2 text-xs font-semibold transition-colors shrink-0 ${
                  selectedSlotKey === slot
                    ? 'border-[#FF8A3D] bg-[#FF8A3D] text-[#1F2937]'
                    : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
                }`}
              >
                {slot}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
            <Input
              placeholder="Search dishes by name or category..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {(['All', ...MENU_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[40px] whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold shrink-0 ${
                  selectedCategory === cat
                    ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                    : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Staff Item List */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-28 w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="font-heading text-lg font-semibold">No menu items seeded yet</p>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Ask an Administrator to initialize the 28-item canteen catalog from Admin Menu Management.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const effective = getEffectiveItemAvailability(item, selectedSlotKey);
            const busy = savingId === item.id;
            const draftQty =
              limitedDrafts[item.id] ??
              String(effective.limitedQtyRemaining ?? 10);

            return (
              <Card
                key={item.id}
                className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-24 shrink-0">
                    <MenuItemImage
                      src={item.imageUrl}
                      alt={item.name}
                      category={item.category}
                      unavailable={effective.status === 'UNAVAILABLE'}
                    />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-heading text-base font-bold truncate">
                        {item.name}
                      </h2>
                      <Badge
                        variant={
                          effective.status === 'AVAILABLE'
                            ? 'success'
                            : effective.status === 'LIMITED'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {effective.status === 'LIMITED' &&
                        effective.limitedQtyRemaining !== undefined
                          ? `LIMITED (${effective.limitedQtyRemaining})`
                          : effective.status}
                      </Badge>
                      {effective.isSlotOverride && selectedSlotKey && (
                        <Badge variant="info">Slot Override</Badge>
                      )}
                    </div>
                    <p className="text-xs text-[var(--mealo-muted)]">
                      {item.category} · {getPrepTypeBadgeLabel(item.prepType)} ·{' '}
                      <span className="font-semibold text-[#FF8A3D] tabular-nums">
                        ₹{item.price}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Big Staff Tap Targets */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="staff"
                    variant={effective.status === 'AVAILABLE' ? 'default' : 'outline'}
                    disabled={busy}
                    onClick={() => handleStatusChange(item, 'AVAILABLE')}
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>Available</span>
                  </Button>

                  <Button
                    type="button"
                    size="staff"
                    variant={
                      effective.status === 'UNAVAILABLE' ? 'destructive' : 'outline'
                    }
                    disabled={busy}
                    onClick={() => handleStatusChange(item, 'UNAVAILABLE')}
                  >
                    <Slash className="h-4 w-4" />
                    <span>Unavailable</span>
                  </Button>

                  <div className="flex items-center gap-1.5 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-1.5">
                    <Input
                      type="number"
                      min={0}
                      max={2000}
                      aria-label={`Remaining limited quantity for ${item.name}`}
                      value={draftQty}
                      onChange={(e) =>
                        setLimitedDrafts((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      className="h-11 w-20 text-center font-bold tabular-nums"
                    />
                    <Button
                      type="button"
                      size="default"
                      variant={effective.status === 'LIMITED' ? 'accent' : 'outline'}
                      disabled={busy}
                      onClick={() => handleLimitedSave(item)}
                      className="min-h-[44px]"
                    >
                      <AlertTriangle className="h-4 w-4" />
                      <span>Limited</span>
                    </Button>
                  </div>

                  {selectedSlotKey && effective.isSlotOverride && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => handleStatusChange(item, 'RESET_SLOT')}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reset Slot</span>
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
