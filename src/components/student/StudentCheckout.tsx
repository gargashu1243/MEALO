'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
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
  Timer,
  Trash2,
  Wallet,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { toast } from 'sonner';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LiveEtaBadge } from '@/components/student/LiveEtaBadge';
import {
  calculateCartQueueEta,
  calculateItemPreviewEta,
  formatExpectedClockTime,
  type OrderSchedulingItem,
} from '@/lib/domain/scheduling';
import type { CampusShiftNum } from '@/lib/domain/slots';
import { FALLBACK_MENU_ITEMS, subscribeMenuItems } from '@/lib/firebase/menuService';
import {
  confirmOrderWithHoldTransaction,
  createIdempotencyKey,
  createPaymentHoldTransaction,
  releasePaymentHoldTransaction,
  subscribeQueueState,
  subscribeStudentPaymentHolds,
} from '@/lib/firebase/orderService';
import {
  DEFAULT_MANUAL_ACTIVE_LIMIT,
  resolveEffectiveQueueState,
} from '@/lib/firebase/queueHelpers';
import { subscribeCanteenSettings } from '@/lib/firebase/slotService';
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
  PaymentHoldDoc,
  PaymentMethod,
  QueueStateDoc,
  WalletDoc,
} from '@/types/firestore';

function formatClockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateTimeShort(ms: number): string {
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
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

function toLocalDateTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

  const {
    items: cartItems,
    neededByIso,
    checkoutIdempotencyKey,
    activeHoldId,
    setNeededByIso,
    setCheckoutIdempotencyKey,
    setActiveHoldId,
    incrementItem,
    decrementItem,
    removeItem,
    clearCart,
  } = useCartStore();

  const [menuItems, setMenuItems] = useState<MenuItemDoc[]>(FALLBACK_MENU_ITEMS);
  const [settings, setSettings] = useState<CanteenSettingsDoc | null>(null);
  const [queueState, setQueueState] = useState<QueueStateDoc | null>(null);
  const [holds, setHolds] = useState<PaymentHoldDoc[]>([]);
  const [wallet, setWallet] = useState<WalletDoc | null>(null);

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
    const unsubMenu = subscribeMenuItems(
      (docs) => setMenuItems(docs.length > 0 ? docs : FALLBACK_MENU_ITEMS),
      () => setMenuItems(FALLBACK_MENU_ITEMS)
    );
    const unsubSettings = subscribeCanteenSettings(setSettings, () => {});
    const unsubQueue = subscribeQueueState(setQueueState, () => {});
    const unsubHolds = subscribeStudentPaymentHolds(uid, setHolds, () => {});
    const unsubWallet = subscribeStudentWallet(uid, setWallet, () => {});

    return () => {
      unsubMenu();
      unsubSettings();
      unsubQueue();
      unsubHolds();
      unsubWallet();
    };
  }, [uid]);

  const menuLookup = useMemo(() => {
    const map = new Map<string, MenuItemDoc>();
    for (const live of menuItems) map.set(live.id, live);
    return map;
  }, [menuItems]);

  const cartTotals = useMemo(() => computeCartTotals(cartItems), [cartItems]);
  const requiresAdvance = cartTotals.requiresAdvanceApproval;

  // Prefill a sensible default "Needed by" (+2 hours) whenever cart requires advance approval
  useEffect(() => {
    if (requiresAdvance && !neededByIso) {
      const twoHoursAhead = Date.now() + 2 * 60 * 60_000;
      const rounded = Math.ceil(twoHoursAhead / (5 * 60_000)) * 5 * 60_000;
      setNeededByIso(toLocalDateTimeInputValue(rounded));
    }
  }, [requiresAdvance, neededByIso, setNeededByIso]);

  const ordersPaused = Boolean(settings?.emergencyOrdersPaused);
  const resolvedQueue = useMemo(
    () =>
      resolveEffectiveQueueState(
        queueState,
        settings?.manualActiveLimit ?? DEFAULT_MANUAL_ACTIVE_LIMIT
      ),
    [queueState, settings?.manualActiveLimit]
  );
  const isQueueBusy = resolvedQueue.queueStatus === 'BUSY';
  const isAtOrOverLimit =
    resolvedQueue.activeOrderCount >= resolvedQueue.manualActiveLimit;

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
        holdId: activeHold.id,
        reasonStatus: 'EXPIRED',
      })
        .then(() => {
          setActiveHoldId(null);
          setCheckoutIdempotencyKey(createIdempotencyKey());
          toast.warning('Your 15-minute payment hold expired.');
        })
        .catch(() => {});
    }
  }, [
    activeHold,
    holdRemainingMs,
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
        itemId: i.itemId,
        name: i.name,
        prepType: i.prepType,
        qty: i.qty,
        batchSize: i.batchSize,
        batchTimeMinutes: i.batchTimeMinutes,
        bufferMinutes: i.bufferMinutes,
      })),
    [orderItemsSnapshot]
  );

  const etaContext = useMemo(
    () => ({
      kitchenDelayMinutes: resolvedQueue.kitchenDelayMinutes,
      queueStatus: resolvedQueue.queueStatus,
      busyReason: resolvedQueue.busyReason,
      delayNote: resolvedQueue.delayNote,
      nowMs,
    }),
    [
      resolvedQueue.kitchenDelayMinutes,
      resolvedQueue.queueStatus,
      resolvedQueue.busyReason,
      resolvedQueue.delayNote,
      nowMs,
    ]
  );

  const queueEta = useMemo(
    () =>
      calculateCartQueueEta(
        resolvedQueue.pendingQtyByItem,
        schedulingItems,
        etaContext
      ),
    [resolvedQueue.pendingQtyByItem, schedulingItems, etaContext]
  );

  const neededByMs = useMemo(() => {
    if (!neededByIso) return null;
    const parsed = new Date(neededByIso).getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }, [neededByIso]);

  const neededByValid =
    !requiresAdvance ||
    (neededByMs !== null &&
      neededByMs >= nowMs + 5 * 60_000 &&
      neededByMs <= nowMs + 7 * 86_400_000);

  const unavailableInCart = useMemo(() => {
    return cartItems.filter((c) => {
      const live = menuLookup.get(c.itemId);
      return live?.availabilityStatus === 'UNAVAILABLE';
    });
  }, [cartItems, menuLookup]);

  const effectiveMode: 'INSTANT' | 'ADVANCE' = activeHold
    ? activeHold.mode === 'ADVANCE'
      ? 'ADVANCE'
      : 'INSTANT'
    : requiresAdvance
      ? 'ADVANCE'
      : 'INSTANT';

  const effectiveNeededByMs =
    activeHold?.neededByTime?.toMillis?.() ?? neededByMs;

  const handleReserveHold = async () => {
    if (ordersPaused) {
      toast.error('Canteen ordering is temporarily paused by Admin.');
      return;
    }
    if (isQueueBusy) {
      toast.error('Kitchen is currently marked Busy by Staff.', {
        description:
          resolvedQueue.busyReason ||
          'Please wait until Staff switches back to Accepting Orders.',
      });
      return;
    }
    if (cartItems.length === 0) {
      toast.error('Your cart is empty.');
      return;
    }
    if (unavailableInCart.length > 0) {
      toast.error('Remove unavailable dishes from your cart before reserving.');
      return;
    }
    if (requiresAdvance && !neededByValid) {
      toast.error('Choose a valid "Needed by" date & time (at least 5 min ahead).');
      return;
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
        mode: requiresAdvance ? 'ADVANCE' : 'INSTANT',
        neededByMs: requiresAdvance ? neededByMs : null,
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
          description: requiresAdvance
            ? 'Advance request ready — Staff or Admin approval will start prep.'
            : `Live ETA: ${queueEta.minMinutes}–${queueEta.maxMinutes} min in FCFS queue.`,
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
      const holdMode =
        activeHold.mode === 'ADVANCE' ? 'ADVANCE' : 'INSTANT';
      const res = await confirmOrderWithHoldTransaction({
        firebaseUser,
        studentName,
        shift,
        holdId: activeHold.id,
        idempotencyKey: activeHold.idempotencyKey,
        mode: holdMode,
        neededByMs: activeHold.neededByTime?.toMillis?.() ?? neededByMs,
        paymentMethod: method,
        gatewayOrderId,
        gatewayPaymentId,
      });
      clearCart();
      toast.success(
        res.deduplicated
          ? 'Order already confirmed (idempotent protection).'
          : holdMode === 'ADVANCE'
            ? 'Advance order submitted for Staff/Admin approval!'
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
          Add freshly prepared vegetarian dishes from today&apos;s campus menu to join the live kitchen queue with a real-time ETA range.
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
            First-Come-First-Served Queue · Atomic 15-minute hold · Signed QR token
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/student/wallet">
            <Badge variant="success" className="cursor-pointer py-1.5 px-3">
              <Wallet className="h-3.5 w-3.5" />
              <span>Wallet: ₹{walletBalance}</span>
            </Badge>
          </Link>
          <Badge variant={isQueueBusy ? 'danger' : 'info'}>
            {isQueueBusy ? 'Kitchen Busy' : 'Accepting Orders'}
          </Badge>
          {checkoutIdempotencyKey && (
            <Badge variant="neutral" className="font-mono text-[11px]">
              <KeyRound className="h-3 w-3" />
              <span>{checkoutIdempotencyKey.slice(0, 16)}</span>
            </Badge>
          )}
        </div>
      </div>

      {ordersPaused && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-[#EF4444]/45 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#991B1B] dark:text-[#FCA5A5]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-heading font-bold">
              New Student Orders Temporarily Paused
            </p>
            <p className="text-xs opacity-90">
              Canteen Admin has temporarily paused incoming checkouts. Active tokens are unaffected.
            </p>
          </div>
        </div>
      )}

      {isQueueBusy && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-[#EF4444]/45 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#991B1B] dark:text-[#FCA5A5]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-heading font-bold">
              Kitchen Marked Busy by Staff
            </p>
            <p className="text-xs opacity-90">
              {resolvedQueue.busyReason
                ? resolvedQueue.busyReason
                : 'New orders are paused manually by Kitchen Staff while the current batch clears.'}
            </p>
          </div>
        </div>
      )}

      {!isQueueBusy && resolvedQueue.kitchenDelayMinutes > 0 && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#B45309] dark:text-[#FBBF24]"
        >
          <Clock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Kitchen Delay Active (+{resolvedQueue.kitchenDelayMinutes} min):{' '}
            {resolvedQueue.delayNote || 'High kitchen load right now.'} Delay minutes are automatically included in your live ETA below.
          </span>
        </div>
      )}

      {!isQueueBusy && isAtOrOverLimit && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#B45309] dark:text-[#FBBF24]">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            High queue volume ({resolvedQueue.activeOrderCount} active orders). Ordering remains open — check the live ETA range below before confirming.
          </span>
        </div>
      )}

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
                  {effectiveMode === 'ADVANCE' && effectiveNeededByMs
                    ? `Advance hold locked for Needed by ${formatDateTimeShort(effectiveNeededByMs)} (pending Staff/Admin approval).`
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
        {/* Left column: Instant FCFS Queue ETA OR Advance Needed-by Approval */}
        <div className="space-y-6 lg:col-span-7">
          {effectiveMode === 'INSTANT' ? (
            <Card className="p-5 space-y-4">
              <CardHeader className="p-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Flame className="h-5 w-5 text-[#FF8A3D]" />
                    <CardTitle className="text-lg">
                      1. Live Instant Queue &amp; Batch ETA
                    </CardTitle>
                  </div>
                  <Badge variant="success">FCFS Queue Synced</Badge>
                </div>
              </CardHeader>
              <CardContent className="p-0 space-y-4">
                <div className="rounded-2xl border border-[#2F9E44]/30 bg-[#DCFCE7]/35 p-4 dark:bg-[#22C55E]/10">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#15803D] dark:text-[#86EFAC]">
                      Estimated Ready Time (Queue Wait + Own Prep{queueEta.delayMinutes > 0 ? ' + Delay' : ''})
                    </p>
                    <LiveEtaBadge
                      label={
                        queueEta.kind === 'INSTANT'
                          ? queueEta.rangeText
                          : `${queueEta.rangeText} · by ${queueEta.expectedClockText}`
                      }
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-3">
                    <span className="font-heading text-3xl font-bold text-[var(--mealo-charcoal)] tabular-nums">
                      {queueEta.kind === 'INSTANT'
                        ? queueEta.rangeText
                        : `${queueEta.minMinutes}–${queueEta.maxMinutes} mins`}
                    </span>
                    <span className="text-sm font-medium text-[#15803D] dark:text-[#86EFAC] tabular-nums">
                      by {formatExpectedClockTime(queueEta.expectedClockMs)} (window{' '}
                      {formatClockTime(nowMs + queueEta.minMinutes * 60_000)} –{' '}
                      {formatClockTime(nowMs + queueEta.maxMinutes * 60_000)})
                    </span>
                  </div>
                  {queueEta.longestItemName && queueEta.itemBreakdowns.length > 1 && (
                    <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                      Based on longest dish in cart: <strong>{queueEta.longestItemName}</strong>
                    </p>
                  )}
                  <div
                    className={`mt-3 grid gap-2 text-xs text-[var(--mealo-muted)] ${
                      queueEta.delayMinutes > 0 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
                    }`}
                  >
                    <div className="rounded-xl bg-[var(--mealo-surface)] p-2.5">
                      <span className="block text-[11px] uppercase">
                        Queue Batch Wait
                      </span>
                      <strong className="text-sm text-[var(--mealo-charcoal)] tabular-nums">
                        +{queueEta.queueWaitMinutes} min
                      </strong>
                    </div>
                    <div className="rounded-xl bg-[var(--mealo-surface)] p-2.5">
                      <span className="block text-[11px] uppercase">
                        Own Prep + Buffer
                      </span>
                      <strong className="text-sm text-[var(--mealo-charcoal)] tabular-nums">
                        +{queueEta.ownPrepMinutes} min
                      </strong>
                    </div>
                    {queueEta.delayMinutes > 0 && (
                      <div className="rounded-xl bg-[var(--mealo-surface)] p-2.5">
                        <span className="block text-[11px] uppercase text-[#B45309] dark:text-[#FBBF24]">
                          Kitchen Delay
                        </span>
                        <strong className="text-sm text-[#B45309] dark:text-[#FBBF24] tabular-nums">
                          +{queueEta.delayMinutes} min
                        </strong>
                      </div>
                    )}
                    <div className="rounded-xl bg-[var(--mealo-surface)] p-2.5">
                      <span className="block text-[11px] uppercase">
                        Active Kitchen Queue
                      </span>
                      <strong className="text-sm text-[var(--mealo-charcoal)] tabular-nums">
                        {resolvedQueue.activeOrderCount} orders
                      </strong>
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] text-[var(--mealo-muted)]">
                    ETA is only an estimate; only kitchen staff can mark an order Ready.
                  </p>
                </div>

                {/* Per-item pending batch wait breakdown */}
                {queueEta.itemBreakdowns.length > 0 && (
                  <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 space-y-2.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
                      Per-Item Batch Queue Breakdown
                    </p>
                    <div className="divide-y divide-[var(--mealo-border)]">
                      {queueEta.itemBreakdowns.map((row) => (
                        <div
                          key={row.itemId}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[var(--mealo-charcoal)]">
                              {row.qty}× {row.name}
                            </p>
                            <p className="text-[11px] text-[var(--mealo-muted)] tabular-nums">
                              {row.pendingQty > 0
                                ? `${row.pendingQty} ahead (${row.pendingBatches} batch × ${row.batchTimeMinutes}m)`
                                : 'No pending queue ahead'}{' '}
                              · Own prep {row.ownPrepMinutes}m
                            </p>
                          </div>
                          <span className="font-heading font-bold text-[#2F9E44] tabular-nums">
                            ~{row.totalMinutes} min
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-start gap-2.5 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3 text-xs text-[var(--mealo-muted)]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2F9E44]" />
                  <span>
                    Instant orders enter the kitchen&apos;s first-come-first-served queue immediately. Free self-cancellation &amp; instant wallet refund remain open for 2 minutes until Staff taps Preparing.
                  </span>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="p-5 space-y-4">
              <CardHeader className="p-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-5 w-5 text-[#FF8A3D]" />
                    <CardTitle className="text-lg">
                      1. Advance Order · Needed-By Pickup Time
                    </CardTitle>
                  </div>
                  <Badge variant="warning">Staff / Admin Approval Required</Badge>
                </div>
              </CardHeader>
              <CardContent className="p-0 space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Your cart includes an Advance-Only dish (Type D, such as Veg Biryani or bulk meal). Select when you need this order ready. Kitchen Staff or Admin will review and approve it before cooking starts.
                  </span>
                </div>

                <div className="space-y-2 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                  <Label
                    htmlFor="advance-needed-by"
                    className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]"
                  >
                    Needed By Date &amp; Time
                  </Label>
                  <Input
                    id="advance-needed-by"
                    type="datetime-local"
                    disabled={Boolean(activeHold)}
                    min={toLocalDateTimeInputValue(nowMs + 5 * 60_000)}
                    max={toLocalDateTimeInputValue(nowMs + 7 * 86_400_000)}
                    value={neededByIso ?? ''}
                    onChange={(e) => setNeededByIso(e.target.value)}
                    className="font-mono text-sm"
                  />
                  {!neededByValid && (
                    <p className="text-xs font-medium text-[#EF4444]">
                      Pick a date/time at least 5 minutes from now (within 7 days).
                    </p>
                  )}
                  <p className="text-xs text-[var(--mealo-muted)]">
                    You may self-cancel free anytime while awaiting approval or before Staff taps Preparing. If rejected by Staff/Admin, any paid amount refunds instantly to Campus Wallet.
                  </p>
                </div>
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
                  const itemEta = calculateItemPreviewEta(
                    resolvedQueue.pendingQtyByItem,
                    {
                      itemId: entry.itemId,
                      name: entry.name,
                      prepType: live?.prepType ?? entry.prepType,
                      availabilityStatus: live?.availabilityStatus ?? 'AVAILABLE',
                      qty: entry.qty,
                      batchSize: Math.max(1, live?.batchSize ?? entry.batchSize ?? 1),
                      batchTimeMinutes: Math.max(
                        0,
                        live?.batchTimeMinutes ?? entry.batchTimeMinutes ?? 5
                      ),
                      bufferMinutes: Math.max(
                        0,
                        live?.bufferMinutes ?? entry.bufferMinutes ?? 2
                      ),
                    },
                    etaContext
                  );
                  return (
                    <div
                      key={entry.itemId}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        unavailable
                          ? 'border-[#EF4444]/40 bg-[#EF4444]/5'
                          : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="truncate text-sm font-semibold">
                          {locale === 'hi' ? entry.nameHi : entry.name}
                        </p>
                        <p className="text-xs text-[var(--mealo-muted)] tabular-nums">
                          ₹{unitPrice} × {entry.qty} ={' '}
                          <strong className="text-[#FF8A3D]">
                            ₹{unitPrice * entry.qty}
                          </strong>
                        </p>
                        <LiveEtaBadge
                          size="xs"
                          unavailable={itemEta.kind === 'UNAVAILABLE'}
                          label={itemEta.rangeText}
                        />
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

              <div className="space-y-3 border-t border-[var(--mealo-border)] pt-3 text-sm">
                <div className="flex items-center justify-between text-[var(--mealo-muted)]">
                  <span>Order Mode</span>
                  <strong className="text-[var(--mealo-charcoal)] tabular-nums">
                    {effectiveMode === 'ADVANCE'
                      ? effectiveNeededByMs
                        ? `Advance (${formatDateTimeShort(effectiveNeededByMs)})`
                        : 'Advance (Approval Required)'
                      : 'Instant Queue (FCFS)'}
                  </strong>
                </div>

                {/* Location (4): Checkout page right before payment with ETA range & expected clock time */}
                {effectiveMode === 'INSTANT' && (
                  <div className="rounded-xl border border-[#2F9E44]/30 bg-[#DCFCE7]/40 p-3 space-y-1.5 dark:bg-[#22C55E]/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#15803D] dark:text-[#86EFAC]">
                        Estimated Ready Before Payment
                      </span>
                      <LiveEtaBadge
                        size="sm"
                        label={
                          queueEta.kind === 'INSTANT'
                            ? `${queueEta.rangeText} · by ${queueEta.expectedClockText}`
                            : `${queueEta.rangeText} · by ${queueEta.expectedClockText}`
                        }
                      />
                    </div>
                    {(isQueueBusy || queueEta.delayMinutes > 0) && (
                      <p className="text-[11px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                        {isQueueBusy ? 'Kitchen is marked Busy. ' : ''}
                        {queueEta.delayMinutes > 0
                          ? `Includes +${queueEta.delayMinutes} min kitchen delay.`
                          : ''}
                      </p>
                    )}
                    <p className="text-[11px] text-[var(--mealo-muted)]">
                      ETA is only an estimate; only staff can mark an order Ready.
                    </p>
                  </div>
                )}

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
                      ordersPaused ||
                      isQueueBusy ||
                      reservingHold ||
                      unavailableInCart.length > 0 ||
                      !neededByValid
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
                        sub: 'Reserve queue token & pay cash/UPI at pickup desk',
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
                      walletInsufficient ||
                      isQueueBusy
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
            : `Order Payment · ${effectiveMode}`
        }
        onVerified={handleRazorpayVerified}
      />
    </div>
  );
}
