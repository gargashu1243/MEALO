'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Droplets,
  Leaf,
  Loader2,
  Recycle,
  Scale,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getLocalDateKey, type CampusShiftNum } from '@/lib/domain/slots';
import {
  logKitchenWasteAndWastewater,
  requestKitchenWastePickup,
  subscribeDateWasteLogs,
  subscribeWastePickupRequests,
  type WasteActor,
} from '@/lib/firebase/wasteService';
import type {
  WasteCategory,
  WasteLogDoc,
  WasteMealPeriod,
  WastePickupRequestDoc,
} from '@/types/firestore';

function formatEnumLabel(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const WASTE_CATEGORIES: { value: WasteCategory; label: string }[] = [
  { value: 'PREP_WASTE', label: 'Prep Waste' },
  { value: 'PLATE_WASTE', label: 'Plate Waste' },
  { value: 'SURPLUS_DONATED', label: 'Surplus Donated' },
  { value: 'SPOILAGE', label: 'Spoilage' },
  { value: 'PACKAGING', label: 'Packaging' },
  { value: 'OTHER', label: 'Other' },
];

const MEAL_PERIODS: { value: WasteMealPeriod; label: string }[] = [
  { value: 'BREAKFAST', label: 'Breakfast' },
  { value: 'LUNCH', label: 'Lunch' },
  { value: 'SNACKS', label: 'Snacks' },
  { value: 'DINNER', label: 'Dinner' },
];

const QUICK_REASONS = [
  'Prep trimmings',
  'Leftover batch',
  'Spoiled stock',
  'Oil / spill',
  'Customer plate return',
];

export function StaffWastePanel({
  actor,
  defaultShift,
}: {
  actor: WasteActor;
  defaultShift: CampusShiftNum;
}) {
  const dateKey = useMemo(() => getLocalDateKey(), []);
  const [logs, setLogs] = useState<WasteLogDoc[]>([]);
  const [pickupRequests, setPickupRequests] = useState<WastePickupRequestDoc[]>(
    []
  );

  // Entry form state
  const [weightKg, setWeightKg] = useState('2.5');
  const [wastewaterLitres, setWastewaterLitres] = useState('35');
  const [category, setCategory] = useState<WasteCategory>('PREP_WASTE');
  const [mealPeriod, setMealPeriod] = useState<WasteMealPeriod>('LUNCH');
  const [reason, setReason] = useState('Prep trimmings');
  const [notes, setNotes] = useState('');
  const [submittingLog, setSubmittingLog] = useState(false);

  // Pickup request state
  const [pickupShift, setPickupShift] = useState<CampusShiftNum>(defaultShift);
  const [pickupKgDraft, setPickupKgDraft] = useState<string>('');
  const [pickupLitresDraft, setPickupLitresDraft] = useState<string>('');
  const [pickupNotes, setPickupNotes] = useState('');
  const [submittingPickup, setSubmittingPickup] = useState(false);

  useEffect(() => {
    const unsubLogs = subscribeDateWasteLogs(dateKey, setLogs, (err) => {
      toast.error('Failed to load today waste logs', {
        description: err.message,
      });
    });
    const unsubPickups = subscribeWastePickupRequests(
      setPickupRequests,
      (err) => {
        toast.error('Failed to load waste pickup requests', {
          description: err.message,
        });
      }
    );
    return () => {
      unsubLogs();
      unsubPickups();
    };
  }, [dateKey]);

  const totals = useMemo(() => {
    let foodKg = 0;
    let waterLitres = 0;
    let co2Saved = 0;
    for (const log of logs) {
      foodKg += Number(log.weightKg) || 0;
      waterLitres += Number(log.wastewaterLitres) || 0;
      co2Saved += Number(log.co2SavedKg) || 0;
    }
    return {
      foodKg: Number(foodKg.toFixed(2)),
      waterLitres: Math.round(waterLitres),
      co2Saved: Number(co2Saved.toFixed(2)),
    };
  }, [logs]);

  const effectivePickupKg =
    pickupKgDraft !== '' ? pickupKgDraft : String(totals.foodKg || 0);
  const effectivePickupLitres =
    pickupLitresDraft !== ''
      ? pickupLitresDraft
      : String(totals.waterLitres || 0);

  const handleLogWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedKg = Number.parseFloat(weightKg);
    const parsedLitres = Number.parseFloat(wastewaterLitres);
    const safeKg = Number.isFinite(parsedKg) ? parsedKg : 0;
    const safeLitres = Number.isFinite(parsedLitres) ? parsedLitres : 0;

    if (safeKg <= 0 && safeLitres <= 0) {
      toast.error('Enter food waste (kg) or wastewater (litres) above 0.');
      return;
    }
    if (!reason.trim()) {
      toast.error('Select or enter a waste reason.');
      return;
    }

    setSubmittingLog(true);
    try {
      await logKitchenWasteAndWastewater({
        actor,
        mealPeriod,
        category,
        weightKg: safeKg,
        wastewaterLitres: safeLitres,
        reason,
        notes,
      });
      toast.success('Waste & wastewater logged', {
        description: `${safeKg} kg (${category}) · ${safeLitres} L wastewater recorded.`,
      });
      setWeightKg('0');
      setWastewaterLitres('0');
      setNotes('');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to save waste entry.';
      toast.error('Waste log failed', { description: msg });
    } finally {
      setSubmittingLog(false);
    }
  };

  const handleRequestPickup = async () => {
    const estKg = Number.parseFloat(effectivePickupKg) || 0;
    const estLitres = Number.parseFloat(effectivePickupLitres) || 0;

    setSubmittingPickup(true);
    try {
      await requestKitchenWastePickup({
        actor,
        shift: pickupShift,
        estimatedFoodWasteKg: estKg,
        estimatedWastewaterLitres: estLitres,
        notes: pickupNotes,
      });
      toast.success('Waste pickup requested', {
        description: `Eco Collector alerted for Shift ${pickupShift} (${estKg} kg waste, ${estLitres} L wastewater).`,
      });
      setPickupNotes('');
      setPickupKgDraft('');
      setPickupLitresDraft('');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to submit waste pickup request.';
      toast.error('Pickup request failed', { description: msg });
    } finally {
      setSubmittingPickup(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Daily Totals Summary */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FF8A3D]/15 text-[#FF8A3D]">
            <Scale className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-semibold text-[var(--mealo-muted)]">
              Food Waste Logged ({dateKey})
            </p>
            <p className="font-heading text-2xl font-bold tabular-nums">
              {totals.foodKg} kg
            </p>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#3B82F6]/15 text-[#2563EB] dark:text-[#60A5FA]">
            <Droplets className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-semibold text-[var(--mealo-muted)]">
              Wastewater Logged Today
            </p>
            <p className="font-heading text-2xl font-bold tabular-nums">
              {totals.waterLitres} L
            </p>
          </div>
        </Card>

        <Card className="p-4 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2F9E44]/15 text-[#2F9E44]">
            <Leaf className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-semibold text-[var(--mealo-muted)]">
              CO₂ Saved (Surplus Donated)
            </p>
            <p className="font-heading text-2xl font-bold tabular-nums">
              {totals.co2Saved} kg
            </p>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Waste & Wastewater Entry Form */}
        <Card className="p-5 lg:col-span-7 space-y-4">
          <CardHeader className="p-0">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
              <Recycle className="h-4 w-4" />
              <span>Kitchen Eco Tracking</span>
            </div>
            <CardTitle className="text-xl">
              Log Food Waste &amp; Wastewater
            </CardTitle>
          </CardHeader>

          <CardContent className="p-0">
            <form onSubmit={handleLogWaste} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="waste-kg">Food Waste Weight (kg)</Label>
                  <Input
                    id="waste-kg"
                    type="number"
                    min={0}
                    max={10000}
                    step="0.1"
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className="h-12 text-base font-bold tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="wastewater-litres">Wastewater (litres)</Label>
                  <Input
                    id="wastewater-litres"
                    type="number"
                    min={0}
                    max={50000}
                    step="1"
                    value={wastewaterLitres}
                    onChange={(e) => setWastewaterLitres(e.target.value)}
                    className="h-12 text-base font-bold tabular-nums"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="waste-category">Waste Type</Label>
                  <select
                    id="waste-category"
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as WasteCategory)
                    }
                    className="min-h-[48px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] px-3 text-sm font-semibold"
                  >
                    {WASTE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="waste-meal">Meal Period</Label>
                  <select
                    id="waste-meal"
                    value={mealPeriod}
                    onChange={(e) =>
                      setMealPeriod(e.target.value as WasteMealPeriod)
                    }
                    className="min-h-[48px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] px-3 text-sm font-semibold"
                  >
                    {MEAL_PERIODS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="waste-reason">Reason</Label>
                <div className="flex flex-wrap gap-2">
                  {QUICK_REASONS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setReason(chip)}
                      className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        reason === chip
                          ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                          : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <Input
                  id="waste-reason"
                  placeholder="Enter reason (e.g., Prep trimmings, burnt batch)"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="h-12"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="waste-notes">Notes (Optional)</Label>
                <Input
                  id="waste-notes"
                  placeholder="Bin location, batch details, or compost remarks..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <Button
                type="submit"
                size="staff"
                className="w-full"
                disabled={submittingLog}
              >
                {submittingLog ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" />
                )}
                <span>
                  {submittingLog
                    ? 'Saving Waste Entry...'
                    : 'Log Waste & Wastewater'}
                </span>
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Request Waste Pickup */}
        <Card className="p-5 lg:col-span-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <CardHeader className="p-0">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#FF8A3D]">
                <Truck className="h-4 w-4" />
                <span>Eco Collector Dispatch</span>
              </div>
              <CardTitle className="text-xl">Request Waste Pickup</CardTitle>
            </CardHeader>

            <p className="text-sm text-[var(--mealo-muted)]">
              Notify Eco Collectors to collect kitchen food waste bins and greywater drums at the service bay.
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pickup-kg">Estimated Food Waste (kg)</Label>
                <Input
                  id="pickup-kg"
                  type="number"
                  min={0}
                  max={10000}
                  step="0.1"
                  value={effectivePickupKg}
                  onChange={(e) => setPickupKgDraft(e.target.value)}
                  className="h-12 font-bold tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pickup-litres">
                  Estimated Wastewater (L)
                </Label>
                <Input
                  id="pickup-litres"
                  type="number"
                  min={0}
                  max={50000}
                  step="1"
                  value={effectivePickupLitres}
                  onChange={(e) => setPickupLitresDraft(e.target.value)}
                  className="h-12 font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pickup-shift">Pickup Shift</Label>
              <select
                id="pickup-shift"
                value={pickupShift}
                onChange={(e) =>
                  setPickupShift(Number(e.target.value) === 2 ? 2 : 1)
                }
                className="min-h-[48px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] px-3 text-sm font-semibold"
              >
                <option value={1}>Shift 1</option>
                <option value={2}>Shift 2</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pickup-notes">Service Bay Instructions</Label>
              <Input
                id="pickup-notes"
                placeholder="e.g., 2 compost drums + 1 oil canister ready at Gate B"
                value={pickupNotes}
                onChange={(e) => setPickupNotes(e.target.value)}
              />
            </div>
          </div>

          <Button
            type="button"
            size="staff"
            variant="accent"
            className="w-full"
            disabled={submittingPickup}
            onClick={handleRequestPickup}
          >
            {submittingPickup ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Truck className="h-5 w-5" />
            )}
            <span>
              {submittingPickup
                ? 'Sending Pickup Request...'
                : 'Request Waste Pickup'}
            </span>
          </Button>
        </Card>
      </div>

      {/* Live Lists: Today's Waste Logs & Pickup Requests */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-lg font-bold">
              Today&apos;s Waste Entries ({logs.length})
            </h3>
            <span className="text-xs text-[var(--mealo-muted)]">{dateKey}</span>
          </div>

          {logs.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--mealo-border)] p-4 text-sm text-[var(--mealo-muted)]">
              No waste entries recorded today yet.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {logs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral">
                        {formatEnumLabel(entry.category)}
                      </Badge>
                      <Badge variant="info">{formatEnumLabel(entry.mealPeriod)}</Badge>
                    </div>
                    <p className="text-sm font-semibold">
                      {entry.reason || 'Kitchen log'}
                    </p>
                    <p className="text-xs text-[var(--mealo-muted)]">
                      By {entry.loggedByName || 'Staff'}
                      {entry.notes ? ` · ${entry.notes}` : ''}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-heading text-base font-bold text-[#FF8A3D]">
                      {entry.weightKg} kg
                    </p>
                    <p className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                      {entry.wastewaterLitres ?? 0} L wastewater
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-lg font-bold">
              Pickup Requests ({pickupRequests.length})
            </h3>
            <Badge variant="info">Live Dispatch</Badge>
          </div>

          {pickupRequests.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--mealo-border)] p-4 text-sm text-[var(--mealo-muted)]">
              No pickup requests sent yet.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
              {pickupRequests.map((req) => {
                const isDone =
                  req.status === 'RECEIVED' || req.status === 'COLLECTED';
                return (
                  <div
                    key={req.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            isDone
                              ? 'success'
                              : req.status === 'ASSIGNED'
                                ? 'info'
                                : 'warning'
                          }
                        >
                          {formatEnumLabel(req.status)}
                        </Badge>
                        {req.destination && (
                          <Badge variant="neutral">
                            {formatEnumLabel(req.destination)}
                          </Badge>
                        )}
                        {req.weightMismatchFlag && (
                          <Badge variant="danger">
                            &gt;10% Variance ({req.weightVariancePercent ?? 0}%)
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm font-semibold tabular-nums">
                        Est: {req.estimatedFoodWasteKg} kg ·{' '}
                        {req.estimatedWastewaterLitres} L
                        {isDone
                          ? ` → Actual: ${req.collectedFoodWasteKg ?? 0} kg · ${req.collectedWastewaterLitres ?? 0} L`
                          : ''}
                      </p>
                      <p className="text-xs text-[var(--mealo-muted)]">
                        Shift {req.shift} · {req.date} · By {req.requestedByName}
                        {req.binTankCode ? ` · Bin/Tank ${req.binTankCode}` : ''}
                        {req.assignedCollectorName
                          ? ` · Confirmed by ${req.assignedCollectorName}`
                          : ''}
                        {req.notes ? ` · ${req.notes}` : ''}
                      </p>
                      {isDone && (
                        <p className="text-xs font-semibold text-[#2F9E44] tabular-nums">
                          {req.compostProducedKg ?? 0} kg compost ·{' '}
                          {req.wastewaterReusedLitres ?? 0} L water reused
                        </p>
                      )}
                    </div>
                    {req.photoDataUrl && (
                      <img
                        src={req.photoDataUrl}
                        alt={`Collector proof for ${req.id}`}
                        className="h-14 w-16 shrink-0 rounded-lg border border-[var(--mealo-border)] object-cover"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
