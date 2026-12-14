'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Award, BarChart3, Droplets, Leaf, Sprout } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  calculateStudentGreenMetrics,
  getEcoTierLabel,
} from '@/lib/domain/sustainability';
import { subscribeStudentOrders } from '@/lib/firebase/orderService';
import { subscribeDailyEcoSummaries } from '@/lib/firebase/wasteService';
import type { DailyEcoSummaryDoc, OrderDoc } from '@/types/firestore';

export function StudentGreenImpactCard({
  uid,
  storedEcoPoints,
}: {
  uid: string;
  storedEcoPoints: number;
}) {
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [summaries, setSummaries] = useState<DailyEcoSummaryDoc[]>([]);

  useEffect(() => {
    const unsubOrders = subscribeStudentOrders(uid, setOrders, () => {});
    const unsubEco = subscribeDailyEcoSummaries(14, setSummaries, () => {});
    return () => {
      unsubOrders();
      unsubEco();
    };
  }, [uid]);

  const metrics = useMemo(
    () =>
      calculateStudentGreenMetrics({
        storedEcoPoints,
        orders,
      }),
    [storedEcoPoints, orders]
  );

  const tierInfo = useMemo(
    () => getEcoTierLabel(metrics.ecoPoints),
    [metrics.ecoPoints]
  );

  const campusTotals = useMemo(() => {
    let compostKg = 0;
    let waterReusedL = 0;
    for (const s of summaries) {
      compostKg += Number(s.compostProducedKg) || 0;
      waterReusedL += Number(s.wastewaterReusedLitres) || 0;
    }
    return {
      compostKg: Number(compostKg.toFixed(1)),
      waterReusedL: Math.round(waterReusedL),
    };
  }, [summaries]);

  return (
    <Card className="border-[#2F9E44]/30 bg-gradient-to-br from-[#2F9E44]/8 via-[var(--mealo-surface)] to-[#FF8A3D]/6 p-6">
      <CardHeader className="p-0 pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
              <Leaf className="h-4 w-4" />
              <span>Your Green Impact</span>
            </div>
            <CardTitle className="mt-1 text-xl">
              {tierInfo.tier} ·{' '}
              <span className="text-[#2F9E44] tabular-nums">
                {metrics.ecoPoints} Eco Points
              </span>
            </CardTitle>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/sustainability">
              <BarChart3 className="h-4 w-4 text-[#2F9E44]" />
              <span>Campus Eco Charts</span>
            </Link>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-0 space-y-4">
        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[var(--mealo-muted)]">
            <span>
              Earn <strong>+10 pts</strong> per advance order pickup ·{' '}
              <strong>+5 pts</strong> per instant pickup
            </span>
            <span className="font-semibold tabular-nums">
              {tierInfo.nextThreshold
                ? `${metrics.ecoPoints} / ${tierInfo.nextThreshold} pts`
                : 'Max Tier Reached'}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--mealo-border)]">
            <div
              className="h-full rounded-full bg-[#2F9E44] transition-all duration-500"
              style={{ width: `${tierInfo.progressPct}%` }}
            />
          </div>
        </div>

        {/* Personal & Campus Stats */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mealo-muted)]">
              <Award className="h-3.5 w-3.5 text-[#2F9E44]" />
              <span>Advance Orders Served</span>
            </div>
            <p className="mt-1 font-heading text-xl font-bold tabular-nums">
              {metrics.preOrdersCompleted}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mealo-muted)]">
              <Leaf className="h-3.5 w-3.5 text-[#FF8A3D]" />
              <span>Prep Waste Avoided</span>
            </div>
            <p className="mt-1 font-heading text-xl font-bold tabular-nums">
              {metrics.estimatedFoodSavedKg} kg
            </p>
          </div>

          <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mealo-muted)]">
              <Sprout className="h-3.5 w-3.5 text-[#2F9E44]" />
              <span>Campus Compost</span>
            </div>
            <p className="mt-1 font-heading text-xl font-bold tabular-nums text-[#2F9E44]">
              {campusTotals.compostKg} kg
            </p>
          </div>

          <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mealo-muted)]">
              <Droplets className="h-3.5 w-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
              <span>Water Reused</span>
            </div>
            <p className="mt-1 font-heading text-xl font-bold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
              {campusTotals.waterReusedL} L
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
