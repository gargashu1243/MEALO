'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Info,
  Loader2,
  Lock,
  Plus,
  Unlock,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  getLocalDateKey,
  mergeShiftSlots,
  type CampusShiftNum,
  type MaterializedSlot,
} from '@/lib/domain/slots';
import {
  getEffectiveShiftWindows,
  staffIncrementWalkIn,
  staffToggleSlotStatus,
  subscribeCanteenSettings,
  subscribeDateSlots,
  type SlotActor,
} from '@/lib/firebase/slotService';
import type { CanteenSettingsDoc, TimeSlotDoc } from '@/types/firestore';

export function StaffSlotControls({ actor }: { actor: SlotActor }) {
  const dateKey = useMemo(() => getLocalDateKey(), []);
  const [settings, setSettings] = useState<CanteenSettingsDoc | null>(null);
  const [persistedSlots, setPersistedSlots] = useState<TimeSlotDoc[]>([]);
  const [shiftFilter, setShiftFilter] = useState<'ALL' | CampusShiftNum>('ALL');
  const [busySlotId, setBusySlotId] = useState<string | null>(null);

  useEffect(() => {
    const unsubSettings = subscribeCanteenSettings(setSettings);
    const unsubSlots = subscribeDateSlots(dateKey, setPersistedSlots);
    return () => {
      unsubSettings();
      unsubSlots();
    };
  }, [dateKey]);

  const allSlots = useMemo(() => {
    const eff = getEffectiveShiftWindows(settings);
    const s1 = mergeShiftSlots({
      dateKey,
      shift: 1,
      windows: eff.shift1,
      persistedSlots,
    });
    const s2 = mergeShiftSlots({
      dateKey,
      shift: 2,
      windows: eff.shift2,
      persistedSlots,
    });
    if (shiftFilter === 1) return s1;
    if (shiftFilter === 2) return s2;
    return [...s1, ...s2];
  }, [dateKey, settings, persistedSlots, shiftFilter]);

  const handleToggle = async (slot: MaterializedSlot) => {
    setBusySlotId(slot.id);
    try {
      const nextStatus = slot.status === 'OPEN' ? 'CLOSED' : 'OPEN';
      await staffToggleSlotStatus({ slot, nextStatus, actor });
      toast.success(
        `Slot ${slot.startTime}–${slot.endTime} manually set to ${nextStatus}.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to toggle slot status.';
      toast.error('Toggle failed', { description: msg });
    } finally {
      setBusySlotId(null);
    }
  };

  const handleWalkIn = async (slot: MaterializedSlot) => {
    setBusySlotId(slot.id);
    try {
      await staffIncrementWalkIn({ slot, actor });
      toast.success(
        `Recorded +1 walk-in for ${slot.startTime}–${slot.endTime}.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to record walk-in.';
      toast.error('Walk-in update failed', { description: msg });
    } finally {
      setBusySlotId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#FF8A3D]">
            <Clock className="h-3.5 w-3.5" />
            <span>Kitchen Slot Control</span>
          </div>
          <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
            10-Minute Slot Open / Close Board
          </h1>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Live booking counters for {dateKey}. Capacity alerts never auto-block — close or reopen slots manually here.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', 1, 2] as const).map((opt) => (
            <Button
              key={String(opt)}
              type="button"
              size="staff"
              variant={shiftFilter === opt ? 'default' : 'outline'}
              onClick={() => setShiftFilter(opt)}
            >
              {opt === 'ALL' ? 'All Shifts' : `Shift ${opt}`}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[#2F9E44]/30 bg-[#2F9E44]/8 p-3.5 text-xs text-[var(--mealo-charcoal)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2F9E44]" />
        <span>
          <strong>20% Walk-In Reserve Active:</strong> Online booking counters trigger 80% &amp; 100% warning badges for kitchen pacing, while 20% of every slot stays reserved for walk-ins.
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {allSlots.map((slot) => {
          const isBusy = busySlotId === slot.id;
          return (
            <Card key={slot.id} className="flex flex-col justify-between gap-4 p-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-heading text-xl font-bold tabular-nums">
                      {slot.startTime} – {slot.endTime}
                    </p>
                    <p className="text-xs text-[var(--mealo-muted)]">
                      Shift {slot.shift} · Total Cap {slot.totalCapacity}
                    </p>
                  </div>
                  <Badge variant={slot.status === 'OPEN' ? 'success' : 'danger'}>
                    {slot.status}
                  </Badge>
                </div>

                {slot.alertLevel !== 'NORMAL' && (
                  <div className="flex items-center gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-2 text-xs font-semibold text-[#B45309] dark:text-[#FBBF24]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      {slot.alertLevel === 'FULL_100'
                        ? '100%+ Online Capacity Reached (Still Open)'
                        : '80%+ Online Capacity Alert'}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3">
                    <span className="block text-[11px] text-[var(--mealo-muted)]">
                      Online Booked
                    </span>
                    <strong className="font-heading text-lg tabular-nums">
                      {slot.bookedCount} / {slot.onlineCapacity}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3">
                    <span className="block text-[11px] text-[var(--mealo-muted)]">
                      Walk-in (20% Reserve)
                    </span>
                    <strong className="font-heading text-lg tabular-nums">
                      {slot.walkInCount} / {slot.walkInReserveCount}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="staff"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => handleWalkIn(slot)}
                >
                  {isBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  <span>
                    <Users className="mr-1 inline h-4 w-4" />
                    Walk-in
                  </span>
                </Button>

                <Button
                  type="button"
                  size="staff"
                  variant={slot.status === 'OPEN' ? 'destructive' : 'default'}
                  disabled={isBusy}
                  onClick={() => handleToggle(slot)}
                >
                  {slot.status === 'OPEN' ? (
                    <>
                      <Lock className="h-4 w-4" />
                      <span>Close</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="h-4 w-4" />
                      <span>Open</span>
                    </>
                  )}
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
