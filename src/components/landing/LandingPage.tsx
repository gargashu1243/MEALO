'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  Clock,
  Droplets,
  Leaf,
  QrCode,
  Recycle,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Navbar } from '@/components/common/Navbar';
import { OfflineIndicator } from '@/components/common/OfflineIndicator';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { AnimatedCounter } from '@/components/landing/AnimatedCounter';
import { MenuItemImage } from '@/components/menu/MenuItemImage';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { calculateItemPreviewEta } from '@/lib/domain/scheduling';
import { FALLBACK_MENU_ITEMS, subscribeMenuItems } from '@/lib/firebase/menuService';
import { subscribeQueueState } from '@/lib/firebase/orderService';
import { subscribePublicMetrics } from '@/lib/firebase/publicMetricsService';
import { resolveEffectiveQueueState } from '@/lib/firebase/queueHelpers';
import { subscribeDailyEcoSummaries } from '@/lib/firebase/wasteService';
import { formatINR } from '@/lib/utils';
import type {
  DailyEcoSummaryDoc,
  MenuItemDoc,
  PrepType,
  PublicMetricsDoc,
  QueueStateDoc,
} from '@/types/firestore';

type OrderStepKey = 'placed' | 'accepted' | 'preparing' | 'ready' | 'pickedUp';
const ORDER_STEPS: OrderStepKey[] = [
  'placed',
  'accepted',
  'preparing',
  'ready',
  'pickedUp',
];

function getPrepTypeKey(
  prepType: PrepType
): 'typeA' | 'typeB' | 'typeC' | 'typeD' {
  if (prepType === 'A') return 'typeA';
  if (prepType === 'B') return 'typeB';
  if (prepType === 'D') return 'typeD';
  return 'typeC';
}

