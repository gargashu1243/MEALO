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
  Info,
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
      toast.error('Canteen ordering is temporarily paused.');
      return;
    }
    if (isQueueBusy) {
      toast.error('Kitchen is currently busy.', {
        description:
          resolvedQueue.busyReason ||
          'Please wait a moment while active orders are cleared.',
      });
      return;
    }
    if (cartItems.length === 0) {
      toast.error('Your cart is empty.');
      return;
    }
    if (unavailableInCart.length > 0) {
      toast.error('Remove unavailable dishes from your cart before continuing.');
      return;
    }
    if (requiresAdvance && !neededByValid) {
      toast.error('Choose a valid pickup date and time (at least 5 min ahead).');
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
        router.replace(`/student/orders?orderId=${res.alreadyCompletedOrderId}`);
        return;
      }

      if (res.holdId) {
        setActiveHoldId(res.holdId);
        toast.success('Order reserved for 15 minutes', {
          description: requiresAdvance
            ? 'Complete payment to send your pre-order to the kitchen.'
            : `Estimated ready time: ${queueEta.minMinutes}–${queueEta.maxMinutes} min`,
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reserve order.';
      toast.error('Could not reserve order', { description: msg });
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
      toast.info('Reservation released. You can edit your cart.');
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
          ? 'Order confirmed!'
          : holdMode === 'ADVANCE'
            ? 'Pre-order submitted to kitchen!'
            : 'Order placed! Your pickup QR token is ready.'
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
      toast.error('Please reserve your order first.');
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
        description: `Add ₹${walletShortfall} or choose Razorpay / Pay at Counter.`,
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
      toast.success(`Campus Wallet topped up by ₹${result.amountInr}`, {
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
          Add fresh campus dishes from today&apos;s menu to get started.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link href="/student/menu">Browse Menu</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/student/orders">My Orders</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/student/wallet">
              <Wallet className="h-4 w-4 text-[#2F9E44]" />
              <span>Wallet (₹{walletBalance})</span>
            </Link>
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-4 sm:p-5 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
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
            Review your items, confirm payment, and get your pickup QR pass.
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
            {isQueueBusy ? 'Kitchen Busy' : 'Kitchen Open'}
          </Badge>
        </div>
      </div>

      {ordersPaused && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-[#EF4444]/45 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#991B1B] dark:text-[#FCA5A5]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-heading font-bold">Ordering Temporarily Paused</p>
            <p className="text-xs opacity-90">
              Canteen ordering is currently paused. Existing active orders are unaffected.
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
            <p className="font-heading font-bold">Kitchen Currently Busy</p>
            <p className="text-xs opacity-90">
              {resolvedQueue.busyReason ||
                'New checkouts are briefly paused while staff clear current orders.'}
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
            Kitchen delay (+{resolvedQueue.kitchenDelayMinutes} min):{' '}
            {resolvedQueue.delayNote || 'High kitchen demand right now.'} Included in your ready time below.
          </span>
        </div>
      )}

      {/* Active 15-Minute Hold Banner */}
      {activeHold && (
        <Card className="border-[#2F9E44] bg-[#2F9E44]/5 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2F9E44] text-white">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-heading text-base font-bold text-[var(--mealo-charcoal)]">
                    Order Spot Reserved
                  </p>
                  <Badge variant="success" className="font-mono tabular-nums">
                    <Timer className="h-3.5 w-3.5" />
                    <span>{formatCountdown(holdRemainingMs)}</span>
                  </Badge>
                </div>
                <p className="mt-1 text-xs sm:text-sm text-[var(--mealo-muted)]">
                  {effectiveMode === 'ADVANCE' && effectiveNeededByMs
                    ? `Scheduled for ${formatDateTimeShort(effectiveNeededByMs)}.`
                    : 'Your items are held for 15 minutes while you complete payment.'}
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={releasingHold || confirmingOrder}
              onClick={handleReleaseHold}
              className="self-start sm:self-auto"
            >
              {releasingHold ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <span>Edit Cart</span>
              )}
            </Button>
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Timing & Cancellation Summary */}
        <div className="space-y-5 lg:col-span-6">
          {effectiveMode === 'INSTANT' ? (
            <Card className="p-5 space-y-4">
              <CardHeader className="p-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-lg">Pickup Estimate</CardTitle>
                  <LiveEtaBadge
                    label={
                      queueEta.kind === 'INSTANT'
                        ? queueEta.rangeText
                        : `${queueEta.rangeText} · by ${queueEta.expectedClockText}`
                    }
                  />
                </div>
              </CardHeader>
              <CardContent className="p-0 space-y-4">
                <div className="rounded-2xl border border-[#2F9E44]/25 bg-[#DCFCE7]/35 p-4 dark:bg-[#22C55E]/10">
                  <p className="text-xs font-semibold text-[#15803D] dark:text-[#86EFAC]">
                    Estimated Ready Time
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                    <span className="font-heading text-3xl font-bold text-[var(--mealo-charcoal)] tabular-nums">
                      {queueEta.kind === 'INSTANT'
                        ? queueEta.rangeText
                        : `${queueEta.minMinutes}–${queueEta.maxMinutes} mins`}
                    </span>
                    <span className="text-sm font-medium text-[#15803D] dark:text-[#86EFAC] tabular-nums">
                      by {formatExpectedClockTime(queueEta.expectedClockMs)} (
                      {formatClockTime(nowMs + queueEta.minMinutes * 60_000)} –{' '}
                      {formatClockTime(nowMs + queueEta.maxMinutes * 60_000)})
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-[var(--mealo-muted)]">
                    You will get a notification and QR pass as soon as your meal is ready at the counter.
                  </p>
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5 text-xs text-[var(--mealo-muted)]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2F9E44]" />
                  <span>
                    Need to change your mind? Free self-cancellation with instant wallet refund is open for 2 minutes (before cooking begins).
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
                    <CardTitle className="text-lg">Scheduled Pickup Time</CardTitle>
                  </div>
                  <Badge variant="warning">Kitchen Approval</Badge>
                </div>
              </CardHeader>
              <CardContent className="p-0 space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Your cart contains a pre-order dish. Pick when you would like it ready—kitchen staff will confirm it before preparation starts.
                  </span>
                </div>

                <div className="space-y-2 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                  <Label
                    htmlFor="advance-needed-by"
                    className="text-xs font-semibold text-[var(--mealo-muted)]"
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
                      Pick a date and time at least 5 minutes from now.
                    </p>
                  )}
                  <p className="text-xs text-[var(--mealo-muted)]">
                    Free cancellation is available before preparation starts. Any declined pre-order refunds immediately to your wallet.
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right column: Order Summary + Payment */}
        <div className="space-y-5 lg:col-span-6">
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
                  Some items in your cart are currently sold out. Remove them to continue.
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
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-semibold">
                          {locale === 'hi' ? entry.nameHi : entry.name}
                        </p>
                        <p className="text-xs text-[var(--mealo-muted)] tabular-nums">
                          ₹{unitPrice} × {entry.qty} ={' '}
                          <strong className="text-[#FF8A3D]">
                            ₹{unitPrice * entry.qty}
                          </strong>
                        </p>
                        <p className="text-[11px] text-[var(--mealo-muted)]">
                          {itemEta.rangeText}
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

              <div className="space-y-3 border-t border-[var(--mealo-border)] pt-3 text-sm">
                <div className="flex items-center justify-between gap-2 text-[var(--mealo-muted)]">
                  <span>Order Type</span>
                  <strong className="text-[var(--mealo-charcoal)] text-right tabular-nums">
                    {effectiveMode === 'ADVANCE'
                      ? effectiveNeededByMs
                        ? `Scheduled (${formatDateTimeShort(effectiveNeededByMs)})`
                        : 'Scheduled Pre-Order'
                      : 'Quick Counter Order'}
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
                <div className="space-y-2.5 pt-1">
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
                        ? 'Reserving Order...'
                        : `Continue to Payment · ₹${liveSubtotal}`}
                    </span>
                  </Button>
                  <p className="flex items-center justify-center gap-1.5 text-[11px] text-[var(--mealo-muted)] text-center">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#2F9E44]" />
                    <span>Your items stay reserved for 15 minutes while you pay.</span>
                  </p>
                </div>
              ) : (
                <div className="space-y-4 border-t border-[var(--mealo-border)] pt-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[var(--mealo-muted)]">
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
                        sub: 'Fast checkout with instant refunds',
                        icon: Wallet,
                      },
                      {
                        id: 'RAZORPAY_TEST' as PaymentMethod,
                        label: 'UPI / Card (Razorpay)',
                        sub: 'Pay online with instant wallet refund if cancelled',
                        icon: CreditCard,
                      },
                      {
                        id: 'COUNTER_HOLD' as PaymentMethod,
                        label: 'Pay at Counter',
                        sub: 'Reserve your order and pay at pickup desk',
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
                          className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-left transition-colors ${
                            selected
                              ? 'border-[#2F9E44] bg-[#2F9E44]/10'
                              : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] hover:bg-[#2F9E44]/5'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon className="h-4 w-4 shrink-0 text-[#2F9E44]" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold">{opt.label}</p>
                              <p className="text-[11px] text-[var(--mealo-muted)]">
                                {opt.sub}
                              </p>
                            </div>
                          </div>
                          {selected && (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2F9E44]" />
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
                          Add Money to Wallet
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setPaymentMethod('RAZORPAY_TEST')}
                        >
                          Pay via UPI / Card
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
                        ? 'Placing Order...'
                        : paymentMethod === 'RAZORPAY_TEST'
                          ? `Pay ₹${activeHold.totalAmount}`
                          : `Place Order · ₹${activeHold.totalAmount}`}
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
            : 'Complete Mealo Canteen Order'
        }
        onVerified={handleRazorpayVerified}
      />
    </div>
  );
}
