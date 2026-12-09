'use client';

import React, { useState } from 'react';
import Image, { type StaticImageData } from 'next/image';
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
  UtensilsCrossed,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import heroBowlImg from '@/assets/images/hero_canteen_bowl_1796816230697.jpg';
import masalaDosaImg from '@/assets/images/dish_masala_dosa_1796816231992.jpg';
import paneerBowlImg from '@/assets/images/dish_paneer_bowl_1796816230338.jpg';
import vegBiryaniImg from '@/assets/images/dish_veg_biryani_1796816230279.jpg';
import coffeeSamosaImg from '@/assets/images/dish_coffee_samosa_1796816233556.jpg';

import { Navbar } from '@/components/common/Navbar';
import { OfflineIndicator } from '@/components/common/OfflineIndicator';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { AnimatedCounter } from '@/components/landing/AnimatedCounter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { calculateInstantEtaRange } from '@/lib/domain/scheduling';
import {
  calculateSlotAllocation,
  getCapacityAlertLevel,
} from '@/lib/domain/slots';
import { formatINR } from '@/lib/utils';

interface FeaturedDish {
  id: string;
  nameEn: string;
  nameHi: string;
  price: number;
  prepTypeKey: 'typeA' | 'typeB' | 'typeC';
  etaLabelEn: string;
  etaLabelHi: string;
  calories: number;
  image: StaticImageData;
}

const FEATURED_DISHES: FeaturedDish[] = [
  {
    id: 'masala-dosa',
    nameEn: 'Crispy Masala Dosa',
    nameHi: 'क्रिस्पी मसाला डोसा',
    price: 75,
    prepTypeKey: 'typeB',
    etaLabelEn: '8–12 min',
    etaLabelHi: '8–12 मिनट',
    calories: 420,
    image: masalaDosaImg,
  },
  {
    id: 'paneer-bowl',
    nameEn: 'Charred Paneer Makhani Bowl',
    nameHi: 'पनीर मखनी राइस बाउल',
    price: 120,
    prepTypeKey: 'typeC',
    etaLabelEn: '10–14 min',
    etaLabelHi: '10–14 मिनट',
    calories: 560,
    image: paneerBowlImg,
  },
  {
    id: 'veg-biryani',
    nameEn: 'Claypot Veg Dum Biryani',
    nameHi: 'हांडी वेज दम बिरयानी',
    price: 110,
    prepTypeKey: 'typeC',
    etaLabelEn: '6–10 min',
    etaLabelHi: '6–10 मिनट',
    calories: 510,
    image: vegBiryaniImg,
  },
  {
    id: 'coffee-samosa',
    nameEn: 'Filter Coffee & Samosa Pair',
    nameHi: 'फिल्टर कॉफी और समोसा',
    price: 50,
    prepTypeKey: 'typeA',
    etaLabelEn: '3–5 min',
    etaLabelHi: '3–5 मिनट',
    calories: 310,
    image: coffeeSamosaImg,
  },
];

interface IntervalSlotPreview {
  id: string;
  windowLabel: string;
  kitchenStartLabel: string;
  totalCapacity: number;
  bookedCount: number;
  manualStatus: 'OPEN' | 'CLOSED';
}

const INTERVAL_SLOTS: IntervalSlotPreview[] = [
  {
    id: 'slot-1030',
    windowLabel: '10:30–10:40',
    kitchenStartLabel: '10:15 AM',
    totalCapacity: 50,
    bookedCount: 24,
    manualStatus: 'OPEN',
  },
  {
    id: 'slot-1040',
    windowLabel: '10:40–10:50',
    kitchenStartLabel: '10:25 AM',
    totalCapacity: 50,
    bookedCount: 33,
    manualStatus: 'OPEN',
  },
  {
    id: 'slot-1050',
    windowLabel: '10:50–11:00',
    kitchenStartLabel: '10:35 AM',
    totalCapacity: 50,
    bookedCount: 40,
    manualStatus: 'OPEN',
  },
  {
    id: 'slot-1100',
    windowLabel: '11:00–11:10',
    kitchenStartLabel: '10:45 AM',
    totalCapacity: 50,
    bookedCount: 40,
    manualStatus: 'CLOSED',
  },
];

