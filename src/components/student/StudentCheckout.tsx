'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Timer,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { toast } from 'sonner';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  calculateCartInstantEta,
  calculateOrderKitchenStartTimeMs,
  type OrderSchedulingItem,
} from '@/lib/domain/scheduling';
import {
  getLocalDateKey,
  mergeShiftSlots,
  parseSlotDateTimeMs,
  type CampusShiftNum,
  type MaterializedSlot,
} from '@/lib/domain/slots';
import { MENU_SEED_ITEMS } from '@/lib/domain/menuSeed';
import { subscribeMenuItems } from '@/lib/firebase/menuService';
import {
  confirmOrderWithHoldTransaction,
  createIdempotencyKey,
  createPaymentHoldTransaction,
  releasePaymentHoldTransaction,
  subscribeQueueState,
  subscribeStudentPaymentHolds,
} from '@/lib/firebase/orderService';
import {
  getEffectiveShiftWindows,
  subscribeCanteenSettings,
  subscribeDateSlots,
} from '@/lib/firebase/slotService';
import {
  rechargeWalletWithRazorpayTest,
  subscribeStudentWallet,
} from '@/lib/firebase/walletService';
import {
  RazorpayTestModal,
  type RazorpayVerifiedResult,
} from '@/components/student/RazorpayTestModal';
import { computeCartTotals, useCartStore } from '@/lib/store/cartStore';
import type {
  CanteenSettingsDoc,
  MenuItemDoc,
  OrderItemSnapshot,
  OrderMode,
  PaymentHoldDoc,
  PaymentMethod,
  QueueStateDoc,
  TimeSlotDoc,
  WalletDoc,
} from '@/types/firestore';

function formatClockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function StudentCheckout({
  firebaseUser,
  uid,
  studentName,
  shift,
}: {
  firebaseUser: FirebaseUser;
  uid: string;
  studentName: string;
  shift: CampusShiftNum;
}) {
  const router = useRouter();
  const { locale } = useAppPreferences();
  const dateKey = useMemo(() => getLocalDateKey(), []);

  const {
    items: cartItems,
    selectedSlotKey,
    checkoutIdempotencyKey,
    activeHoldId,
    setCheckoutIdempotencyKey,
    setActiveHoldId,
    incrementItem,
    decrementItem,
    removeItem,
    clearCart,
  } = useCartStore();

  const [menuItems, setMenuItems] = useState<MenuItemDoc[]>([]);
  const [settings, setSettings] = useState<CanteenSettingsDoc | null>(null);
  const [persistedSlots, setPersistedSlots] = useState<TimeSlotDoc[]>([]);
  const [queueState, setQueueState] = useState<QueueStateDoc | null>(null);
  const [holds, setHolds] = useState<PaymentHoldDoc[]>([]);
  const [wallet, setWallet] = useState<WalletDoc | null>(null);

  const [mode, setMode] = useState<OrderMode>('INSTANT');
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>('CAMPUS_WALLET');
  const [reservingHold, setReservingHold] = useState(false);
  const [releasingHold, setReleasingHold] = useState(false);
  const [confirmingOrder, setConfirmingOrder] = useState(false);
  const [rzpOpen, setRzpOpen] = useState(false);
  const [rzpPurpose, setRzpPurpose] = useState<
    'WALLET_RECHARGE' | 'ORDER_PAYMENT'
  >('ORDER_PAYMENT');
  const [rzpAmountInr, setRzpAmountInr] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const autoExpiredHoldRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!checkoutIdempotencyKey) {
      setCheckoutIdempotencyKey(createIdempotencyKey());
    }
  }, [checkoutIdempotencyKey, setCheckoutIdempotencyKey]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const unsubMenu = subscribeMenuItems(setMenuItems, () => {});
    const unsubSettings = subscribeCanteenSettings(setSettings, () => {});
    const unsubSlots = subscribeDateSlots(dateKey, setPersistedSlots, () => {});
    const unsubQueue = subscribeQueueState(setQueueState, () => {});
    const unsubHolds = subscribeStudentPaymentHolds(uid, setHolds, () => {});
    const unsubWallet = subscribeStudentWallet(uid, setWallet, () => {});

    return () => {
      unsubMenu();
      unsubSettings();
      unsubSlots();
      unsubQueue();
      unsubHolds();
      unsubWallet();
    };
  }, [dateKey, uid]);

  const menuLookup = useMemo(() => {
    const map = new Map<string, MenuItemDoc>();
    for (const seed of MENU_SEED_ITEMS) map.set(seed.id, { ...seed });
    for (const live of menuItems) map.set(live.id, live);
    return map;
  }, [menuItems]);

  const cartTotals = useMemo(() => computeCartTotals(cartItems), [cartItems]);

  useEffect(() => {
    if (cartTotals.requiresPreBook) {
      setMode('PRE_ORDER');
    } else if (selectedSlotKey) {
      setMode('PRE_ORDER');
    }
  }, [cartTotals.requiresPreBook, selectedSlotKey]);

  const shiftSlots: MaterializedSlot[] = useMemo(() => {
    const windows = getEffectiveShiftWindows(settings);
    const activeWindows = shift === 1 ? windows.shift1 : windows.shift2;
    return mergeShiftSlots({
      dateKey,
      shift,
      windows: activeWindows,
      persistedSlots,
    });
  }, [dateKey, shift, settings, persistedSlots]);

  useEffect(() => {
    if (shiftSlots.length === 0) return;
    if (selectedSlotId && shiftSlots.some((s) => s.id === selectedSlotId)) {
      return;
    }
    if (selectedSlotKey) {
      const matched = shiftSlots.find(
        (s) => `${s.startTime}-${s.endTime}` === selectedSlotKey
      );
      if (matched && matched.status === 'OPEN') {
        setSelectedSlotId(matched.id);
        return;
      }
    }
    const firstOpen = shiftSlots.find((s) => s.status === 'OPEN');
    if (firstOpen) {
      setSelectedSlotId(firstOpen.id);
    }
  }, [shiftSlots, selectedSlotId, selectedSlotKey]);

  const selectedSlot = useMemo(
    () => shiftSlots.find((s) => s.id === selectedSlotId) ?? null,
    [shiftSlots, selectedSlotId]
  );

  const activeHold = useMemo(() => {
    return (
      holds.find(
        (h) =>
          h.status === 'HELD' &&
          (h.id === activeHoldId ||
            (checkoutIdempotencyKey &&
              h.idempotencyKey === checkoutIdempotencyKey))
      ) ?? null
    );
  }, [holds, activeHoldId, checkoutIdempotencyKey]);

  const holdRemainingMs = activeHold
    ? Math.max(0, activeHold.holdExpiresAt.toMillis() - nowMs)
    : 0;

  useEffect(() => {
    if (
      activeHold &&
      activeHold.status === 'HELD' &&
      holdRemainingMs <= 0 &&
      !autoExpiredHoldRef.current.has(activeHold.id)
    ) {
      autoExpiredHoldRef.current.add(activeHold.id);
      releasePaymentHoldTransaction({
        uid,
        holdId: activeHold.id,
        reasonStatus: 'EXPIRED',
      })
        .then(() => {
          setActiveHoldId(null);
          setCheckoutIdempotencyKey(createIdempotencyKey());
          toast.warning('Your 15-minute payment hold expired and slot was released.');
        })
        .catch(() => {});
    }
  }, [
    activeHold,
    holdRemainingMs,
    uid,
    setActiveHoldId,
    setCheckoutIdempotencyKey,
  ]);

  const orderItemsSnapshot: OrderItemSnapshot[] = useMemo(() => {
    return cartItems.map((entry) => {
      const live = menuLookup.get(entry.itemId);
      return {
        itemId: entry.itemId,
        name: (live?.name ?? entry.name).slice(0, 120),
        qty: entry.qty,
        unitPrice: live?.price ?? entry.price,
        prepType: live?.prepType ?? entry.prepType,
        batchSize: Math.max(1, live?.batchSize ?? entry.batchSize ?? 1),
        batchTimeMinutes: Math.max(
          0,
          live?.batchTimeMinutes ?? entry.batchTimeMinutes ?? 5
        ),
        bufferMinutes: Math.max(
          0,
          live?.bufferMinutes ?? entry.bufferMinutes ?? 2
        ),
        cancelCutoffMinutes:
          live?.cancelCutoffMinutes ?? entry.cancelCutoffMinutes ?? 30,
        cancelCutoffMode:
          live?.cancelCutoffMode ?? entry.cancelCutoffMode ?? 'minutes',
      };
    });
  }, [cartItems, menuLookup]);

  const liveSubtotal = useMemo(
    () =>
      orderItemsSnapshot.reduce(
        (sum, item) => sum + item.unitPrice * item.qty,
        0
      ),
    [orderItemsSnapshot]
  );

  const schedulingItems: OrderSchedulingItem[] = useMemo(
    () =>
      orderItemsSnapshot.map((i) => ({
        qty: i.qty,
        batchSize: i.batchSize,
        batchTimeMinutes: i.batchTimeMinutes,
        bufferMinutes: i.bufferMinutes,
      })),
    [orderItemsSnapshot]
  );

  const queueWaitMinutes = useMemo(() => {
    const activeCount = queueState?.activeOrderCount ?? 0;
    return Math.min(60, Math.round(activeCount * 3));
  }, [queueState]);

  const instantEta = useMemo(
    () => calculateCartInstantEta(queueWaitMinutes, schedulingItems),
    [queueWaitMinutes, schedulingItems]
  );

  const previewKitchenStartMs = useMemo(() => {
    if (!selectedSlot) return null;
    const slotStartMs = parseSlotDateTimeMs(
      selectedSlot.date,
      selectedSlot.startTime
    );
    return calculateOrderKitchenStartTimeMs(slotStartMs, schedulingItems);
  }, [selectedSlot, schedulingItems]);

  const unavailableInCart = useMemo(() => {
    return cartItems.filter((c) => {
      const live = menuLookup.get(c.itemId);
      return live?.availabilityStatus === 'UNAVAILABLE';
    });
  }, [cartItems, menuLookup]);

  const effectiveMode: OrderMode = activeHold ? activeHold.mode : mode;
  const activeHoldSlot = useMemo(() => {
    if (!activeHold?.slotId) return selectedSlot;
    return (
      shiftSlots.find((s) => s.id === activeHold.slotId) ?? selectedSlot
    );
  }, [activeHold, shiftSlots, selectedSlot]);

  const handleReserveHold = async () => {
    if (cartItems.length === 0) {
      toast.error('Your cart is empty.');
      return;
    }
    if (unavailableInCart.length > 0) {
      toast.error('Remove unavailable dishes from your cart before reserving.');
      return;
    }
    if (mode === 'PRE_ORDER') {
      if (!selectedSlot) {
        toast.error('Select a 10-minute pickup slot for your shift.');
        return;
      }
      if (selectedSlot.status === 'CLOSED') {
        toast.error('This slot was closed manually by Kitchen Staff.');
        return;
      }
    }

    const idemKey = checkoutIdempotencyKey || createIdempotencyKey();
    if (!checkoutIdempotencyKey) {
      setCheckoutIdempotencyKey(idemKey);
    }

    setReservingHold(true);
    try {
      const res = await createPaymentHoldTransaction({
        uid,
        shift,
        mode,
        slot: mode === 'PRE_ORDER' ? selectedSlot : null,
        items: orderItemsSnapshot,
        totalAmount: liveSubtotal,
        idempotencyKey: idemKey,
      });

      if (res.alreadyCompletedOrderId) {
        clearCart();
        toast.info('Order already placed for this checkout key.');
        router.replace(`/student/orders?orderId=${res.alreadyCompletedOrderId}`);
        return;
      }

      if (res.holdId) {
        setActiveHoldId(res.holdId);
        toast.success('15-minute payment hold locked.', {
          description:
            mode === 'PRE_ORDER' && selectedSlot
              ? `Reserved counter spot in ${selectedSlot.startTime}–${selectedSlot.endTime}.`
              : 'Ready for instant counter confirmation.',
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to lock payment hold.';
      toast.error('Hold failed', { description: msg });
    } finally {
      setReservingHold(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!activeHold) return;
    setReleasingHold(true);
    try {
      await releasePaymentHoldTransaction({
        uid,
        holdId: activeHold.id,
        reasonStatus: 'RELEASED',
      });
      setActiveHoldId(null);
      setCheckoutIdempotencyKey(createIdempotencyKey());
      toast.info('Payment hold released.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not release hold.';
      toast.error('Release failed', { description: msg });
    } finally {
      setReleasingHold(false);
    }
  };

  const walletBalance = wallet?.balance ?? 0;
  const walletInsufficient =
    Boolean(activeHold) &&
    paymentMethod === 'CAMPUS_WALLET' &&
    activeHold!.totalAmount > walletBalance;
  const walletShortfall = activeHold
    ? Math.max(0, activeHold.totalAmount - walletBalance)
    : 0;

  const finalizeOrderPlacement = async (
    method: PaymentMethod,
    gatewayOrderId?: string,
    gatewayPaymentId?: string
  ) => {
    if (!activeHold) return;
    setConfirmingOrder(true);
    try {
      const res = await confirmOrderWithHoldTransaction({
        firebaseUser,
        studentName,
        shift,
        holdId: activeHold.id,
        idempotencyKey: activeHold.idempotencyKey,
        mode: activeHold.mode,
        slotId: activeHold.slotId,
        paymentMethod: method,
        gatewayOrderId,
        gatewayPaymentId,
      });
      clearCart();
      toast.success(
        res.deduplicated
          ? 'Order already confirmed (idempotent protection).'
          : 'Order placed! Your QR pickup token is ready.'
      );
      router.replace(`/student/orders?orderId=${res.orderId}`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to place order.';
      toast.error('Order confirmation failed', { description: msg });
    } finally {
      setConfirmingOrder(false);
    }
  };

  const handleConfirmOrder = async () => {
    if (!activeHold) {
      toast.error('Reserve your 15-minute hold first.');
      return;
    }

    if (paymentMethod === 'RAZORPAY_TEST') {
      if (activeHold.totalAmount <= 0) {
        await finalizeOrderPlacement('RAZORPAY_TEST');
        return;
      }
      setRzpPurpose('ORDER_PAYMENT');
      setRzpAmountInr(activeHold.totalAmount);
      setRzpOpen(true);
      return;
    }

    if (walletInsufficient) {
      toast.error('Insufficient Campus Wallet balance', {
        description: `Add ₹${walletShortfall} or switch to Razorpay Test / Pay at Counter.`,
      });
      return;
    }

    await finalizeOrderPlacement(paymentMethod);
  };

  const handleQuickWalletRechargeOpen = () => {
    const suggested = Math.max(100, Math.ceil(walletShortfall / 50) * 50);
    setRzpPurpose('WALLET_RECHARGE');
    setRzpAmountInr(suggested);
    setRzpOpen(true);
  };

  const handleRazorpayVerified = async (result: RazorpayVerifiedResult) => {
    if (result.purpose === 'WALLET_RECHARGE') {
      const res = await rechargeWalletWithRazorpayTest({
        uid,
        studentName,
        amountInr: result.amountInr,
        gatewayOrderId: result.gatewayOrderId,
        gatewayPaymentId: result.gatewayPaymentId,
      });
      toast.success(`Campus Wallet recharged by ₹${result.amountInr}`, {
        description: `New balance: ₹${res.newBalance}`,
      });
      return;
    }

    await finalizeOrderPlacement(
      'RAZORPAY_TEST',
      result.gatewayOrderId,
      result.gatewayPaymentId
    );
  };

  if (cartItems.length === 0 && !activeHold) {
    return (
      <Card className="p-8 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#2F9E44]/10 text-[#2F9E44]">
          <ShoppingBag className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-heading text-2xl font-bold">
          {locale === 'hi' ? 'आपका कार्ट खाली है' : 'Your cart is empty'}
        </h1>
        <p className="mt-2 text-sm text-[var(--mealo-muted)]">
          Add freshly prepared vegetarian dishes from today&apos;s campus menu to book an instant counter token or 10-minute pre-order slot.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link href="/student/menu">Browse Campus Menu</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/student/orders">View Active Orders</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/student/wallet">
              <Wallet className="h-4 w-4 text-[#2F9E44]" />
              <span>Campus Wallet (₹{walletBalance})</span>
            </Link>
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/student/menu"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2F9E44] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Menu</span>
          </Link>
          <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
            Cart &amp; Checkout
          </h1>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Shift {shift} Dining · Atomic 15-minute hold · Signed QR pickup token
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/student/wallet">
            <Badge variant="success" className="cursor-pointer py-1.5 px-3">
              <Wallet className="h-3.5 w-3.5" />
              <span>Wallet: ₹{walletBalance}</span>
            </Badge>
          </Link>
          <Badge variant="info">Shift {shift} Slots Only</Badge>
          {checkoutIdempotencyKey && (
            <Badge variant="neutral" className="font-mono text-[11px]">
              <KeyRound className="h-3 w-3" />
              <span>{checkoutIdempotencyKey.slice(0, 16)}</span>
            </Badge>
          )}
        </div>
      </div>

      {/* Active 15-Minute Hold Banner */}
      {activeHold && (
        <Card className="border-[#2F9E44] bg-[#2F9E44]/5 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2F9E44] text-white">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-heading text-base font-bold text-[var(--mealo-charcoal)]">
                    15-Minute Payment Hold Active
                  </p>
                  <Badge variant="success" className="font-mono tabular-nums">
                    <Timer className="h-3.5 w-3.5" />
                    <span>{formatCountdown(holdRemainingMs)} remaining</span>
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-[var(--mealo-muted)]">
                  {activeHold.mode === 'PRE_ORDER' && activeHoldSlot
                    ? `Your slot ${activeHoldSlot.startTime}–${activeHoldSlot.endTime} spot is reserved while you complete payment.`
                    : 'Your instant queue order hold is locked for 15 minutes.'}
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={releasingHold || confirmingOrder}
              onClick={handleReleaseHold}
            >
              {releasingHold ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <span>Release Hold</span>
              )}
            </Button>
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Mode + Instant ETA / Pre-order Slots */}
        <div className="space-y-6 lg:col-span-7">
          {/* Mode Selector */}
          <Card className="p-5">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-lg">1. Choose Order Timing</CardTitle>
            </CardHeader>
            <CardContent className="p-0 space-y-4">
              {cartTotals.requiresPreBook && (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Your cart includes an Advance Pre-Book dish (Type D). Instant ordering is disabled for this order — choose a 10-minute slot below.
                  </span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={cartTotals.requiresPreBook || Boolean(activeHold)}
                  onClick={() => setMode('INSTANT')}
                  className={`flex flex-col items-start gap-1.5 rounded-2xl border p-4 text-left transition-all ${
                    effectiveMode === 'INSTANT'
                      ? 'border-[#2F9E44] bg-[#2F9E44]/10 ring-1 ring-[#2F9E44]'
                      : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] hover:bg-[#2F9E44]/5'
                  } disabled:cursor-not-allowed disabled:opacity-55`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-heading text-base font-bold">
                      <Flame className="h-4 w-4 text-[#FF8A3D]" />
                      <span>Instant Counter Order</span>
                    </span>
                    {effectiveMode === 'INSTANT' && (
                      <CheckCircle2 className="h-4 w-4 text-[#2F9E44]" />
                    )}
                  </div>
                  <p className="text-xs text-[var(--mealo-muted)]">
                    Prepare right now based on live kitchen queue wait + batch prep time.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={Boolean(activeHold)}
                  onClick={() => setMode('PRE_ORDER')}
                  className={`flex flex-col items-start gap-1.5 rounded-2xl border p-4 text-left transition-all ${
                    effectiveMode === 'PRE_ORDER'
                      ? 'border-[#2F9E44] bg-[#2F9E44]/10 ring-1 ring-[#2F9E44]'
                      : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] hover:bg-[#2F9E44]/5'
                  } disabled:cursor-not-allowed disabled:opacity-55`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-heading text-base font-bold">
                      <Clock className="h-4 w-4 text-[#2F9E44]" />
                      <span>10-Min Slot Pre-Order</span>
                    </span>
                    {effectiveMode === 'PRE_ORDER' && (
                      <CheckCircle2 className="h-4 w-4 text-[#2F9E44]" />
                    )}
                  </div>
                  <p className="text-xs text-[var(--mealo-muted)]">
                    Pick a Shift {shift} 10-minute window. Kitchen auto-schedules your batch start.
                  </p>
                </button>
              </div>
            </CardContent>
          </Card>

          {/* Instant ETA OR Pre-order Slot Grid */}
          {effectiveMode === 'INSTANT' ? (
            <Card className="p-5">
              <CardHeader className="p-0 pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-lg">
                    2. Live Instant Pickup ETA
                  </CardTitle>
                  <Badge variant="success">Live Queue Synced</Badge>
                </div>
              </CardHeader>
              <CardContent className="p-0 space-y-4">
                <div className="rounded-2xl border border-[#2F9E44]/30 bg-[#2F9E44]/8 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
                    Estimated Ready Range (Now + Queue Wait + Own Prep)
                  </p>
                  <div className="mt-1 flex flex-wrap items-baseline gap-3">
                    <span className="font-heading text-3xl font-bold text-[var(--mealo-charcoal)] tabular-nums">
                      {instantEta.minMinutes}–{instantEta.maxMinutes} mins
                    </span>
                    <span className="text-sm font-medium text-[var(--mealo-muted)] tabular-nums">
                      ({formatClockTime(nowMs + instantEta.minMinutes * 60_000)}{' '}
                      –{' '}
                      {formatClockTime(nowMs + instantEta.maxMinutes * 60_000)})
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2 text-xs text-[var(--mealo-muted)] sm:grid-cols-3">
                    <div className="rounded-xl bg-[var(--mealo-surface)] p-2.5">
                      <span className="block text-[11px] uppercase">Queue Wait</span>
                      <strong className="text-sm text-[var(--mealo-charcoal)] tabular-nums">
                        +{instantEta.queueWaitMinutes} min
                      </strong>
                    </div>
                    <div className="rounded-xl bg-[var(--mealo-surface)] p-2.5">
                      <span className="block text-[11px] uppercase">Batch Prep</span>
                      <strong className="text-sm text-[var(--mealo-charcoal)] tabular-nums">
                        +{instantEta.ownPrepMinutes} min
                      </strong>
                    </div>
                    <div className="rounded-xl bg-[var(--mealo-surface)] p-2.5">
                      <span className="block text-[11px] uppercase">Active Queue</span>
                      <strong className="text-sm text-[var(--mealo-charcoal)] tabular-nums">
                        {queueState?.activeOrderCount ?? 0} orders
                      </strong>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="p-5">
              <CardHeader className="p-0 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-lg">
                      2. Select Shift {shift} 10-Minute Slot
                    </CardTitle>
                    <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                      Only intervals assigned to your dining shift (Shift {shift}) are shown for {dateKey}.
                    </p>
                  </div>
                  <Badge variant="info">
                    <Users className="h-3.5 w-3.5" />
                    <span>Reserved for walk-in 20%</span>
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="p-0 space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-[#2F9E44]/30 bg-[#2F9E44]/8 p-3 text-xs text-[var(--mealo-charcoal)]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2F9E44]" />
                  <span>
                    <strong>Walk-in Policy:</strong> 20% of every slot is reserved for walk-in students. Booked counters &amp; 80%/100% alerts are live reference indicators only — slots remain open unless manually closed by Kitchen Staff.
                  </span>
                </div>

                {shiftSlots.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--mealo-border)] p-6 text-center text-sm text-[var(--mealo-muted)]">
                    No Shift {shift} 10-minute interval windows are configured today.
                  </div>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                    {shiftSlots.map((slot) => {
                      const isClosed = slot.status === 'CLOSED';
                      const isSelected =
                        (activeHoldSlot?.id ?? selectedSlot?.id) === slot.id;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          disabled={isClosed || Boolean(activeHold)}
                          onClick={() => setSelectedSlotId(slot.id)}
                          className={`flex flex-col justify-between gap-2 rounded-2xl border p-3.5 text-left transition-all ${
                            isClosed
                              ? 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]/60 opacity-55 cursor-not-allowed'
                              : isSelected
                                ? 'border-[#2F9E44] bg-[#2F9E44]/10 ring-2 ring-[#2F9E44]/40'
                                : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] hover:border-[#2F9E44]/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-heading text-sm font-bold tabular-nums">
                              {slot.startTime} – {slot.endTime}
                            </span>
                            {isClosed ? (
                              <Badge variant="danger">Closed</Badge>
                            ) : slot.alertLevel === 'FULL_100' ? (
                              <Badge variant="warning">100%+ Open</Badge>
                            ) : slot.alertLevel === 'WARNING_80' ? (
                              <Badge variant="warning">80%+ Busy</Badge>
                            ) : (
                              <Badge variant="success">Open</Badge>
                            )}
                          </div>

                          <div className="space-y-0.5 text-[11px] text-[var(--mealo-muted)] tabular-nums">
                            <div className="flex items-center justify-between">
                              <span>Online booked</span>
                              <strong className="text-[var(--mealo-charcoal)]">
                                {slot.bookedCount} / {slot.onlineCapacity}
                              </strong>
                            </div>
                            <div className="flex items-center justify-between">
                              <span>Reserved walk-in (20%)</span>
                              <span>{slot.walkInReserveCount}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedSlot && previewKitchenStartMs !== null && (
                  <div className="rounded-2xl border border-[#FF8A3D]/35 bg-[#FF8A3D]/10 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--mealo-charcoal)]">
                        <Sparkles className="h-4 w-4 text-[#FF8A3D]" />
                        <span>Computed Kitchen Batch Start</span>
                      </span>
                      <strong className="font-heading text-sm text-[var(--mealo-charcoal)] tabular-nums">
                        {formatClockTime(previewKitchenStartMs)}
                      </strong>
                    </div>
                    <p className="mt-1 text-[var(--mealo-muted)]">
                      Scheduled via{' '}
                      <code className="font-mono">
                        slotStart − ceil(qty/batchSize) × batchTime − buffer
                      </code>{' '}
                      for pickup at {selectedSlot.startTime}.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right column: Cart Items + Hold/Confirm */}
        <div className="space-y-6 lg:col-span-5">
          <Card className="p-5">
            <CardHeader className="p-0 pb-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-lg">
                  Order Summary ({cartTotals.totalQty})
                </CardTitle>
                <Link
                  href="/student/menu"
                  className="text-xs font-semibold text-[#2F9E44] hover:underline"
                >
                  + Add more
                </Link>
              </div>
            </CardHeader>

            <CardContent className="p-0 space-y-4">
              {unavailableInCart.length > 0 && (
                <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
                  Some items in your cart were marked unavailable by Kitchen Staff. Remove them to proceed.
                </div>
              )}

              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {cartItems.map((entry) => {
                  const live = menuLookup.get(entry.itemId);
                  const unitPrice = live?.price ?? entry.price;
                  const unavailable = live?.availabilityStatus === 'UNAVAILABLE';
                  return (
                    <div
                      key={entry.itemId}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        unavailable
                          ? 'border-[#EF4444]/40 bg-[#EF4444]/5'
                          : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {locale === 'hi' ? entry.nameHi : entry.name}
                        </p>
                        <p className="text-xs text-[var(--mealo-muted)] tabular-nums">
                          ₹{unitPrice} × {entry.qty} ={' '}
                          <strong className="text-[#FF8A3D]">
                            ₹{unitPrice * entry.qty}
                          </strong>
                        </p>
                      </div>

                      {!activeHold ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label={`Decrease ${entry.name}`}
                            onClick={() => decrementItem(entry.itemId)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--mealo-border)] bg-[var(--mealo-surface)]"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-6 text-center text-xs font-bold tabular-nums">
                            {entry.qty}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${entry.name}`}
                            onClick={() => {
                              const res = incrementItem(entry.itemId);
                              if (!res.ok && res.reason) toast.warning(res.reason);
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--mealo-border)] bg-[var(--mealo-surface)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${entry.name}`}
                            onClick={() => removeItem(entry.itemId)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#EF4444] hover:bg-[#EF4444]/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <Badge variant="neutral">Qty {entry.qty}</Badge>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 border-t border-[var(--mealo-border)] pt-3 text-sm">
                <div className="flex items-center justify-between text-[var(--mealo-muted)]">
                  <span>Order Mode</span>
                  <strong className="text-[var(--mealo-charcoal)]">
                    {effectiveMode === 'PRE_ORDER'
                      ? activeHoldSlot
                        ? `Pre-Order (${activeHoldSlot.startTime}–${activeHoldSlot.endTime})`
                        : 'Pre-Order'
                      : `Instant (${instantEta.minMinutes}–${instantEta.maxMinutes} min)`}
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--mealo-muted)]">
                    Total Payable
                  </span>
                  <span className="font-heading text-2xl font-bold text-[#FF8A3D] tabular-nums">
                    ₹{activeHold ? activeHold.totalAmount : liveSubtotal}
                  </span>
                </div>
              </div>

              {!activeHold ? (
                <div className="space-y-3 pt-1">
                  <Button
                    type="button"
                    size="lg"
                    className="w-full"
                    disabled={
                      reservingHold ||
                      unavailableInCart.length > 0 ||
                      (mode === 'PRE_ORDER' &&
                        (!selectedSlot || selectedSlot.status === 'CLOSED'))
                    }
                    onClick={handleReserveHold}
                  >
                    {reservingHold ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Lock className="h-4 w-4" />
                    )}
                    <span>
                      {reservingHold
                        ? 'Locking 15-Min Hold...'
                        : `Reserve & Hold for 15 Min · ₹${liveSubtotal}`}
                    </span>
                  </Button>
                  <p className="flex items-center justify-center gap-1.5 text-[11px] text-[var(--mealo-muted)]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#2F9E44]" />
                    <span>
                      Atomic Firestore transaction with duplicate-order idempotency guard.
                    </span>
                  </p>
                </div>
              ) : (
                <div className="space-y-4 border-t border-[var(--mealo-border)] pt-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
                      Select Payment Method
                    </p>
                    <button
                      type="button"
                      onClick={handleQuickWalletRechargeOpen}
                      className="text-xs font-semibold text-[#2F9E44] hover:underline"
                    >
                      + Top Up Wallet
                    </button>
                  </div>

                  <div className="grid gap-2">
                    {[
                      {
                        id: 'CAMPUS_WALLET' as PaymentMethod,
                        label: `Campus Wallet (₹${walletBalance})`,
                        sub: 'Instant verified debit & instant cancellation refund',
                        icon: Wallet,
                      },
                      {
                        id: 'RAZORPAY_TEST' as PaymentMethod,
                        label: 'Razorpay Test Mode (UPI / Card)',
                        sub: 'Server-verified test payment with instant wallet refund',
                        icon: CreditCard,
                      },
                      {
                        id: 'COUNTER_HOLD' as PaymentMethod,
                        label: 'Pay at Counter (Hold Confirmed)',
                        sub: 'Reserve slot & pay cash/UPI at pickup desk',
                        icon: Clock,
                      },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const selected = paymentMethod === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPaymentMethod(opt.id)}
                          className={`flex items-center justify-between rounded-xl border p-3 text-left transition-colors ${
                            selected
                              ? 'border-[#2F9E44] bg-[#2F9E44]/10'
                              : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] hover:bg-[#2F9E44]/5'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <Icon className="h-4 w-4 text-[#2F9E44]" />
                            <div>
                              <p className="text-sm font-semibold">{opt.label}</p>
                              <p className="text-[11px] text-[var(--mealo-muted)]">
                                {opt.sub}
                              </p>
                            </div>
                          </div>
                          {selected && (
                            <CheckCircle2 className="h-4 w-4 text-[#2F9E44]" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {walletInsufficient && (
                    <div className="flex flex-col gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#B45309] dark:text-[#FBBF24]">
                      <span>
                        Wallet balance ₹{walletBalance} is short by ₹{walletShortfall} for this order.
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={handleQuickWalletRechargeOpen}
                        >
                          Recharge via Razorpay Test
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setPaymentMethod('RAZORPAY_TEST')}
                        >
                          Pay via Razorpay Directly
                        </Button>
                      </div>
                    </div>
                  )}

                  <Button
                    type="button"
                    size="lg"
                    variant="accent"
                    className="w-full"
                    disabled={
                      confirmingOrder ||
                      holdRemainingMs <= 0 ||
                      walletInsufficient
                    }
                    onClick={handleConfirmOrder}
                  >
                    {confirmingOrder ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    <span>
                      {confirmingOrder
                        ? 'Signing QR & Placing Order...'
                        : paymentMethod === 'RAZORPAY_TEST'
                          ? `Pay ₹${activeHold.totalAmount} via Razorpay Test`
                          : `Confirm & Place Order · ₹${activeHold.totalAmount}`}
                    </span>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <RazorpayTestModal
        open={rzpOpen}
        onOpenChange={setRzpOpen}
        firebaseUser={firebaseUser}
        studentName={studentName}
        amountInr={rzpAmountInr}
        purpose={rzpPurpose}
        description={
          rzpPurpose === 'WALLET_RECHARGE'
            ? `Add ₹${rzpAmountInr} to Mealo Campus Wallet`
            : `Order Payment · ${activeHold?.mode ?? mode}`
        }
        onVerified={handleRazorpayVerified}
      />
    </div>
  );
}
