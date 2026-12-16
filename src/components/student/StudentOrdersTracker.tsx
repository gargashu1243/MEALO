'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChefHat,
  Clock,
  Flame,
  Loader2,
  PackageCheck,
  QrCode,
  Receipt,
  ShieldAlert,
  Sparkles,
  Star,
  Timer,
  Utensils,
  Wallet,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { LiveEtaBadge } from '@/components/student/LiveEtaBadge';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  evaluateOrderCancellation,
  getOrderExpiryStatus,
} from '@/lib/domain/cancellation';
import { subscribeStudentOrders } from '@/lib/firebase/orderService';
import { emitNotificationEvent } from '@/lib/firebase/notificationService';
import {
  submitOrderRating,
  subscribeStudentRatings,
} from '@/lib/firebase/ratingService';
import {
  expireReadyOrderTransaction,
  studentCancelOrderWithRefund,
  studentRequestOrderCancellation,
  subscribeStudentCancellationRequests,
} from '@/lib/firebase/walletService';
import type {
  CancellationRequestDoc,
  OrderDoc,
  OrderStatus,
  RatingDoc,
} from '@/types/firestore';

const TRACKING_STEPS: Array<{
  status: OrderStatus;
  label: string;
  sub: string;
}> = [
  { status: 'PLACED', label: 'PLACED', sub: 'Token & QR issued' },
  { status: 'ACCEPTED', label: 'ACCEPTED', sub: 'Kitchen acknowledged' },
  { status: 'PREPARING', label: 'PREPARING', sub: 'Cooking batch active' },
  { status: 'READY', label: 'READY', sub: 'Pick up at counter' },
  { status: 'PICKED_UP', label: 'PICKED_UP', sub: 'Meal collected' },
];

const QUICK_CANCEL_REASONS = [
  'Class schedule changed',
  'Ordered wrong item or quantity',
  'Counter wait too long',
  'Personal emergency',
];

function getStepIndex(status: OrderStatus): number {
  return TRACKING_STEPS.findIndex((s) => s.status === status);
}

function getStatusBadgeVariant(
  status: OrderStatus
): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'PICKED_UP':
    case 'READY':
      return 'success';
    case 'PREPARING':
    case 'ACCEPTED':
      return 'info';
    case 'PLACED':
      return 'warning';
    case 'CANCELLED':
    case 'EXPIRED':
      return 'danger';
    default:
      return 'neutral';
  }
}

