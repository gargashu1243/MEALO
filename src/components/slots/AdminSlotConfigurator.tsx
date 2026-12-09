'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Info,
  Loader2,
  Lock,
  Plus,
  Save,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DEFAULT_SHIFT_1_WINDOWS,
  DEFAULT_SHIFT_2_WINDOWS,
  getLocalDateKey,
  mergeShiftSlots,
  timeToMinutes,
  type CampusShiftNum,
  type MaterializedSlot,
  type ShiftWindowRule,
} from '@/lib/domain/slots';
import {
  adminSaveSlotConfiguration,
  getEffectiveShiftWindows,
  staffToggleSlotStatus,
  subscribeCanteenSettings,
  subscribeDateSlots,
  type SlotActor,
} from '@/lib/firebase/slotService';
import type { CanteenSettingsDoc, TimeSlotDoc } from '@/types/firestore';

const HHMM_RE = /^\d{2}:\d{2}$/;

function validateWindowRule(w: ShiftWindowRule): string | null {
  if (!HHMM_RE.test(w.startTime) || !HHMM_RE.test(w.endTime)) {
    return 'Use HH:MM 24-hour format (e.g., 10:30).';
  }
  const start = timeToMinutes(w.startTime);
  const end = timeToMinutes(w.endTime);
  if (end - start < 10) {
    return `Window ${w.startTime}–${w.endTime} must span at least 10 minutes.`;
  }
  if (!Number.isFinite(w.capacity) || w.capacity < 5 || w.capacity > 2000) {
    return 'Slot capacity must be between 5 and 2000.';
  }
  return null;
}

