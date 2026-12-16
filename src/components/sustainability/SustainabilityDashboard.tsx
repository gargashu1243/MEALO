'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Droplets,
  Leaf,
  Recycle,
  RotateCw,
  Scale,
  Sprout,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  fetchAllWasteLogs,
  fetchDailyEcoSummaries,
  fetchWastePickupRequests,
} from '@/lib/firebase/wasteService';
import type {
  DailyEcoSummaryDoc,
  UserRole,
  WasteLogDoc,
  WastePickupRequestDoc,
} from '@/types/firestore';

const PIE_COLORS = ['#2F9E44', '#0D9488', '#FF8A3D'];

export function SustainabilityDashboard({ role }: { role: UserRole }) {
  const [summaries, setSummaries] = useState<DailyEcoSummaryDoc[]>([]);
  const [wasteLogs, setWasteLogs] = useState<WasteLogDoc[]>([]);
  const [pickups, setPickups] = useState<WastePickupRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const canInspectOperations =
    role === 'admin' || role === 'staff' || role === 'collector';

  const loadEcoData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      setLoadError(null);
      try {
        const tasks: Array<Promise<unknown>> = [fetchDailyEcoSummaries(30)];
        if (canInspectOperations) {
          tasks.push(fetchAllWasteLogs(120), fetchWastePickupRequests(60));
        }

        const results = await Promise.allSettled(tasks);
        const errors: string[] = [];

        const ecoRes = results[0] as PromiseSettledResult<DailyEcoSummaryDoc[]>;
        if (ecoRes.status === 'fulfilled') setSummaries(ecoRes.value);
        else errors.push(ecoRes.reason instanceof Error ? ecoRes.reason.message : 'Unable to load eco summaries.');

        if (canInspectOperations) {
          const logsRes = results[1] as PromiseSettledResult<WasteLogDoc[]>;
          const pickupsRes = results[2] as PromiseSettledResult<
            WastePickupRequestDoc[]
          >;
          if (logsRes.status === 'fulfilled') setWasteLogs(logsRes.value);
          else errors.push(logsRes.reason instanceof Error ? logsRes.reason.message : 'Unable to load waste logs.');

          if (pickupsRes.status === 'fulfilled') setPickups(pickupsRes.value);
          else errors.push(pickupsRes.reason instanceof Error ? pickupsRes.reason.message : 'Unable to load pickups.');
        }

        if (errors.length > 0) setLoadError(errors[0]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [canInspectOperations]
  );

  useEffect(() => {
    void loadEcoData(false);
  }, [loadEcoData]);

  const totals = useMemo(() => {
    let totalWasteKg = 0;
    let compostProducedKg = 0;
    let vermicompostKg = 0;
    let gardenMulchKg = 0;
    let wastewaterCollectedLitres = 0;
    let wastewaterTreatedLitres = 0;
    let wastewaterReusedLitres = 0;
    let surplusDonatedKg = 0;
    let co2SavedKg = 0;
    let totalOrdersCompleted = 0;
    let zeroWasteBonusCount = 0;

    for (const s of summaries) {
      totalWasteKg += Number(s.totalWasteKg) || 0;
      compostProducedKg += Number(s.compostProducedKg) || 0;
      vermicompostKg += Number(s.vermicompostKg) || 0;
      gardenMulchKg += Number(s.gardenMulchKg) || 0;
      wastewaterCollectedLitres += Number(s.wastewaterCollectedLitres) || 0;
      wastewaterTreatedLitres += Number(s.wastewaterTreatedLitres) || 0;
      wastewaterReusedLitres += Number(s.wastewaterReusedLitres) || 0;
      surplusDonatedKg += Number(s.surplusDonatedKg) || 0;
      co2SavedKg += Number(s.co2SavedKg) || 0;
      totalOrdersCompleted += Number(s.totalOrdersCompleted) || 0;
      zeroWasteBonusCount += Number(s.zeroWasteBonusCount) || 0;
    }

    const reusePct =
      wastewaterCollectedLitres > 0
        ? Math.min(
            100,
            Math.round((wastewaterReusedLitres / wastewaterCollectedLitres) * 100)
          )
        : 0;

    return {
      totalWasteKg: Number(totalWasteKg.toFixed(1)),
      compostProducedKg: Number(compostProducedKg.toFixed(1)),
      vermicompostKg: Number(vermicompostKg.toFixed(1)),
      gardenMulchKg: Number(gardenMulchKg.toFixed(1)),
      compostPitKg: Number(
        Math.max(0, compostProducedKg - vermicompostKg - gardenMulchKg).toFixed(1)
      ),
      wastewaterCollectedLitres: Math.round(wastewaterCollectedLitres),
      wastewaterTreatedLitres: Math.round(wastewaterTreatedLitres),
      wastewaterReusedLitres: Math.round(wastewaterReusedLitres),
      reusePct,
      surplusDonatedKg: Number(surplusDonatedKg.toFixed(1)),
      co2SavedKg: Number(co2SavedKg.toFixed(1)),
      totalOrdersCompleted,
      zeroWasteBonusCount,
    };
  }, [summaries]);

  const dailyChartData = useMemo(
    () =>
      summaries.map((s) => ({
        dateLabel: s.date.slice(5),
        fullDate: s.date,
        foodWasteKg: Number((s.totalWasteKg ?? 0).toFixed(2)),
        compostKg: Number((s.compostProducedKg ?? 0).toFixed(2)),
        surplusKg: Number((s.surplusDonatedKg ?? 0).toFixed(2)),
        waterCollectedL: Math.round(s.wastewaterCollectedLitres ?? 0),
        waterTreatedL: Math.round(s.wastewaterTreatedLitres ?? 0),
        waterReusedL: Math.round(s.wastewaterReusedLitres ?? 0),
      })),
    [summaries]
  );

  const destinationPieData = useMemo(() => {
    const entries = [
      { name: 'Compost Pit', value: totals.compostPitKg },
      { name: 'Vermicompost Bed', value: totals.vermicompostKg },
      { name: 'Campus Garden', value: totals.gardenMulchKg },
    ].filter((e) => e.value > 0);
    return entries;
  }, [totals.compostPitKg, totals.vermicompostKg, totals.gardenMulchKg]);

  const receivedPickups = useMemo(
    () =>
      pickups.filter((r) => r.status === 'RECEIVED' || r.status === 'COLLECTED'),
    [pickups]
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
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
              Could not load all sustainability telemetry ({loadError}). Ensure
              the latest Firestore security rules are published.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={() => void loadEcoData(true)}
          >
            <RotateCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {/* KPI Metrics Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--mealo-muted)]">
              Food Waste Tracked
            </span>
            <Scale className="h-4 w-4 text-[#FF8A3D]" />
          </div>
          <p className="mt-2 font-heading text-3xl font-bold tabular-nums">
            {totals.totalWasteKg} kg
          </p>
          <p className="mt-1 text-xs text-[var(--mealo-muted)] tabular-nums">
            {totals.surplusDonatedKg} kg surplus donated
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--mealo-muted)]">
              Compost Produced
            </span>
            <Sprout className="h-4 w-4 text-[#2F9E44]" />
          </div>
          <p className="mt-2 font-heading text-3xl font-bold tabular-nums text-[#2F9E44]">
            {totals.compostProducedKg} kg
          </p>
          <p className="mt-1 text-xs text-[var(--mealo-muted)] tabular-nums">
            Pit {totals.compostPitKg} · Vermi {totals.vermicompostKg} · Garden{' '}
            {totals.gardenMulchKg} kg
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--mealo-muted)]">
              Wastewater Reused
            </span>
            <Droplets className="h-4 w-4 text-[#2563EB] dark:text-[#60A5FA]" />
          </div>
          <p className="mt-2 font-heading text-3xl font-bold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
            {totals.wastewaterReusedLitres} L
          </p>
          <p className="mt-1 text-xs text-[var(--mealo-muted)] tabular-nums">
            {totals.wastewaterCollectedLitres} L collected ·{' '}
            {totals.wastewaterTreatedLitres} L treated ({totals.reusePct}%)
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--mealo-muted)]">
              Carbon &amp; Eco Orders
            </span>
            <Leaf className="h-4 w-4 text-[#2F9E44]" />
          </div>
          <p className="mt-2 font-heading text-3xl font-bold tabular-nums">
            {totals.co2SavedKg} kg CO₂
          </p>
          <p className="mt-1 text-xs text-[var(--mealo-muted)] tabular-nums">
            {totals.zeroWasteBonusCount} advance orders · {totals.totalOrdersCompleted}{' '}
            served
          </p>
        </Card>
      </div>

      {dailyChartData.length === 0 ? (
        <Card className="p-10 text-center">
          <Recycle className="mx-auto h-10 w-10 text-[#2F9E44]" />
          <h3 className="mt-3 font-heading text-lg font-bold">
            No Sustainability Telemetry Logged Yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--mealo-muted)]">
            Kitchen waste logs, Eco Collector RECEIVED collections, and completed orders populate these live Recharts analytics automatically.
          </p>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Chart 1: Food Waste vs Compost Produced */}
          <Card className="p-5 lg:col-span-6">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-base font-bold">
                Food Waste Collected vs. Compost Produced (kg)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dailyChartData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="dateLabel" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend />
                    <Bar
                      dataKey="foodWasteKg"
                      name="Food Waste (kg)"
                      fill="#FF8A3D"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="compostKg"
                      name="Compost Produced (kg)"
                      fill="#2F9E44"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Chart 2: Wastewater Collected vs Treated vs Reused */}
          <Card className="p-5 lg:col-span-6">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-base font-bold">
                Wastewater Collected, Treated &amp; Reused (Litres)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dailyChartData}
                    margin={{ top: 8, right: 12, left: -10, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="dateLabel" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend />
                    <Bar
                      dataKey="waterCollectedL"
                      name="Collected (L)"
                      fill="#64748B"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="waterTreatedL"
                      name="Treated (L)"
                      fill="#3B82F6"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="waterReusedL"
                      name="Reused (L)"
                      fill="#0D9488"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Chart 3: Compost & Organic Processing Destinations */}
          <Card className="p-5 lg:col-span-5">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-base font-bold">
                Compost Output by Destination (kg)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {destinationPieData.length === 0 ? (
                <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[var(--mealo-border)] text-sm text-[var(--mealo-muted)]">
                  No composted batches recorded yet.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={destinationPieData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={86}
                        paddingAngle={3}
                      >
                        {destinationPieData.map((entry, idx) => (
                          <Cell
                            key={entry.name}
                            fill={PIE_COLORS[idx % PIE_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Operational Ledger (Admin, Staff, Collector) OR Campus Eco Summary Highlights (Student) */}
          <Card className="p-5 lg:col-span-7">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-base font-bold">
                {canInspectOperations
                  ? `Verified RECEIVED Collections (${receivedPickups.length})`
                  : 'Campus Circular Kitchen Benchmarks'}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {canInspectOperations ? (
                receivedPickups.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[var(--mealo-border)] p-6 text-center text-sm text-[var(--mealo-muted)]">
                    No Eco Collector RECEIVED logs yet ({wasteLogs.length} total kitchen waste entries).
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                    {receivedPickups.slice(0, 12).map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="success">{req.status}</Badge>
                            {req.destination && (
                              <Badge variant="info">{req.destination}</Badge>
                            )}
                            {req.weightMismatchFlag && (
                              <Badge variant="danger">
                                <AlertTriangle className="h-3 w-3" />
                                <span>
                                  &gt;10% ({req.weightVariancePercent ?? 0}%)
                                </span>
                              </Badge>
                            )}
                            <span className="font-mono text-xs text-[var(--mealo-muted)]">
                              {req.binTankCode ?? req.id} · {req.date}
                            </span>
                          </div>
                          <p className="text-xs font-semibold tabular-nums">
                            {req.collectedFoodWasteKg ?? 0} kg food →{' '}
                            {req.compostProducedKg ?? 0} kg compost ·{' '}
                            {req.collectedWastewaterLitres ?? 0} L →{' '}
                            {req.wastewaterReusedLitres ?? 0} L reused
                          </p>
                        </div>
                        {req.photoDataUrl && (
                          <img
                            src={req.photoDataUrl}
                            alt="Proof"
                            className="h-12 w-14 shrink-0 rounded-lg border border-[var(--mealo-border)] object-cover"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                    <p className="text-xs font-semibold text-[var(--mealo-muted)]">
                      Organic Compost Conversion
                    </p>
                    <p className="mt-1 font-heading text-xl font-bold text-[#2F9E44] tabular-nums">
                      {totals.compostProducedKg} kg
                    </p>
                    <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                      Kitchen scraps turned into nutrient manure for campus gardens.
                    </p>
                  </div>
                  <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                    <p className="text-xs font-semibold text-[var(--mealo-muted)]">
                      Greywater Irrigation Reuse
                    </p>
                    <p className="mt-1 font-heading text-xl font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
                      {totals.reusePct}% ({totals.wastewaterReusedLitres} L)
                    </p>
                    <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                      Treated washbay water routed back to campus greenery.
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