export function LandingPage() {
  const tHero = useTranslations('hero');
  const tCounters = useTranslations('counters');
  const tPopular = useTranslations('popular');
  const tLiveEta = useTranslations('liveEta');
  const tLive = useTranslations('liveStatus');
  const tFlow = useTranslations('orderFlow');
  const tGreen = useTranslations('greenCampus');
  const tFooter = useTranslations('footer');
  const { locale, toggleLocale } = useAppPreferences();

  const [menuItems, setMenuItems] = useState<MenuItemDoc[]>(FALLBACK_MENU_ITEMS);
  const [menuLoaded, setMenuLoaded] = useState(true);
  const [queueState, setQueueState] = useState<QueueStateDoc | null>(null);
  const [publicMetrics, setPublicMetrics] = useState<PublicMetricsDoc | null>(
    null
  );
  const [ecoSummaries, setEcoSummaries] = useState<DailyEcoSummaryDoc[]>([]);

  const [etaQty, setEtaQty] = useState<number>(2);
  const [activeStepIndex, setActiveStepIndex] = useState<number>(3);

  useEffect(() => {
    const unsubMenu = subscribeMenuItems(
      (items) => {
        setMenuItems(items.length > 0 ? items : FALLBACK_MENU_ITEMS);
        setMenuLoaded(true);
      },
      () => {
        setMenuItems(FALLBACK_MENU_ITEMS);
        setMenuLoaded(true);
      }
    );
    const unsubQueue = subscribeQueueState(setQueueState, () => {});
    const unsubMetrics = subscribePublicMetrics(setPublicMetrics, () => {});
    const unsubEco = subscribeDailyEcoSummaries(90, setEcoSummaries, () => {});

    return () => {
      unsubMenu();
      unsubQueue();
      unsubMetrics();
      unsubEco();
    };
  }, []);

  const resolvedQueue = useMemo(
    () => resolveEffectiveQueueState(queueState),
    [queueState]
  );

  const etaContext = useMemo(
    () => ({
      kitchenDelayMinutes: resolvedQueue.kitchenDelayMinutes,
      queueStatus: resolvedQueue.queueStatus,
      busyReason: resolvedQueue.busyReason,
      delayNote: resolvedQueue.delayNote,
    }),
    [resolvedQueue]
  );

  const featuredDish = useMemo(() => {
    if (menuItems.length === 0) return null;
    return (
      menuItems.find((item) => item.featured && item.availabilityStatus !== 'UNAVAILABLE') ??
      menuItems.find((item) => item.featured) ??
      menuItems.find((item) => item.availabilityStatus !== 'UNAVAILABLE') ??
      menuItems[0]
    );
  }, [menuItems]);

  const showcaseDishes = useMemo(() => menuItems.slice(0, 4), [menuItems]);

  const featuredEta = useMemo(() => {
    if (!featuredDish) return null;
    return calculateItemPreviewEta(
      resolvedQueue.pendingQtyByItem,
      {
        itemId: featuredDish.id,
        name: featuredDish.name,
        prepType: featuredDish.prepType,
        availabilityStatus: featuredDish.availabilityStatus,
        qty: 1,
        batchSize: featuredDish.batchSize,
        batchTimeMinutes: featuredDish.batchTimeMinutes,
        bufferMinutes: featuredDish.bufferMinutes,
      },
      etaContext
    );
  }, [featuredDish, resolvedQueue.pendingQtyByItem, etaContext]);

  const interactiveEta = useMemo(() => {
    if (!featuredDish) return null;
    return calculateItemPreviewEta(
      resolvedQueue.pendingQtyByItem,
      {
        itemId: featuredDish.id,
        name: featuredDish.name,
        prepType: featuredDish.prepType,
        availabilityStatus:
          featuredDish.availabilityStatus === 'UNAVAILABLE'
            ? 'AVAILABLE'
            : featuredDish.availabilityStatus,
        qty: etaQty,
        batchSize: featuredDish.batchSize,
        batchTimeMinutes: featuredDish.batchTimeMinutes,
        bufferMinutes: featuredDish.bufferMinutes,
      },
      etaContext
    );
  }, [featuredDish, etaQty, resolvedQueue.pendingQtyByItem, etaContext]);

  const totalOrdersCount = publicMetrics?.totalOrders ?? 0;
  const avgReadyMinutes = useMemo(() => {
    if (!publicMetrics || publicMetrics.readyOrdersCount <= 0) return 0;
    return Number(
      (publicMetrics.totalReadyMinutes / publicMetrics.readyOrdersCount).toFixed(
        1
      )
    );
  }, [publicMetrics]);

  const totalCompostKg = useMemo(
    () =>
      Number(
        ecoSummaries
          .reduce((sum, row) => sum + (row.compostProducedKg ?? 0), 0)
          .toFixed(1)
      ),
    [ecoSummaries]
  );

  const totalWaterReusedL = useMemo(
    () =>
      Math.round(
        ecoSummaries.reduce(
          (sum, row) => sum + (row.wastewaterReusedLitres ?? 0),
          0
        )
      ),
    [ecoSummaries]
  );

  const queueLoadPct = Math.min(
    100,
    Math.round(
      (resolvedQueue.activeOrderCount /
        Math.max(1, resolvedQueue.manualActiveLimit)) *
        100
    )
  );

  const handlePreviewToast = () => {
    toast.success(tLive('toastTitle'), {
      description: tLive('toastDesc'),
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <OfflineIndicator />

      <main id="main-content" className="scroll-mt-24 flex-1">
        {/* HERO SECTION */}
        <section
          id="hero"
          className="scroll-mt-24 mx-auto max-w-7xl px-4 pt-12 pb-8 sm:px-6 sm:pt-16 lg:px-8 lg:pt-16"
        >
          <div className="mealo-hero-gradient overflow-hidden rounded-3xl p-6 text-white shadow-xl sm:p-10 lg:p-12">
            <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-10">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="flex flex-col justify-between lg:col-span-7"
              >
                <div>
                  <p className="text-sm font-medium text-white/90">
                    {tHero('kicker')}
                  </p>
                  <h1 className="scroll-mt-24 font-heading mt-3 max-w-2xl text-3xl font-bold leading-tight tracking-tight text-balance sm:text-5xl lg:text-[3.25rem]">
                    {tHero('title')}
                  </h1>
                  <p className="mt-4 max-w-xl text-base leading-relaxed text-white/90 sm:text-lg">
                    {tHero('subtitle')}
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Button asChild variant="white" size="lg">
                    <Link href="/login">
                      <span>{tHero('ctaPrimary')}</span>
                      <ArrowRight className="h-4 w-4 text-[#2F9E44]" />
                    </Link>
                  </Button>

                  <a
                    href="#menu"
                    className="inline-flex min-h-[48px] items-center rounded-xl px-4 text-sm font-semibold text-white underline underline-offset-4 hover:text-white/85 transition-colors whitespace-nowrap"
                  >
                    {tHero('ctaSecondary')}
                  </a>
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.4, delay: 0.08 }}
                className="lg:col-span-5"
              >
                {featuredDish ? (
                  <div className="relative h-64 w-full overflow-hidden rounded-2xl bg-black/25 shadow-lg sm:h-80 lg:h-full lg:min-h-[340px]">
                    <MenuItemImage
                      src={featuredDish.imageUrl}
                      alt={locale === 'hi' ? featuredDish.nameHi : featuredDish.name}
                      category={featuredDish.category}
                      unavailable={featuredDish.availabilityStatus === 'UNAVAILABLE'}
                      className="h-full w-full aspect-auto rounded-none"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/15" />

                    <div className="absolute top-4 left-4 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-[#1F2937] shadow-sm">
                        <Sparkles className="h-3.5 w-3.5 text-[#2F9E44]" />
                        {featuredDish.featured
                          ? tHero('featuredLabel')
                          : tHero('menuHighlightLabel')}
                      </span>
                    </div>

                    <div className="absolute bottom-4 left-4 right-4 flex flex-col gap-2">
                      <div className="flex items-end justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-heading truncate text-lg font-bold text-white sm:text-xl">
                            {locale === 'hi'
                              ? featuredDish.nameHi
                              : featuredDish.name}
                          </p>
                          <p className="text-xs text-white/85">
                            {featuredDish.category}
                          </p>
                        </div>
                        <span className="font-heading shrink-0 rounded-xl bg-white/95 px-3 py-1 text-sm font-bold text-[#2F9E44] tabular-nums shadow-sm">
                          {formatINR(featuredDish.price)}
                        </span>
                      </div>

                      {featuredEta && (
                        <div className="inline-flex w-fit items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 shadow-sm">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {featuredEta.kind === 'UNAVAILABLE'
                              ? tPopular('unavailable')
                              : featuredEta.kind === 'INSTANT'
                                ? featuredEta.rangeText
                                : locale === 'hi'
                                  ? `अभी ऑर्डर करने पर ~${featuredEta.minMinutes}–${featuredEta.maxMinutes} मिनट`
                                  : `Ready in ${featuredEta.minMinutes}–${featuredEta.maxMinutes} min`}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex h-64 w-full flex-col items-center justify-center rounded-2xl border border-white/25 bg-white/10 p-6 text-center backdrop-blur-sm sm:h-80 lg:h-full lg:min-h-[340px]">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/20 text-white">
                      <UtensilsCrossed className="h-7 w-7" />
                    </div>
                    <p className="font-heading mt-4 text-lg font-bold text-white">
                      {menuLoaded ? tHero('emptyTitle') : 'Mealo Smart Canteen'}
                    </p>
                    <p className="mt-2 max-w-xs text-xs leading-relaxed text-white/85 sm:text-sm">
                      {tHero('emptySubtitle')}
                    </p>
                  </div>
                )}
              </motion.div>
            </div>
          </div>

          {/* 4-COLUMN LIVE COUNTERS STRIP */}
          <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card>
              <CardContent className="p-5">
                <p className="font-heading text-2xl font-bold text-[#2F9E44] sm:text-3xl">
                  <AnimatedCounter target={totalOrdersCount} />
                </p>
                <p className="mt-1 text-xs font-medium text-[var(--mealo-muted)] sm:text-sm">
                  {tCounters('ordersCountLabel')}
                </p>
                {totalOrdersCount === 0 && (
                  <p className="mt-1 text-[11px] font-medium text-[#2F9E44]">
                    {tCounters('beFirstToOrder')}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <p className="font-heading text-2xl font-bold text-[#FF8A3D] sm:text-3xl">
                  <AnimatedCounter
                    target={avgReadyMinutes}
                    decimals={avgReadyMinutes > 0 ? 1 : 0}
                    unit={tCounters('avgReadyUnit')}
                  />
                </p>
                <p className="mt-1 text-xs font-medium text-[var(--mealo-muted)] sm:text-sm">
                  {tCounters('avgReadyLabel')}
                </p>
                {avgReadyMinutes === 0 && (
                  <p className="mt-1 text-[11px] font-medium text-[#FF8A3D]">
                    {tCounters('beFirstToOrder')}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <p className="font-heading text-2xl font-bold text-[#2F9E44] sm:text-3xl">
                  <AnimatedCounter
                    target={totalCompostKg}
                    decimals={totalCompostKg > 0 && totalCompostKg % 1 !== 0 ? 1 : 0}
                    unit={tCounters('wasteUnit')}
                  />
                </p>
                <p className="mt-1 text-xs font-medium text-[var(--mealo-muted)] sm:text-sm">
                  {tCounters('wasteCompostedLabel')}
                </p>
                {totalCompostKg === 0 && (
                  <p className="mt-1 text-[11px] text-[var(--mealo-muted)]">
                    {tCounters('noEcoDataYet')}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <p className="font-heading text-2xl font-bold text-[#3B82F6] sm:text-3xl">
                  <AnimatedCounter
                    target={totalWaterReusedL}
                    unit={tCounters('waterUnit')}
                  />
                </p>
                <p className="mt-1 text-xs font-medium text-[var(--mealo-muted)] sm:text-sm">
                  {tCounters('waterReusedLabel')}
                </p>
                {totalWaterReusedL === 0 && (
                  <p className="mt-1 text-[11px] text-[var(--mealo-muted)]">
                    {tCounters('noEcoDataYet')}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </section>

        {/* LIVE MENU PHOTO CARDS */}
        <section
          id="menu"
          className="scroll-mt-24 mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8"
        >
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h2 className="font-heading text-2xl font-bold tracking-tight sm:text-3xl">
                {tPopular('heading')}
              </h2>
              <p className="mt-1.5 text-sm text-[var(--mealo-muted)] sm:text-base">
                {tPopular('subheading')}
              </p>
            </div>
            <Link
              href="/student/menu"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#2F9E44] hover:underline whitespace-nowrap"
            >
              <span>{tPopular('viewAll')}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {showcaseDishes.length === 0 ? (
            <Card className="mt-8 border-dashed p-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2F9E44]/10 text-[#2F9E44]">
                <UtensilsCrossed className="h-6 w-6" />
              </div>
              <h3 className="font-heading mt-4 text-lg font-semibold">
                {tPopular('emptyTitle')}
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--mealo-muted)]">
                {tPopular('emptyDesc')}
              </p>
            </Card>
          ) : (
            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {showcaseDishes.map((dish) => {
                const preview = calculateItemPreviewEta(
                  resolvedQueue.pendingQtyByItem,
                  {
                    itemId: dish.id,
                    name: dish.name,
                    prepType: dish.prepType,
                    availabilityStatus: dish.availabilityStatus,
                    qty: 1,
                    batchSize: dish.batchSize,
                    batchTimeMinutes: dish.batchTimeMinutes,
                    bufferMinutes: dish.bufferMinutes,
                  },
                  etaContext
                );

                return (
                  <Card
                    key={dish.id}
                    className="group overflow-hidden transition-shadow hover:shadow-lg"
                  >
                    <MenuItemImage
                      src={dish.imageUrl}
                      alt={locale === 'hi' ? dish.nameHi : dish.name}
                      category={dish.category}
                      unavailable={dish.availabilityStatus === 'UNAVAILABLE'}
                      className="rounded-none"
                    />
                    <CardContent className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-heading text-base font-semibold leading-snug">
                          {locale === 'hi' ? dish.nameHi : dish.name}
                        </h3>
                        <span className="font-heading text-base font-bold text-[#2F9E44] tabular-nums shrink-0">
                          {formatINR(dish.price)}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-[var(--mealo-muted)]">
                        <span>{tPopular(getPrepTypeKey(dish.prepType))}</span>
                        {dish.calories ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{dish.calories} kcal</span>
                          </>
                        ) : null}
                      </div>
                      <div className="mt-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                            preview.kind === 'UNAVAILABLE'
                              ? 'bg-red-50 text-red-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {preview.kind === 'UNAVAILABLE'
                              ? tPopular('unavailable')
                              : preview.rangeText}
                          </span>
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        {/* 01. LIVE ETA BEFORE YOU PAY */}
        <section
          id="live-eta"
          className="scroll-mt-24 border-y border-[var(--mealo-border)] bg-[var(--mealo-surface)]/70 py-14"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-6">
              <p className="text-sm font-semibold text-[#2F9E44]">
                {tLiveEta('kicker')}
              </p>
              <h2 className="font-heading mt-2 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                {tLiveEta('title')}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[var(--mealo-muted)]">
                {tLiveEta('description')}
              </p>

              <div className="mt-6 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                <p className="text-xs font-semibold text-[var(--mealo-muted)]">
                  {tLiveEta('formulaTitle')}
                </p>
                <p className="mt-1 font-mono text-xs text-[var(--mealo-charcoal)] sm:text-sm">
                  {tLiveEta('formulaExpr')}
                </p>
              </div>
            </div>

            <div className="lg:col-span-6">
              <Card className="p-6 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--mealo-border)] pb-5">
                  <div>
                    <p className="text-xs font-medium text-[var(--mealo-muted)]">
                      {tLiveEta('sampleEtaLabel')}
                      {featuredDish
                        ? ` · ${locale === 'hi' ? featuredDish.nameHi : featuredDish.name}`
                        : ''}
                    </p>
                    {interactiveEta ? (
                      <p className="font-heading mt-1 text-3xl font-bold text-[#FF8A3D] tabular-nums">
                        {interactiveEta.kind === 'INSTANT'
                          ? interactiveEta.rangeText
                          : `${interactiveEta.minMinutes}–${interactiveEta.maxMinutes}`}{' '}
                        {interactiveEta.kind !== 'INSTANT' && (
                          <span className="text-base font-semibold text-[var(--mealo-charcoal)]">
                            {tCounters('avgReadyUnit')}
                          </span>
                        )}
                      </p>
                    ) : (
                      <div className="mt-1">
                        <p className="font-heading text-3xl font-bold text-[#FF8A3D] tabular-nums">
                          0{' '}
                          <span className="text-base font-semibold text-[var(--mealo-charcoal)]">
                            {tCounters('avgReadyUnit')}
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                          {tPopular('emptyTitle')}
                        </p>
                      </div>
                    )}
                  </div>

                  {interactiveEta && (
                    <div className="flex items-center gap-1.5 rounded-xl bg-[var(--mealo-cream)] p-1">
                      {[1, 2, 4].map((qty) => (
                        <button
                          key={qty}
                          type="button"
                          onClick={() => setEtaQty(qty)}
                          className={`min-h-[40px] rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                            etaQty === qty
                              ? 'bg-[#2F9E44] text-white shadow-sm'
                              : 'text-[var(--mealo-charcoal)] hover:bg-white/60 dark:hover:bg-white/10'
                          }`}
                        >
                          {qty}x
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2F9E44]/12 text-[#2F9E44]">
                      <QrCode className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="font-heading text-sm font-semibold">
                        {tLiveEta('qrTitle')}
                      </p>
                      <p className="text-xs text-[var(--mealo-muted)]">
                        {tLiveEta('qrHint')}
                      </p>
                    </div>
                  </div>
                  <Badge variant="success">{tLiveEta('instantBadge')}</Badge>
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* 02. ORDER FLOW & LIVE STATUS */}
        <section
          id="live-status"
          className="scroll-mt-24 mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8"
        >
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-[#FF8A3D]">
                {tLive('kicker')}
              </p>
              <h2 className="font-heading mt-2 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                {tLive('title')}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[var(--mealo-muted)]">
                {tLive('description')}
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handlePreviewToast}
              className="self-start lg:self-auto"
            >
              <Bell className="h-4 w-4 text-[#FF8A3D]" />
              <span>{tLive('previewToastBtn')}</span>
            </Button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {ORDER_STEPS.map((stepKey, idx) => {
              const isCompleted = idx <= activeStepIndex;
              const isCurrent = idx === activeStepIndex;
              return (
                <button
                  key={stepKey}
                  type="button"
                  onClick={() => setActiveStepIndex(idx)}
                  className={`flex min-h-[112px] flex-col justify-between rounded-2xl border p-4 text-left transition-all ${
                    isCurrent
                      ? 'border-[#2F9E44] bg-[var(--mealo-surface)] ring-2 ring-[#2F9E44]/20 shadow-md'
                      : isCompleted
                        ? 'border-[#2F9E44]/40 bg-[var(--mealo-surface)]'
                        : 'border-[var(--mealo-border)] bg-[var(--mealo-surface)]/60 opacity-80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[var(--mealo-muted)] tabular-nums">
                      0{idx + 1}
                    </span>
                    <CheckCircle2
                      className={`h-4 w-4 ${
                        isCompleted
                          ? 'text-[#2F9E44]'
                          : 'text-[var(--mealo-muted)]/40'
                      }`}
                    />
                  </div>
                  <div>
                    <p className="font-heading text-sm font-semibold">
                      {tLive(`steps.${stepKey}`)}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                      {tLive(`stepNotes.${stepKey}`)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 03. LIVE KITCHEN QUEUE & ADVANCE NEEDED-BY */}
        <section
          id="order-flow"
          className="scroll-mt-24 border-y border-[var(--mealo-border)] bg-[var(--mealo-surface)]/70 py-14"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-5">
              <p className="text-sm font-semibold text-[#2F9E44]">
                {tFlow('kicker')}
              </p>
              <h2 className="font-heading mt-2 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                {tFlow('title')}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[var(--mealo-muted)]">
                {tFlow('description')}
              </p>

              <Card className="mt-6 p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Clock className="h-4 w-4 text-[#FF8A3D]" />
                    <span className="text-xs font-medium text-[var(--mealo-muted)]">
                      {tFlow('activeOrdersLabel')}
                    </span>
                  </div>
                  <span className="font-heading text-sm font-bold text-[#2F9E44] tabular-nums">
                    {resolvedQueue.activeOrderCount} / {resolvedQueue.manualActiveLimit}
                  </span>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#EADFD0] dark:bg-[#26332C]">
                  <div
                    className={`h-full rounded-full transition-all ${
                      resolvedQueue.activeOrderCount >=
                      resolvedQueue.manualActiveLimit
                        ? 'bg-[#EF4444]'
                        : 'bg-[#2F9E44]'
                    }`}
                    style={{ width: `${queueLoadPct}%` }}
                  />
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[var(--mealo-border)] pt-3 text-xs text-[var(--mealo-muted)]">
                  <span>{tFlow('delayLabel')}</span>
                  <span>
                    {resolvedQueue.kitchenDelayMinutes > 0
                      ? `+${resolvedQueue.kitchenDelayMinutes} min`
                      : tFlow('noDelay')}
                  </span>
                </div>
              </Card>
            </div>

            <div className="lg:col-span-7">
              <Card className="p-6">
                <div className="flex flex-col justify-between gap-3 border-b border-[var(--mealo-border)] pb-4 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="font-heading text-base font-semibold">
                      {tFlow('queueHeader')}
                    </h3>
                    <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                      {tFlow('queueNote')}
                    </p>
                  </div>

                  <Badge
                    variant={
                      resolvedQueue.queueStatus === 'ACCEPTING'
                        ? 'success'
                        : 'danger'
                    }
                  >
                    {resolvedQueue.queueStatus === 'ACCEPTING'
                      ? tFlow('accepting')
                      : tFlow('busy')}
                  </Badge>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col justify-between rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)]/60 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-heading text-sm font-bold">
                        {tFlow('batchQueueTitle')}
                      </span>
                      <Badge variant="success">FCFS</Badge>
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed text-[var(--mealo-muted)]">
                      {tFlow('batchQueueDesc')}
                    </p>
                    <div className="mt-3 border-t border-[var(--mealo-border)] pt-2.5 text-xs text-[var(--mealo-muted)]">
                      {tFlow('batchQueueFooter')}
                    </div>
                  </div>

                  <div className="flex flex-col justify-between rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)]/60 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-heading text-sm font-bold">
                        {tFlow('advanceTitle')}
                      </span>
                      <Badge variant="warning">Needed-by</Badge>
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed text-[var(--mealo-muted)]">
                      {tFlow('advanceDesc')}
                    </p>
                    <div className="mt-3 border-t border-[var(--mealo-border)] pt-2.5 text-xs text-[var(--mealo-muted)]">
                      {tFlow('advanceFooter')}
                    </div>
                  </div>
                </div>

                <p className="mt-4 text-xs font-medium text-[var(--mealo-muted)]">
                  {tFlow('ruleNote')}
                </p>
              </Card>
            </div>
          </div>
        </section>

        {/* 04. GREEN CAMPUS (COMPOST + WATER REUSE) */}
        <section
          id="green-campus"
          className="scroll-mt-24 mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8"
        >
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-[#2F9E44]">
              {tGreen('kicker')}
            </p>
            <h2 className="font-heading mt-2 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
              {tGreen('title')}
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[var(--mealo-muted)]">
              {tGreen('description')}
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
            <Card className="p-6 sm:p-8">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2F9E44]/12 text-[#2F9E44]">
                <Recycle className="h-6 w-6" />
              </div>
              <h3 className="font-heading mt-5 text-xl font-semibold">
                {tGreen('compostTitle')}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--mealo-muted)]">
                {tGreen('compostDesc')}
              </p>
              <div className="mt-5 flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                <Leaf className="h-4 w-4" />
                <span className="tabular-nums">
                  {totalCompostKg} {tGreen('compostSuffix')}
                </span>
              </div>
            </Card>

            <Card className="p-6 sm:p-8">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#3B82F6]/12 text-[#3B82F6]">
                <Droplets className="h-6 w-6" />
              </div>
              <h3 className="font-heading mt-5 text-xl font-semibold">
                {tGreen('waterTitle')}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--mealo-muted)]">
                {tGreen('waterDesc')}
              </p>
              <div className="mt-5 flex items-center gap-2 text-sm font-semibold text-[#3B82F6]">
                <ShieldCheck className="h-4 w-4" />
                <span className="tabular-nums">
                  {totalWaterReusedL.toLocaleString('en-IN')} {tGreen('waterSuffix')}
                </span>
              </div>
            </Card>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-[var(--mealo-border)] bg-[var(--mealo-surface)] py-10">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
          <div>
            <div className="flex items-center gap-2">
              <UtensilsCrossed className="h-5 w-5 text-[#2F9E44]" />
              <span className="font-heading text-xl font-bold text-[#2F9E44]">
                Mealo
              </span>
            </div>
            <p className="mt-2 text-sm text-[var(--mealo-muted)]">
              {tFooter('tagline')}
            </p>
          </div>

          <div>
            <p className="font-heading text-sm font-semibold">
              {tFooter('portalsTitle')}
            </p>
            <ul className="mt-3 space-y-2 text-sm text-[var(--mealo-muted)]">
              <li>
                <Link href="/login?role=student" className="hover:text-[#2F9E44]">
                  {tFooter('studentPortal')}
                </Link>
              </li>
              <li>
                <Link href="/login?role=staff" className="hover:text-[#2F9E44]">
                  {tFooter('staffPortal')}
                </Link>
              </li>
              <li>
                <Link href="/login?role=collector" className="hover:text-[#2F9E44]">
                  {tFooter('collectorPortal')}
                </Link>
              </li>
              <li>
                <Link href="/login?role=admin" className="hover:text-[#2F9E44]">
                  {tFooter('adminPortal')}
                </Link>
              </li>
              <li>
                <Link href="/display" className="hover:text-[#2F9E44]">
                  {locale === 'hi'
                    ? 'काउंटर डिस्प्ले बोर्ड (/display)'
                    : 'Counter Display Board (/display)'}
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="font-heading text-sm font-semibold">
              {tFooter('hoursTitle')}
            </p>
            <p className="mt-3 text-sm text-[var(--mealo-muted)]">
              {tFooter('hoursValue')}
            </p>
          </div>

          <div className="flex flex-col items-start justify-between gap-4">
            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex min-h-[40px] items-center rounded-xl border border-[var(--mealo-border)] px-3.5 text-xs font-semibold hover:bg-[#2F9E44]/8"
            >
              {locale === 'en' ? 'Switch to हिंदी' : 'Switch to English'}
            </button>
            <p className="text-xs text-[var(--mealo-muted)]">
              {tFooter('copyright')}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