export function AdminSlotConfigurator({ actor }: { actor: SlotActor }) {
  const dateKey = useMemo(() => getLocalDateKey(), []);
  const [settings, setSettings] = useState<CanteenSettingsDoc | null>(null);
  const [persistedSlots, setPersistedSlots] = useState<TimeSlotDoc[]>([]);

  const [defaultCapacity, setDefaultCapacity] = useState<number>(50);
  const [shift1Windows, setShift1Windows] = useState<ShiftWindowRule[]>(
    DEFAULT_SHIFT_1_WINDOWS
  );
  const [shift2Windows, setShift2Windows] = useState<ShiftWindowRule[]>(
    DEFAULT_SHIFT_2_WINDOWS
  );
  const [initializedFromDb, setInitializedFromDb] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingSlotId, setTogglingSlotId] = useState<string | null>(null);

  useEffect(() => {
    const unsubSettings = subscribeCanteenSettings((doc) => {
      setSettings(doc);
      if (doc && !initializedFromDb) {
        const eff = getEffectiveShiftWindows(doc);
        setShift1Windows(eff.shift1);
        setShift2Windows(eff.shift2);
        if (doc.defaultSlotCapacity) {
          setDefaultCapacity(doc.defaultSlotCapacity);
        }
        setInitializedFromDb(true);
      }
    });
    const unsubSlots = subscribeDateSlots(dateKey, setPersistedSlots);
    return () => {
      unsubSettings();
      unsubSlots();
    };
  }, [dateKey, initializedFromDb]);

  const previewShift1 = useMemo(
    () =>
      mergeShiftSlots({
        dateKey,
        shift: 1,
        windows: shift1Windows,
        persistedSlots,
      }),
    [dateKey, shift1Windows, persistedSlots]
  );

  const previewShift2 = useMemo(
    () =>
      mergeShiftSlots({
        dateKey,
        shift: 2,
        windows: shift2Windows,
        persistedSlots,
      }),
    [dateKey, shift2Windows, persistedSlots]
  );

  const updateWindow = (
    shift: CampusShiftNum,
    index: number,
    patch: Partial<ShiftWindowRule>
  ) => {
    const setter = shift === 1 ? setShift1Windows : setShift2Windows;
    setter((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    );
  };

  const addWindow = (shift: CampusShiftNum) => {
    const setter = shift === 1 ? setShift1Windows : setShift2Windows;
    setter((prev) => {
      if (prev.length >= 12) {
        toast.warning('Maximum 12 interval windows allowed per shift.');
        return prev;
      }
      return [
        ...prev,
        {
          shift,
          startTime: shift === 1 ? '11:30' : '14:30',
          endTime: shift === 1 ? '12:00' : '15:00',
          capacity: defaultCapacity,
        },
      ];
    });
  };

  const removeWindow = (shift: CampusShiftNum, index: number) => {
    const setter = shift === 1 ? setShift1Windows : setShift2Windows;
    setter((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSaveConfig = async () => {
    if (defaultCapacity < 5 || defaultCapacity > 2000) {
      toast.error('Default capacity must be between 5 and 2000.');
      return;
    }

    for (const w of [...shift1Windows, ...shift2Windows]) {
      const err = validateWindowRule(w);
      if (err) {
        toast.error(err);
        return;
      }
    }

    setSaving(true);
    try {
      const res = await adminSaveSlotConfiguration({
        actor,
        defaultSlotCapacity: defaultCapacity,
        shift1Windows,
        shift2Windows,
        dateKey,
        existingSlots: persistedSlots,
      });
      toast.success('Slot windows saved & synced', {
        description: `Synced ${res.syncedSlotsCount} 10-minute slots for ${dateKey}.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to save slot windows.';
      toast.error('Save failed', { description: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSlot = async (slot: MaterializedSlot) => {
    setTogglingSlotId(slot.id);
    try {
      await staffToggleSlotStatus({
        slot,
        nextStatus: slot.status === 'OPEN' ? 'CLOSED' : 'OPEN',
        actor,
      });
      toast.success(
        `Slot ${slot.startTime}–${slot.endTime} marked ${
          slot.status === 'OPEN' ? 'CLOSED' : 'OPEN'
        }.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update slot status.';
      toast.error('Update failed', { description: msg });
    } finally {
      setTogglingSlotId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
            <Clock className="h-3.5 w-3.5" />
            <span>10-Minute Interval Scheduler</span>
          </div>
          <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
            Shift Slot Windows &amp; Capacity
          </h1>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Configure Shift 1 &amp; Shift 2 break windows for {dateKey}. Automatically reserves 20% for walk-in students.
          </p>
        </div>

        <Button type="button" onClick={handleSaveConfig} disabled={saving}>
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          <span>{saving ? 'Syncing Slots...' : 'Save & Sync Today’s Slots'}</span>
        </Button>
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-[#2F9E44]/30 bg-[#2F9E44]/8 p-3.5 text-xs text-[var(--mealo-charcoal)]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2F9E44]" />
        <span>
          <strong>Non-Blocking Capacity Rule:</strong> 20% of each 10-minute slot is reserved for walk-in counter guests. Capacity thresholds (80%, 100%) trigger live kitchen/student alerts only — slots only close when manually closed by Staff or Admin.
        </span>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="default-slot-cap">Default New Window Capacity</Label>
            <Input
              id="default-slot-cap"
              type="number"
              min={5}
              max={2000}
              value={defaultCapacity}
              onChange={(e) =>
                setDefaultCapacity(Number.parseInt(e.target.value || '50', 10))
              }
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--mealo-muted)]">
            <Badge variant="info">Interval: 10 min</Badge>
            <Badge variant="success">Walk-in Reserve: 20%</Badge>
            <Badge variant="neutral">
              {settings ? 'Synced with Firestore' : 'Using Default Schedule'}
            </Badge>
          </div>
        </div>
      </Card>

      {/* Shift Window Editors */}
      <div className="grid gap-6 lg:grid-cols-2">
        {([
          { shift: 1 as CampusShiftNum, title: 'Shift 1 Windows (Morning / Lunch)', list: shift1Windows },
          { shift: 2 as CampusShiftNum, title: 'Shift 2 Windows (Afternoon / Evening)', list: shift2Windows },
        ]).map((group) => (
          <Card key={group.shift} className="p-5">
            <CardHeader className="p-0 pb-4">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-lg">{group.title}</CardTitle>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => addWindow(group.shift)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Window</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0 space-y-3">
              {group.list.map((w, idx) => (
                <div
                  key={`${group.shift}-${idx}`}
                  className="grid grid-cols-12 items-end gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3"
                >
                  <div className="col-span-4 space-y-1">
                    <Label className="text-[11px]">Start (HH:MM)</Label>
                    <Input
                      type="time"
                      value={w.startTime}
                      onChange={(e) =>
                        updateWindow(group.shift, idx, {
                          startTime: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="col-span-4 space-y-1">
                    <Label className="text-[11px]">End (HH:MM)</Label>
                    <Input
                      type="time"
                      value={w.endTime}
                      onChange={(e) =>
                        updateWindow(group.shift, idx, {
                          endTime: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="col-span-3 space-y-1">
                    <Label className="text-[11px]">Cap</Label>
                    <Input
                      type="number"
                      min={5}
                      max={2000}
                      value={w.capacity}
                      onChange={(e) =>
                        updateWindow(group.shift, idx, {
                          capacity: Number.parseInt(e.target.value || '50', 10),
                        })
                      }
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      aria-label="Remove window"
                      onClick={() => removeWindow(group.shift, idx)}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#EF4444] hover:bg-[#EF4444]/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Materialized 10-Min Preview + Manual Open/Close */}
      {([
        { shift: 1 as CampusShiftNum, slots: previewShift1 },
        { shift: 2 as CampusShiftNum, slots: previewShift2 },
      ]).map((section) => (
        <Card key={section.shift} className="p-5">
          <CardHeader className="p-0 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-lg">
                Shift {section.shift} — Generated 10-Minute Slots ({section.slots.length})
              </CardTitle>
              <Badge variant="info">
                <Users className="h-3.5 w-3.5" />
                <span>20% Reserved for Walk-in</span>
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {section.slots.map((slot) => (
                <div
                  key={slot.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-heading text-sm font-bold tabular-nums">
                      {slot.startTime} – {slot.endTime}
                    </span>
                    <Badge
                      variant={slot.status === 'OPEN' ? 'success' : 'danger'}
                    >
                      {slot.status}
                    </Badge>
                  </div>
                  <div className="space-y-1 text-xs text-[var(--mealo-muted)] tabular-nums">
                    <div className="flex justify-between">
                      <span>Online Booked</span>
                      <strong className="text-[var(--mealo-charcoal)]">
                        {slot.bookedCount} / {slot.onlineCapacity}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>Walk-in Reserve (20%)</span>
                      <span>
                        {slot.walkInCount} / {slot.walkInReserveCount}
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={slot.status === 'OPEN' ? 'outline' : 'default'}
                    disabled={togglingSlotId === slot.id}
                    onClick={() => handleToggleSlot(slot)}
                  >
                    {slot.status === 'OPEN' ? (
                      <>
                        <Lock className="h-3.5 w-3.5" />
                        <span>Close Slot</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="h-3.5 w-3.5" />
                        <span>Re-open Slot</span>
                      </>
                    )}
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
