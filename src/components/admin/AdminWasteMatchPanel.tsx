'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Droplets,
  Recycle,
  RotateCw,
  Scale,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import {
  fetchAllWasteLogs,
  fetchWastePickupRequests,
} from '@/lib/firebase/wasteService';
import type { WasteLogDoc, WastePickupRequestDoc } from '@/types/firestore';

type MatchFilter = 'ALL' | 'MISMATCH' | 'PENDING' | 'RECEIVED';

export function AdminWasteMatchPanel() {
  const [pickups, setPickups] = useState<WastePickupRequestDoc[]>([]);
  const [wasteLogs, setWasteLogs] = useState<WasteLogDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<MatchFilter>('ALL');
  const [previewPhoto, setPreviewPhoto] = useState<{
    title: string;
    src: string;
  } | null>(null);

  const loadWasteMatchData = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    setLoadError(null);
    try {
      const [pickupsRes, logsRes] = await Promise.allSettled([
        fetchWastePickupRequests(60),
        fetchAllWasteLogs(100),
      ]);

      const errors: string[] = [];
      if (pickupsRes.status === 'fulfilled') setPickups(pickupsRes.value);
      else errors.push(pickupsRes.reason instanceof Error ? pickupsRes.reason.message : 'Unable to load pickup requests.');

      if (logsRes.status === 'fulfilled') setWasteLogs(logsRes.value);
      else errors.push(logsRes.reason instanceof Error ? logsRes.reason.message : 'Unable to load waste logs.');

      if (errors.length > 0) setLoadError(errors[0]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadWasteMatchData(false);
  }, [loadWasteMatchData]);

  const stats = useMemo(() => {
    const received = pickups.filter(
      (p) => p.status === 'RECEIVED' || p.status === 'COLLECTED'
    );
    const mismatches = received.filter((p) => p.weightMismatchFlag);
    const estFood = received.reduce((s, p) => s + p.estimatedFoodWasteKg, 0);
    const colFood = received.reduce(
      (s, p) => s + (p.collectedFoodWasteKg ?? 0),
      0
    );
    const estWater = received.reduce(
      (s, p) => s + p.estimatedWastewaterLitres,
      0
    );
    const colWater = received.reduce(
      (s, p) => s + (p.collectedWastewaterLitres ?? 0),
      0
    );

    const compostKg = received
      .filter((p) => p.destination === 'COMPOST')
      .reduce((s, p) => s + (p.compostProducedKg ?? 0), 0);
    const vermiKg = received
      .filter((p) => p.destination === 'VERMICOMPOST')
      .reduce((s, p) => s + (p.compostProducedKg ?? 0), 0);
    const gardenKg = received
      .filter((p) => p.destination === 'GARDEN')
      .reduce((s, p) => s + (p.compostProducedKg ?? 0), 0);

    return {
      totalPickups: pickups.length,
      receivedCount: received.length,
      mismatchCount: mismatches.length,
      estFood: Math.round(estFood * 10) / 10,
      colFood: Math.round(colFood * 10) / 10,
      estWater: Math.round(estWater * 10) / 10,
      colWater: Math.round(colWater * 10) / 10,
      compostKg: Math.round(compostKg * 10) / 10,
      vermiKg: Math.round(vermiKg * 10) / 10,
      gardenKg: Math.round(gardenKg * 10) / 10,
      staffLogsCount: wasteLogs.filter((l) => l.loggedByRole !== 'collector')
        .length,
    };
  }, [pickups, wasteLogs]);

  const filteredPickups = useMemo(() => {
    return pickups.filter((p) => {
      if (filter === 'MISMATCH') return Boolean(p.weightMismatchFlag);
      if (filter === 'PENDING') {
        return p.status === 'PENDING' || p.status === 'ASSIGNED';
      }
      if (filter === 'RECEIVED') {
        return p.status === 'RECEIVED' || p.status === 'COLLECTED';
      }
      return true;
    });
  }, [pickups, filter]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-4 py-3 text-sm text-[#92400E] dark:text-[#FCD34D]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Could not load all waste reconciliation records ({loadError}).
              Ensure the latest Firestore security rules are published.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={() => void loadWasteMatchData(true)}
          >
            <RotateCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {/* KPI Reconciliation Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--mealo-muted)]">
            <span>Dispatches Matched</span>
            <Recycle className="h-4 w-4 text-[#2F9E44]" />
          </div>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {stats.receivedCount} / {stats.totalPickups}
          </p>
          <p className="mt-1 text-[11px] text-[var(--mealo-muted)] tabular-nums">
            {stats.staffLogsCount} kitchen waste logs recorded
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--mealo-muted)]">
            <span>&gt;10% Variance Alerts</span>
            <AlertTriangle className="h-4 w-4 text-[#FF8A3D]" />
          </div>
          <p
            className={`mt-1 font-heading text-2xl font-bold tabular-nums ${
              stats.mismatchCount > 0
                ? 'text-[#B91C1C] dark:text-[#F87171]'
                : 'text-[#2F9E44]'
            }`}
          >
            {stats.mismatchCount}
          </p>
          <p className="mt-1 text-[11px] text-[var(--mealo-muted)]">
            Staff vs. Collector scale audit
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--mealo-muted)]">
            <span>Food Waste (Est vs Col)</span>
            <Scale className="h-4 w-4 text-[#2F9E44]" />
          </div>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {stats.estFood} / {stats.colFood} kg
          </p>
          <p className="mt-1 text-[11px] text-[var(--mealo-muted)] tabular-nums">
            Compost {stats.compostKg} · Vermi {stats.vermiKg} · Garden{' '}
            {stats.gardenKg} kg
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-[var(--mealo-muted)]">
            <span>Wastewater (Est vs Col)</span>
            <Droplets className="h-4 w-4 text-[#0284C7]" />
          </div>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {stats.estWater} / {stats.colWater} L
          </p>
          <p className="mt-1 text-[11px] text-[var(--mealo-muted)]">
            Tank intake verified at reception
          </p>
        </Card>
      </div>

      {/* Match Table / Cards */}
      <Card className="p-5 space-y-4">
        <CardHeader className="p-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-lg">
                Waste vs. Eco Collector Weight Reconciliation
              </CardTitle>
              <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                Compares Kitchen Staff dispatch estimates against Collector-weighed kg/litres, destination, and QR/photo proof.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['ALL', `All (${pickups.length})`],
                  ['MISMATCH', `Mismatch >10% (${stats.mismatchCount})`],
                  ['RECEIVED', `Received (${stats.receivedCount})`],
                  [
                    'PENDING',
                    `Open (${pickups.length - stats.receivedCount})`,
                  ],
                ] as Array<[MatchFilter, string]>
              ).map(([key, label]) => (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={filter === key ? 'default' : 'outline'}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredPickups.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--mealo-border)] py-12 text-center text-sm text-[var(--mealo-muted)]">
              No pickup records match this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPickups.map((p) => {
                const isDone =
                  p.status === 'RECEIVED' || p.status === 'COLLECTED';
                return (
                  <div
                    key={p.id}
                    className={`rounded-2xl border p-4 space-y-3 ${
                      p.weightMismatchFlag
                        ? 'border-[#EF4444]/45 bg-[#EF4444]/5'
                        : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-[#2F9E44] tabular-nums">
                            {p.date} · Shift {p.shift}
                          </span>
                          <Badge
                            variant={
                              isDone
                                ? p.weightMismatchFlag
                                  ? 'danger'
                                  : 'success'
                                : 'warning'
                            }
                          >
                            {p.status}
                          </Badge>
                          {p.weightMismatchFlag ? (
                            <Badge variant="danger">
                              <AlertTriangle className="h-3 w-3" />
                              <span className="tabular-nums">
                                Variance {p.weightVariancePercent ?? 0}% (&gt;10%)
                              </span>
                            </Badge>
                          ) : isDone ? (
                            <Badge variant="success">
                              <CheckCircle2 className="h-3 w-3" />
                              <span className="tabular-nums">
                                Match ({p.weightVariancePercent ?? 0}% diff)
                              </span>
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                          Staff: <strong>{p.requestedByName}</strong>
                          {p.assignedCollectorName
                            ? ` · Collector: ${p.assignedCollectorName}`
                            : ''}
                          {p.binTankCode ? ` · QR: ${p.binTankCode}` : ''}
                          {p.destination ? ` · Dest: ${p.destination}` : ''}
                        </p>
                      </div>

                      {p.photoDataUrl && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setPreviewPhoto({
                              title: `${p.date} Shift ${p.shift} (${p.binTankCode ?? 'Proof'})`,
                              src: p.photoDataUrl!,
                            })
                          }
                        >
                          <Camera className="h-3.5 w-3.5 text-[#2F9E44]" />
                          <span>View Photo Proof</span>
                        </Button>
                      )}
                    </div>

                    <div className="grid gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-3 text-xs sm:grid-cols-3 tabular-nums">
                      <div>
                        <span className="text-[var(--mealo-muted)]">
                          Food Waste (Staff vs. Collector)
                        </span>
                        <p className="mt-0.5 font-semibold">
                          Est {p.estimatedFoodWasteKg} kg → Col{' '}
                          {isDone ? `${p.collectedFoodWasteKg ?? 0} kg` : 'Pending'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[var(--mealo-muted)]">
                          Wastewater (Staff vs. Collector)
                        </span>
                        <p className="mt-0.5 font-semibold">
                          Est {p.estimatedWastewaterLitres} L → Col{' '}
                          {isDone
                            ? `${p.collectedWastewaterLitres ?? 0} L`
                            : 'Pending'}
                        </p>
                      </div>
                      <div>
                        <span className="text-[var(--mealo-muted)]">
                          Eco Output Produced
                        </span>
                        <p className="mt-0.5 font-semibold text-[#2F9E44]">
                          {isDone
                            ? `${p.compostProducedKg ?? 0} kg ${p.destination ?? 'COMPOST'} · ${p.wastewaterReusedLitres ?? 0} L reused`
                            : 'Awaiting Collector intake'}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(previewPhoto)}
        onOpenChange={(open) => {
          if (!open) setPreviewPhoto(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Collector Weight &amp; Bin Photo Proof</DialogTitle>
            <DialogDescription>{previewPhoto?.title}</DialogDescription>
          </DialogHeader>
          {previewPhoto && (
            <div className="overflow-hidden rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)]">
              <img
                src={previewPhoto.src}
                alt={previewPhoto.title}
                className="max-h-[420px] w-full object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