type OrderStepKey = 'placed' | 'accepted' | 'preparing' | 'ready' | 'pickedUp';
const ORDER_STEPS: OrderStepKey[] = [
  'placed',
  'accepted',
  'preparing',
  'ready',
  'pickedUp',
];

export function LandingPage() {
  const tHero = useTranslations('hero');
  const tCounters = useTranslations('counters');
  const tPopular = useTranslations('popular');
  const tSkip = useTranslations('skipQueue');
  const tLive = useTranslations('liveStatus');
  const tPre = useTranslations('preOrder');
  const tGreen = useTranslations('greenCampus');
  const tFooter = useTranslations('footer');
  const { locale, toggleLocale } = useAppPreferences();

  const [etaQty, setEtaQty] = useState<number>(2);
  const [activeStepIndex, setActiveStepIndex] = useState<number>(3);
  const [selectedSlotId, setSelectedSlotId] = useState<string>('slot-1040');

  const liveEta = calculateInstantEtaRange({
    queueWaitMinutes: 5,
    qty: etaQty,
    batchSize: 2,
    batchTimeMinutes: 5,
    bufferMinutes: 2,
  });

  const selectedSlot =
    INTERVAL_SLOTS.find((s) => s.id === selectedSlotId) ?? INTERVAL_SLOTS[0];
  const selectedAlloc = calculateSlotAllocation(selectedSlot.totalCapacity);
  const selectedAlert = getCapacityAlertLevel(
    selectedSlot.bookedCount,
    selectedAlloc.onlineCapacity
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

      <main className="flex-1">
        {/* HERO SECTION */}
        <section className="mx-auto max-w-7xl px-4 pt-6 pb-8 sm:px-6 lg:px-8 lg:pt-10">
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
                  <h1 className="font-heading mt-3 max-w-2xl text-3xl font-bold leading-tight tracking-tight text-balance sm:text-5xl lg:text-[3.25rem]">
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
                <div className="relative h-64 w-full overflow-hidden rounded-2xl bg-black/20 shadow-lg sm:h-80 lg:h-full lg:min-h-[340px]">
                  <Image
                    src={heroBowlImg}
                    alt="Fresh paneer and saffron basmati campus nourish bowl"
                    fill
                    priority
                    referrerPolicy="no-referrer"
                    className="object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                  <p className="absolute bottom-4 left-4 right-4 text-xs font-medium text-white sm:text-sm">
                    {tHero('bowlCaption')}
                  </p>
                </div>
              </motion.div>
            </div>
          </div>

          {/* 4-COLUMN ANIMATED COUNTERS STRIP */}
          <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Card>
              <CardContent className="p-5">
                <p className="font-heading text-2xl font-bold text-[#2F9E44] sm:text-3xl">
                  <AnimatedCounter target={12400} suffix="+" />
                </p>
                <p className="mt-1 text-xs font-medium text-[var(--mealo-muted)] sm:text-sm">
                  {tCounters('mealsServedLabel')}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <p className="font-heading text-2xl font-bold text-[#FF8A3D] sm:text-3xl">
                  <AnimatedCounter
                    target={4.2}
                    decimals={1}
                    unit={tCounters('avgPickupUnit')}
                  />
                </p>
                <p className="mt-1 text-xs font-medium text-[var(--mealo-muted)] sm:text-sm">
                  {tCounters('avgPickupLabel')}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <p className="font-heading text-2xl font-bold text-[#2F9E44] sm:text-3xl">
                  <AnimatedCounter
                    target={380}
                    unit={tCounters('wasteUnit')}
                  />
                </p>
                <p className="mt-1 text-xs font-medium text-[var(--mealo-muted)] sm:text-sm">
                  {tCounters('wasteCompostedLabel')}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <p className="font-heading text-2xl font-bold text-[#3B82F6] sm:text-3xl">
                  <AnimatedCounter
                    target={18500}
                    unit={tCounters('waterUnit')}
                  />
                </p>
                <p className="mt-1 text-xs font-medium text-[var(--mealo-muted)] sm:text-sm">
                  {tCounters('waterReusedLabel')}
                </p>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* POPULAR FOOD PHOTO CARDS WITH HOVER ZOOM */}
        <section
          id="menu"
          className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8"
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

          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURED_DISHES.map((dish) => (
              <Card
                key={dish.id}
                className="group overflow-hidden transition-shadow hover:shadow-lg"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#EADFD0]/40">
                  <Image
                    src={dish.image}
                    alt={locale === 'hi' ? dish.nameHi : dish.nameEn}
                    fill
                    referrerPolicy="no-referrer"
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </div>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-heading text-base font-semibold leading-snug">
                      {locale === 'hi' ? dish.nameHi : dish.nameEn}
                    </h3>
                    <span className="font-heading text-base font-bold text-[#2F9E44] tabular-nums shrink-0">
                      {formatINR(dish.price)}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-[var(--mealo-muted)]">
                    <span>{tPopular(dish.prepTypeKey)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {locale === 'hi' ? dish.etaLabelHi : dish.etaLabelEn}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{dish.calories} kcal</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* 01. SKIP THE QUEUE */}
        <section
          id="skip-queue"
          className="border-y border-[var(--mealo-border)] bg-[var(--mealo-surface)]/70 py-14"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-6">
              <p className="text-sm font-semibold text-[#2F9E44]">
                {tSkip('kicker')}
              </p>
              <h2 className="font-heading mt-2 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                {tSkip('title')}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[var(--mealo-muted)]">
                {tSkip('description')}
              </p>

              <div className="mt-6 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                <p className="text-xs font-semibold text-[var(--mealo-muted)]">
                  {tSkip('formulaTitle')}
                </p>
                <p className="mt-1 font-mono text-xs text-[var(--mealo-charcoal)] sm:text-sm">
                  {tSkip('formulaExpr')}
                </p>
              </div>
            </div>

            <div className="lg:col-span-6">
              <Card className="p-6 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--mealo-border)] pb-5">
                  <div>
                    <p className="text-xs font-medium text-[var(--mealo-muted)]">
                      {tSkip('sampleEtaLabel')}
                    </p>
                    <p className="font-heading mt-1 text-3xl font-bold text-[#FF8A3D] tabular-nums">
                      {liveEta.minMinutes}–{liveEta.maxMinutes}{' '}
                      <span className="text-base font-semibold text-[var(--mealo-charcoal)]">
                        {tCounters('avgPickupUnit')}
                      </span>
                    </p>
                  </div>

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
                </div>

                <div className="mt-5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2F9E44]/12 text-[#2F9E44]">
                      <QrCode className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="font-heading text-sm font-semibold">
                        {tSkip('qrTitle')} · #ML-1042
                      </p>
                      <p className="text-xs text-[var(--mealo-muted)]">
                        {tSkip('qrHint')}
                      </p>
                    </div>
                  </div>
                  <Badge variant="success">{tSkip('instantBadge')}</Badge>
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* 02. LIVE ORDER STATUS */}
        <section
          id="live-status"
          className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8"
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

        {/* 03. PRE-ORDER FOR INTERVAL (10-MIN SLOTS + 20% WALK-IN + 80%/100% ALERTS) */}
        <section
          id="pre-order"
          className="border-y border-[var(--mealo-border)] bg-[var(--mealo-surface)]/70 py-14"
        >
          <div className="mx-auto grid max-w-7xl grid-cols-1 items-start gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-5">
              <p className="text-sm font-semibold text-[#2F9E44]">
                {tPre('kicker')}
              </p>
              <h2 className="font-heading mt-2 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
                {tPre('title')}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[var(--mealo-muted)]">
                {tPre('description')}
              </p>

              <Card className="mt-6 p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Clock className="h-4 w-4 text-[#FF8A3D]" />
                    <span className="text-xs font-medium text-[var(--mealo-muted)]">
                      {tPre('kitchenStartLabel')}
                    </span>
                  </div>
                  <span className="font-heading text-sm font-bold text-[#2F9E44] tabular-nums">
                    {selectedSlot.kitchenStartLabel}
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[var(--mealo-border)] pt-3 text-xs text-[var(--mealo-muted)]">
                  <span>
                    {tPre('slotWord')} {selectedSlot.windowLabel} · {selectedSlot.bookedCount}/
                    {selectedAlloc.onlineCapacity} {tPre('onlineLabel')}
                  </span>
                  <span>
                    {selectedAlloc.walkInReserveCount} {tPre('walkInReservedSuffix')}
                  </span>
                </div>
              </Card>
            </div>

            <div className="lg:col-span-7">
              <Card className="p-6">
                <div className="flex flex-col justify-between gap-2 border-b border-[var(--mealo-border)] pb-4 sm:flex-row sm:items-center">
                  <h3 className="font-heading text-base font-semibold">
                    {tPre('slotHeader')}
                  </h3>
                  <span className="text-xs text-[var(--mealo-muted)]">
                    {tPre('walkInNote')}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {INTERVAL_SLOTS.map((slot) => {
                    const alloc = calculateSlotAllocation(slot.totalCapacity);
                    const alert = getCapacityAlertLevel(
                      slot.bookedCount,
                      alloc.onlineCapacity
                    );
                    const isSelected = slot.id === selectedSlotId;
                    const pct = Math.round(
                      (slot.bookedCount / alloc.onlineCapacity) * 100
                    );

                    return (
                      <button
                        key={slot.id}
                        type="button"
                        onClick={() => setSelectedSlotId(slot.id)}
                        className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition-all ${
                          isSelected
                            ? 'border-[#2F9E44] bg-[#2F9E44]/6 ring-2 ring-[#2F9E44]/20'
                            : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]/60 hover:bg-[var(--mealo-cream)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-heading text-base font-bold tabular-nums">
                            {slot.windowLabel}
                          </span>
                          {slot.manualStatus === 'CLOSED' ? (
                            <Badge variant="danger">{tPre('closed')}</Badge>
                          ) : alert === 'FULL_100' ? (
                            <Badge variant="danger">{tPre('full100')}</Badge>
                          ) : alert === 'WARNING_80' ? (
                            <Badge variant="warning">{tPre('alert80')}</Badge>
                          ) : (
                            <Badge variant="success">{tPre('open')}</Badge>
                          )}
                        </div>

                        <div className="mt-3">
                          <div className="flex items-center justify-between text-xs text-[var(--mealo-muted)] tabular-nums">
                            <span>
                              {slot.bookedCount}/{alloc.onlineCapacity} {tPre('onlineLabel')} (
                              {pct}%)
                            </span>
                            <span>
                              +{alloc.walkInReserveCount} {tPre('walkInLabel')}
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#EADFD0] dark:bg-[#26332C]">
                            <div
                              className={`h-full rounded-full ${
                                alert === 'FULL_100'
                                  ? 'bg-[#EF4444]'
                                  : alert === 'WARNING_80'
                                    ? 'bg-[#F59E0B]'
                                    : 'bg-[#2F9E44]'
                              }`}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {selectedAlert !== 'NORMAL' && (
                  <p className="mt-4 text-xs font-medium text-[var(--mealo-muted)]">
                    {tPre('capacityRuleNote')}
                  </p>
                )}
              </Card>
            </div>
          </div>
        </section>

        {/* 04. GREEN CAMPUS (COMPOST + WATER REUSE) */}
        <section
          id="green-campus"
          className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8"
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
                <span>{tGreen('compostMetric')}</span>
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
                <span>{tGreen('waterMetric')}</span>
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
                  {locale === 'hi' ? 'काउंटर डिस्प्ले बोर्ड (/display)' : 'Counter Display Board (/display)'}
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