function formatTs(ts?: { toDate: () => Date }): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatClockMs(ms: number | null): string {
  if (ms === null) return '—';
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatFullTs(ts?: { toDate: () => Date }): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function StudentOrdersTracker({
  uid,
  studentName,
}: {
  uid: string;
  studentName: string;
}) {
  const searchParams = useSearchParams();
  const requestedOrderId = searchParams.get('orderId');

  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [cancelRequests, setCancelRequests] = useState<
    CancellationRequestDoc[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    requestedOrderId
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const autoExpiredAttemptedRef = useRef<Set<string>>(new Set());
  const reminderSentRef = useRef<Set<string>>(new Set());

  const [cancelModalOrder, setCancelModalOrder] = useState<OrderDoc | null>(
    null
  );
  const [cancelReason, setCancelReason] = useState('');
  const [submittingCancel, setSubmittingCancel] = useState(false);

  const [ratings, setRatings] = useState<RatingDoc[]>([]);
  const [ratingStars, setRatingStars] = useState<number>(5);
  const [ratingComment, setRatingComment] = useState<string>('');
  const [savingRating, setSavingRating] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (requestedOrderId) {
      setSelectedOrderId(requestedOrderId);
    }
  }, [requestedOrderId]);

  useEffect(() => {
    const unsubOrders = subscribeStudentOrders(
      uid,
      (rows) => {
        setOrders(rows);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    const unsubReqs = subscribeStudentCancellationRequests(
      uid,
      setCancelRequests,
      () => {}
    );
    const unsubRatings = subscribeStudentRatings(uid, setRatings);
    return () => {
      unsubOrders();
      unsubReqs();
      unsubRatings();
    };
  }, [uid]);

  // Auto-expire READY orders 20 minutes after READY (+2s clock-skew margin)
  useEffect(() => {
    for (const ord of orders) {
      if (ord.status !== 'READY') continue;
      const expiry = getOrderExpiryStatus(ord, nowMs - 2000);
      if (
        expiry.isExpiredDue &&
        !autoExpiredAttemptedRef.current.has(ord.id)
      ) {
        autoExpiredAttemptedRef.current.add(ord.id);
        void expireReadyOrderTransaction({
          orderId: ord.id,
          actorUid: uid,
          actorName: studentName,
          actorRole: 'student',
        })
          .then((expired) => {
            if (expired) {
              toast.warning(
                `Order ${ord.tokenNumber} expired (20-minute READY pickup window elapsed).`
              );
            } else {
              autoExpiredAttemptedRef.current.delete(ord.id);
            }
          })
          .catch(() => {
            autoExpiredAttemptedRef.current.delete(ord.id);
          });
      }
    }
  }, [orders, nowMs, uid, studentName]);

  // Emit 10-minute pickup reminder once per order when Advance Needed-by approaches
  useEffect(() => {
    for (const ord of orders) {
      const targetTs = ord.neededByTime;
      if (ord.mode !== 'ADVANCE' || !targetTs) continue;
      if (ord.advanceApprovalStatus !== 'APPROVED') continue;
      if (
        ord.status !== 'PLACED' &&
        ord.status !== 'ACCEPTED' &&
        ord.status !== 'PREPARING'
      ) {
        continue;
      }
      const startMs = targetTs.toMillis();
      const diffMs = startMs - nowMs;
      if (diffMs > 0 && diffMs <= 10.5 * 60_000 && !reminderSentRef.current.has(ord.id)) {
        reminderSentRef.current.add(ord.id);
        const targetClock = formatTs(targetTs);
        void emitNotificationEvent({
          eventType: 'PICKUP_REMINDER_10M',
          actorUid: uid,
          recipientUid: uid,
          targetRole: 'user',
          orderId: ord.id,
          tokenNumber: ord.tokenNumber,
          orderStatus: ord.status,
          linkPath: `/student/orders?orderId=${ord.id}`,
          deterministicEventId: `evt-rem10-${ord.id}`,
          dedupeKey: `rem10-${ord.id}`,
          variables: {
            tokenNumber: ord.tokenNumber,
            slotTime: targetClock,
          },
        }).then((res) => {
          if (!res.skippedByUserPreference) {
            toast.info(`10-Min Pickup Reminder · ${ord.tokenNumber}`, {
              description: `Scheduled pickup (${targetClock}) is in ~${Math.max(1, Math.round(diffMs / 60_000))} min.`,
            });
          }
        });
      }
    }
  }, [orders, nowMs, uid]);

  const activeOrder = useMemo(() => {
    if (orders.length === 0) return null;
    if (selectedOrderId) {
      const found = orders.find((o) => o.id === selectedOrderId);
      if (found) return found;
    }
    return orders[0];
  }, [orders, selectedOrderId]);

  const activeCancellationEval = useMemo(
    () =>
      activeOrder ? evaluateOrderCancellation(activeOrder, nowMs) : null,
    [activeOrder, nowMs]
  );

  const activeExpiryEval = useMemo(
    () => (activeOrder ? getOrderExpiryStatus(activeOrder, nowMs) : null),
    [activeOrder, nowMs]
  );

  const activeOrderRequest = useMemo(() => {
    if (!activeOrder) return null;
    return (
      cancelRequests.find((r) => r.orderId === activeOrder.id) ?? null
    );
  }, [activeOrder, cancelRequests]);

  const activeOrderRating = useMemo(() => {
    if (!activeOrder) return null;
    return ratings.find((r) => r.orderId === activeOrder.id) ?? null;
  }, [activeOrder, ratings]);

  useEffect(() => {
    if (activeOrderRating) {
      setRatingStars(activeOrderRating.stars);
      setRatingComment(activeOrderRating.comment ?? '');
    } else {
      setRatingStars(5);
      setRatingComment('');
    }
  }, [activeOrderRating]);

  const handleSaveRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || activeOrder.status !== 'PICKED_UP') return;
    setSavingRating(true);
    try {
      await submitOrderRating({
        order: activeOrder,
        stars: ratingStars,
        comment: ratingComment,
      });
      toast.success(`Rated Token #${activeOrder.tokenNumber} (${ratingStars} ★)`);
    } catch (err) {
      toast.error('Could not save rating', {
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setSavingRating(false);
    }
  };

  const modalEval = useMemo(
    () =>
      cancelModalOrder
        ? evaluateOrderCancellation(cancelModalOrder, nowMs)
        : null,
    [cancelModalOrder, nowMs]
  );

  const handleConfirmCancellationAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalOrder || !modalEval) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      toast.error('Please enter a cancellation reason (at least 3 characters).');
      return;
    }

    setSubmittingCancel(true);
    try {
      if (modalEval.canSelfCancel) {
        const res = await studentCancelOrderWithRefund({
          orderId: cancelModalOrder.id,
          actorUid: uid,
          actorName: studentName,
          reason: trimmed,
        });
        toast.success(`Order ${cancelModalOrder.tokenNumber} cancelled.`, {
          description:
            res.refundedAmount > 0
              ? `₹${res.refundedAmount} refunded instantly to your Campus Wallet.`
              : 'Queue position released and counter hold cancelled.',
        });
      } else if (modalEval.requiresAdminApproval) {
        await studentRequestOrderCancellation({
          order: cancelModalOrder,
          actorUid: uid,
          actorName: studentName,
          reason: trimmed,
        });
        toast.info('Cancellation request submitted for Admin approval.', {
          description:
            'Once approved, your order is cancelled and any paid amount refunds to Campus Wallet.',
        });
      }
      setCancelModalOrder(null);
      setCancelReason('');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process cancellation.';
      toast.error('Cancellation failed', { description: msg });
    } finally {
      setSubmittingCancel(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/student"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2F9E44] hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Student Portal</span>
          </Link>
          <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
            Live Order Tracking &amp; QR Token
          </h1>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Real-time kitchen progress: PLACED &gt; ACCEPTED &gt; PREPARING &gt; READY &gt; PICKED_UP
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline">
            <Link href="/student/wallet">
              <Wallet className="h-4 w-4 text-[#2F9E44]" />
              <span>Wallet &amp; Refunds</span>
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/student/menu">
              <Utensils className="h-4 w-4" />
              <span>Order More</span>
            </Link>
          </Button>
          <Button asChild variant="accent">
            <Link href="/student/cart">Cart &amp; Checkout</Link>
          </Button>
        </div>
      </div>

      {!activeOrder ? (
        <Card className="p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#2F9E44]/10 text-[#2F9E44]">
            <QrCode className="h-7 w-7" />
          </div>
          <h2 className="mt-4 font-heading text-xl font-bold">
            No orders placed yet
          </h2>
          <p className="mt-2 text-sm text-[var(--mealo-muted)]">
            Place an Instant FCFS Queue or Advance &ldquo;Needed by&rdquo; order from the canteen menu to receive your live QR token.
          </p>
          <Button asChild className="mt-5">
            <Link href="/student/menu">Browse Campus Menu</Link>
          </Button>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Active Order Tracking Card */}
          <div className="space-y-6 lg:col-span-8">
            <Card className="p-6">
              <CardHeader className="p-0 pb-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={getStatusBadgeVariant(activeOrder.status)}>
                        {activeOrder.status}
                      </Badge>
                      <Badge variant="neutral">
                        {activeOrder.mode === 'ADVANCE' ? (
                          <>
                            <Clock className="h-3 w-3 text-[#2F9E44]" />
                            <span>Advance Order</span>
                          </>
                        ) : (
                          <>
                            <Flame className="h-3 w-3 text-[#FF8A3D]" />
                            <span>Instant FCFS</span>
                          </>
                        )}
                      </Badge>
                      {activeOrder.mode === 'ADVANCE' && activeOrder.advanceApprovalStatus && (
                        <Badge
                          variant={
                            activeOrder.advanceApprovalStatus === 'APPROVED'
                              ? 'success'
                              : activeOrder.advanceApprovalStatus === 'REJECTED'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {activeOrder.advanceApprovalStatus === 'PENDING_APPROVAL'
                            ? 'Awaiting Staff/Admin Approval'
                            : activeOrder.advanceApprovalStatus === 'APPROVED'
                              ? 'Advance Approved'
                              : 'Advance Rejected'}
                        </Badge>
                      )}
                      {activeOrder.paymentStatus && (
                        <Badge variant="success">
                          {activeOrder.paymentMethod
                            ? `${activeOrder.paymentMethod.replace('_', ' ')} · `
                            : ''}
                          {activeOrder.paymentStatus === 'PAID'
                            ? 'Paid'
                            : '15m Hold Confirmed'}
                        </Badge>
                      )}
                      {activeOrder.refundStatus === 'REFUNDED' && (
                        <Badge variant="info">
                          Refunded ₹{activeOrder.totalAmount} to Wallet
                        </Badge>
                      )}
                    </div>
                    <CardTitle className="mt-2 font-mono text-2xl font-bold tracking-wide text-[#2F9E44]">
                      Token #{activeOrder.tokenNumber}
                    </CardTitle>
                    <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                      Placed {formatFullTs(activeOrder.createdAt)} · Order ID{' '}
                      <span className="font-mono">{activeOrder.id}</span>
                    </p>
                  </div>

                  {activeCancellationEval &&
                    !activeCancellationEval.isTerminal &&
                    !(activeOrderRequest?.status === 'PENDING') && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCancelReason('');
                          setCancelModalOrder(activeOrder);
                        }}
                        className="border-[#EF4444]/40 text-[#B91C1C] hover:bg-[#EF4444]/10 dark:text-[#F87171]"
                      >
                        {activeCancellationEval.canSelfCancel ? (
                          <XCircle className="h-4 w-4" />
                        ) : (
                          <ShieldAlert className="h-4 w-4" />
                        )}
                        <span>
                          {activeCancellationEval.canSelfCancel
                            ? 'Cancel Order'
                            : 'Request Cancellation'}
                        </span>
                      </Button>
                    )}
                </div>
              </CardHeader>

              <CardContent className="p-0 space-y-6">
                {/* 20-Minute READY Pickup Expiry Banner */}
                {activeExpiryEval?.isReady && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2F9E44]/40 bg-[#2F9E44]/10 p-4 text-sm">
                    <div className="flex items-center gap-2.5">
                      <Timer className="h-5 w-5 text-[#2F9E44]" />
                      <div>
                        <p className="font-heading font-bold">
                          Order is READY for Counter Pickup
                        </p>
                        <p className="text-xs text-[var(--mealo-muted)]">
                          Unclaimed orders automatically mark as EXPIRED 20 minutes after READY.
                        </p>
                      </div>
                    </div>
                    <Badge variant="warning" className="font-mono tabular-nums">
                      Expires in {formatDurationMs(activeExpiryEval.remainingMs)}
                    </Badge>
                  </div>
                )}

                {/* Pending / Reviewed Admin Cancellation Request Banner */}
                {activeOrderRequest && (
                  <div
                    className={`flex items-start gap-3 rounded-2xl border p-4 text-xs ${
                      activeOrderRequest.status === 'PENDING'
                        ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#B45309] dark:text-[#FBBF24]'
                        : activeOrderRequest.status === 'APPROVED'
                          ? 'border-[#2F9E44]/40 bg-[#2F9E44]/10 text-[#2F9E44]'
                          : 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#B91C1C] dark:text-[#F87171]'
                    }`}
                  >
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-1">
                      <p className="font-heading text-sm font-bold">
                        Admin Cancellation Request: {activeOrderRequest.status}
                      </p>
                      <p>Reason: {activeOrderRequest.reason}</p>
                      {activeOrderRequest.adminNote && (
                        <p className="font-semibold">
                          Admin Note: {activeOrderRequest.adminNote}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Cancelled or Expired Alert vs 5-Step Progress Bar */}
                {activeOrder.status === 'CANCELLED' ||
                activeOrder.status === 'EXPIRED' ? (
                  <div className="flex items-start gap-3 rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" />
                    <div className="space-y-1">
                      <p className="font-heading font-bold text-[#B91C1C] dark:text-[#F87171]">
                        Order {activeOrder.status} (Token preserved in records)
                      </p>
                      <p className="text-xs text-[var(--mealo-muted)]">
                        {activeOrder.cancelReason ||
                          (activeOrder.status === 'EXPIRED'
                            ? 'Order was not picked up within 20 minutes after READY.'
                            : 'This order is no longer active in the kitchen queue.')}
                      </p>
                      {activeOrder.refundStatus === 'REFUNDED' && (
                        <p className="text-xs font-semibold text-[#2F9E44]">
                          ₹{activeOrder.totalAmount} was refunded instantly to your Campus Wallet.{' '}
                          <Link href="/student/wallet" className="underline">
                            View Wallet Ledger →
                          </Link>
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--mealo-muted)]">
                      <span>Kitchen Fulfillment Progress</span>
                      <span className="tabular-nums">
                        Step {Math.max(1, getStepIndex(activeOrder.status) + 1)}{' '}
                        of {TRACKING_STEPS.length}
                      </span>
                    </div>

                    {/* Visual Progress Track */}
                    <div className="relative">
                      <div className="hidden sm:block absolute left-4 right-4 top-4 h-1 rounded-full bg-[var(--mealo-border)]">
                        <div
                          className="h-full rounded-full bg-[#2F9E44] transition-all duration-500"
                          style={{
                            width: `${
                              (Math.max(0, getStepIndex(activeOrder.status)) /
                                (TRACKING_STEPS.length - 1)) *
                              100
                            }%`,
                          }}
                        />
                      </div>

                      <div className="grid gap-3 sm:grid-cols-5">
                        {TRACKING_STEPS.map((step, idx) => {
                          const currentIdx = getStepIndex(activeOrder.status);
                          const completed = idx <= currentIdx;
                          const isCurrent = idx === currentIdx;
                          return (
                            <div
                              key={step.status}
                              className="relative flex items-center gap-3 sm:flex-col sm:items-center sm:text-center"
                            >
                              <div
                                className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-colors ${
                                  completed
                                    ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                                    : 'border-[var(--mealo-border)] bg-[var(--mealo-surface)] text-[var(--mealo-muted)]'
                                } ${
                                  isCurrent ? 'ring-4 ring-[#2F9E44]/20' : ''
                                }`}
                              >
                                {completed ? (
                                  <Check className="h-4 w-4" />
                                ) : (
                                  idx + 1
                                )}
                              </div>
                              <div>
                                <p
                                  className={`text-xs font-bold ${
                                    completed
                                      ? 'text-[var(--mealo-charcoal)]'
                                      : 'text-[var(--mealo-muted)]'
                                  }`}
                                >
                                  {step.label}
                                </p>
                                <p className="text-[11px] text-[var(--mealo-muted)]">
                                  {step.sub}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* Timing & Kitchen Queue Info */}
                <div className="grid gap-3 sm:grid-cols-2">
                  {activeOrder.mode === 'ADVANCE' ? (
                    <>
                      <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2F9E44]">
                          <Clock className="h-4 w-4" />
                          <span>Needed By</span>
                        </div>
                        <p className="mt-1 font-heading text-lg font-bold tabular-nums">
                          {formatFullTs(activeOrder.neededByTime)}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FF8A3D]">
                          <ChefHat className="h-4 w-4" />
                          <span>Approval Status</span>
                        </div>
                        <p className="mt-1 font-heading text-lg font-bold">
                          {activeOrder.advanceApprovalStatus === 'APPROVED'
                            ? 'Approved for Kitchen Queue'
                            : activeOrder.advanceApprovalStatus === 'REJECTED'
                              ? 'Rejected'
                              : 'Pending Staff / Admin Review'}
                        </p>
                        {activeOrder.advanceRejectionNote && (
                          <p className="mt-1 text-xs text-[#B91C1C] dark:text-[#F87171]">
                            Note: {activeOrder.advanceRejectionNote}
                          </p>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="rounded-2xl border border-[#2F9E44]/25 bg-[#DCFCE7]/35 p-4 dark:bg-[#22C55E]/10 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#15803D] dark:text-[#86EFAC]">
                            Saved Order ETA
                          </span>
                          {(activeOrder.delayMinutes ?? 0) > 0 && (
                            <Badge variant="danger">
                              +{activeOrder.delayMinutes}m Delayed by Staff
                            </Badge>
                          )}
                        </div>
                        <LiveEtaBadge
                          size="md"
                          label={
                            activeOrder.items.every((i) => i.prepType === 'A') &&
                            !(activeOrder.delayMinutes ?? 0)
                              ? 'Instant'
                              : `${activeOrder.etaMinMinutes ?? 5}–${
                                  activeOrder.etaMaxMinutes ?? 10
                                } min${
                                  activeOrder.readyByTime
                                    ? ` · by ${formatTs(activeOrder.readyByTime)}`
                                    : ''
                                }`
                          }
                        />
                        <p className="text-[11px] text-[var(--mealo-muted)]">
                          ETA is only an estimate; only kitchen staff can mark an order Ready.
                        </p>
                      </div>
                      <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2F9E44]">
                          <PackageCheck className="h-4 w-4" />
                          <span>Queue Mode</span>
                        </div>
                        <p className="mt-1 font-heading text-lg font-bold">
                          Instant FCFS Batch Queue
                        </p>
                        {(activeOrder.delayMinutes ?? 0) > 0 && (
                          <p className="mt-1 text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                            Kitchen updated your pickup time by +{activeOrder.delayMinutes} minutes.
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Per-Item Cancellation Deadlines Policy Card */}
                {activeCancellationEval && !activeCancellationEval.isTerminal && (
                  <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
                        Cancellation Policy &amp; Per-Item Deadlines
                      </span>
                      <Badge
                        variant={
                          activeCancellationEval.canSelfCancel
                            ? 'success'
                            : 'warning'
                        }
                      >
                        {activeCancellationEval.canSelfCancel
                          ? `Self-Cancel Open until ${formatClockMs(
                              activeCancellationEval.effectiveDeadlineMs
                            )}`
                          : 'Admin Approval Required'}
                      </Badge>
                    </div>
                    <p className="text-xs text-[var(--mealo-muted)]">
                      {activeCancellationEval.policySummary}
                    </p>
                    <div className="divide-y divide-[var(--mealo-border)] rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3">
                      {activeCancellationEval.perItemDeadlines.map((d) => (
                        <div
                          key={d.itemId}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                        >
                          <span className="font-semibold">
                            {d.qty}× {d.name}
                          </span>
                          <div className="flex items-center gap-2 tabular-nums">
                            <span className="text-[var(--mealo-muted)]">
                              {activeOrder.mode === 'INSTANT'
                                ? '2-min grace (before Preparing)'
                                : activeOrder.mode === 'ADVANCE'
                                  ? 'Until Staff taps Preparing'
                                  : `Start ${formatClockMs(
                                      d.itemKitchenStartMs
                                    )} − ${d.itemCancelBufferMinutes}m buffer`}
                            </span>
                            <Badge
                              variant={d.isPastDeadline ? 'danger' : 'success'}
                            >
                              {activeOrder.mode === 'ADVANCE'
                                ? activeOrder.status === 'PREPARING' ||
                                  activeOrder.status === 'READY'
                                  ? 'Preparing'
                                  : 'Open'
                                : formatClockMs(d.deadlineMs)}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Itemized Receipt */}
                <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
                    <Receipt className="h-3.5 w-3.5" />
                    <span>Order Items</span>
                  </div>
                  <div className="divide-y divide-[var(--mealo-border)]">
                    {activeOrder.items.map((item) => (
                      <div
                        key={item.itemId}
                        className="flex items-center justify-between py-2 text-sm"
                      >
                        <span>
                          <strong>{item.qty}×</strong> {item.name}
                        </span>
                        <span className="font-semibold tabular-nums">
                          ₹{item.unitPrice * item.qty}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--mealo-border)] pt-2.5">
                    <span className="text-sm font-semibold">Total</span>
                    <span className="font-heading text-lg font-bold text-[#FF8A3D] tabular-nums">
                      ₹{activeOrder.totalAmount}
                    </span>
                  </div>
                </div>

                {/* Student Meal Rating (Completed Orders) */}
                {activeOrder.status === 'PICKED_UP' && (
                  <form
                    onSubmit={handleSaveRating}
                    className="rounded-2xl border border-[#2F9E44]/30 bg-[#2F9E44]/5 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
                        <Star className="h-4 w-4 fill-[#FF8A3D] text-[#FF8A3D]" />
                        <span>
                          {activeOrderRating
                            ? 'Your Meal Rating (Saved)'
                            : 'Rate Your Meal'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((starVal) => (
                          <button
                            key={starVal}
                            type="button"
                            aria-label={`Rate ${starVal} stars`}
                            onClick={() => setRatingStars(starVal)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[#FF8A3D]/15 transition-colors"
                          >
                            <Star
                              className={`h-5 w-5 ${
                                starVal <= ratingStars
                                  ? 'fill-[#FF8A3D] text-[#FF8A3D]'
                                  : 'text-[var(--mealo-muted)]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        value={ratingComment}
                        onChange={(e) => setRatingComment(e.target.value)}
                        placeholder="Quick feedback for the kitchen (optional)..."
                        maxLength={300}
                        className="flex-1 bg-[var(--mealo-surface)]"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={savingRating}
                        className="shrink-0"
                      >
                        {savingRating && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>
                          {activeOrderRating ? 'Update Rating' : 'Submit Rating'}
                        </span>
                      </Button>
                    </div>
                  </form>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Signed QR Code Card + History */}
          <div className="space-y-6 lg:col-span-4">
            <Card className="p-6 text-center">
              <CardHeader className="p-0 pb-3">
                <CardTitle className="text-lg">Signed Pickup QR Pass</CardTitle>
              </CardHeader>
              <CardContent className="p-0 flex flex-col items-center space-y-3">
                <div className="rounded-2xl border border-[var(--mealo-border)] bg-white p-4 shadow-sm">
                  <QRCodeSVG
                    value={activeOrder.qrToken}
                    size={176}
                    level="M"
                    includeMargin={false}
                  />
                </div>
                <div>
                  <p className="font-mono text-xl font-bold tracking-wider text-[#2F9E44]">
                    {activeOrder.tokenNumber}
                  </p>
                  <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                    Show this signed QR pass at the counter when status reaches{' '}
                    <strong>READY</strong>.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="p-5">
              <CardHeader className="p-0 pb-3">
                <CardTitle className="text-base">Recent Orders</CardTitle>
              </CardHeader>
              <CardContent className="p-0 space-y-2">
                {orders.map((ord) => {
                  const selected = ord.id === activeOrder.id;
                  return (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setSelectedOrderId(ord.id)}
                      className={`flex w-full items-center justify-between rounded-xl border p-3 text-left transition-colors ${
                        selected
                          ? 'border-[#2F9E44] bg-[#2F9E44]/10'
                          : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] hover:bg-[#2F9E44]/5'
                      }`}
                    >
                      <div>
                        <p className="font-mono text-sm font-bold">
                          {ord.tokenNumber}
                        </p>
                        <p className="text-[11px] text-[var(--mealo-muted)]">
                          {ord.items.length} items · ₹{ord.totalAmount}
                        </p>
                      </div>
                      <Badge variant={getStatusBadgeVariant(ord.status)}>
                        {ord.status}
                      </Badge>
                    </button>
                  );
                })}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Mandatory-Reason Cancellation / Admin Request Modal */}
      <Dialog
        open={Boolean(cancelModalOrder)}
        onOpenChange={(open) => {
          if (!open && !submittingCancel) {
            setCancelModalOrder(null);
            setCancelReason('');
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-xl">
              {modalEval?.canSelfCancel
                ? `Cancel Order ${cancelModalOrder?.tokenNumber}`
                : `Request Admin Cancellation · ${cancelModalOrder?.tokenNumber}`}
            </DialogTitle>
            <DialogDescription>
              {modalEval?.canSelfCancel
                ? 'Cancelling releases your queue spot immediately and refunds any paid amount straight to your Campus Wallet.'
                : modalEval?.blockingReason}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmCancellationAction} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="cancel-reason-input">
                Mandatory Cancellation Reason
              </Label>
              <Input
                id="cancel-reason-input"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Explain why you need to cancel..."
                maxLength={240}
                required
              />
              <div className="flex flex-wrap gap-1.5">
                {QUICK_CANCEL_REASONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCancelReason(preset)}
                    className="rounded-lg border border-[var(--mealo-border)] bg-[var(--mealo-cream)] px-2.5 py-1 text-[11px] font-medium hover:border-[#2F9E44]"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {cancelModalOrder?.paymentStatus === 'PAID' && (
              <div className="rounded-xl border border-[#2F9E44]/30 bg-[#2F9E44]/10 p-3 text-xs text-[#2F9E44]">
                {modalEval?.canSelfCancel
                  ? `Instant Refund: ₹${cancelModalOrder.totalAmount} will be credited to your Campus Wallet immediately.`
                  : `If Admin approves, ₹${cancelModalOrder.totalAmount} will be refunded to your Campus Wallet.`}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={submittingCancel}
                onClick={() => setCancelModalOrder(null)}
              >
                Keep Order
              </Button>
              <Button
                type="submit"
                variant={modalEval?.canSelfCancel ? 'accent' : 'default'}
                disabled={submittingCancel || cancelReason.trim().length < 3}
              >
                {submittingCancel && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                <span>
                  {modalEval?.canSelfCancel
                    ? 'Confirm Cancel & Refund'
                    : 'Submit Admin Request'}
                </span>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
