'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
  Sparkles,
  Utensils,
  XCircle,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  studentCancelPlacedOrder,
  subscribeStudentOrders,
} from '@/lib/firebase/orderService';
import type { OrderDoc, OrderStatus } from '@/types/firestore';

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

function formatFullTs(ts?: { toDate: () => Date }): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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
  const [loading, setLoading] = useState(true);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    requestedOrderId
  );
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  useEffect(() => {
    if (requestedOrderId) {
      setSelectedOrderId(requestedOrderId);
    }
  }, [requestedOrderId]);

  useEffect(() => {
    const unsubscribe = subscribeStudentOrders(
      uid,
      (rows) => {
        setOrders(rows);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, [uid]);

  const activeOrder = useMemo(() => {
    if (orders.length === 0) return null;
    if (selectedOrderId) {
      const found = orders.find((o) => o.id === selectedOrderId);
      if (found) return found;
    }
    return orders[0];
  }, [orders, selectedOrderId]);

  const handleCancelOrder = async (order: OrderDoc) => {
    setCancellingId(order.id);
    try {
      await studentCancelPlacedOrder({
        order,
        actorUid: uid,
        actorName: studentName,
      });
      toast.success(`Order ${order.tokenNumber} cancelled.`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not cancel order.';
      toast.error('Cancellation failed', { description: msg });
    } finally {
      setCancellingId(null);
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
            Place an Instant or 10-minute Pre-Order meal from the canteen menu to receive your live QR token.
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
                        {activeOrder.mode === 'PRE_ORDER' ? (
                          <>
                            <Clock className="h-3 w-3 text-[#2F9E44]" />
                            <span>Pre-Order Slot</span>
                          </>
                        ) : (
                          <>
                            <Flame className="h-3 w-3 text-[#FF8A3D]" />
                            <span>Instant Order</span>
                          </>
                        )}
                      </Badge>
                      {activeOrder.paymentStatus && (
                        <Badge variant="success">
                          {activeOrder.paymentStatus === 'PAID'
                            ? 'Paid'
                            : '15m Hold Confirmed'}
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

                  {activeOrder.status === 'PLACED' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={cancellingId === activeOrder.id}
                      onClick={() => handleCancelOrder(activeOrder)}
                      className="border-[#EF4444]/40 text-[#B91C1C] hover:bg-[#EF4444]/10 dark:text-[#F87171]"
                    >
                      {cancellingId === activeOrder.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <XCircle className="h-4 w-4" />
                      )}
                      <span>Cancel Order</span>
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardContent className="p-0 space-y-6">
                {/* Cancelled or Expired Alert vs 5-Step Progress Bar */}
                {activeOrder.status === 'CANCELLED' ||
                activeOrder.status === 'EXPIRED' ? (
                  <div className="flex items-start gap-3 rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" />
                    <div>
                      <p className="font-heading font-bold text-[#B91C1C] dark:text-[#F87171]">
                        Order {activeOrder.status}
                      </p>
                      <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                        {activeOrder.cancelReason ||
                          'This order is no longer active in the kitchen queue.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--mealo-muted)]">
                      <span>Kitchen Fulfillment Progress</span>
                      <span className="tabular-nums">
                        Step {Math.max(1, getStepIndex(activeOrder.status) + 1)} of{' '}
                        {TRACKING_STEPS.length}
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

                {/* Timing & Kitchen Start Info */}
                <div className="grid gap-3 sm:grid-cols-2">
                  {activeOrder.mode === 'PRE_ORDER' ? (
                    <>
                      <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2F9E44]">
                          <Clock className="h-4 w-4" />
                          <span>Pickup Slot Window</span>
                        </div>
                        <p className="mt-1 font-heading text-lg font-bold tabular-nums">
                          {formatTs(activeOrder.slotStartTime)} –{' '}
                          {formatTs(activeOrder.slotEndTime)}
                        </p>
                      </div>
                      <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FF8A3D]">
                          <ChefHat className="h-4 w-4" />
                          <span>Kitchen Start Time</span>
                        </div>
                        <p className="mt-1 font-heading text-lg font-bold tabular-nums">
                          {formatTs(activeOrder.kitchenStartTime)}
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FF8A3D]">
                          <Sparkles className="h-4 w-4" />
                          <span>Estimated Ready Range</span>
                        </div>
                        <p className="mt-1 font-heading text-lg font-bold tabular-nums">
                          {activeOrder.etaMinMinutes ?? 5}–
                          {activeOrder.etaMaxMinutes ?? 10} minutes
                        </p>
                      </div>
                      <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2F9E44]">
                          <PackageCheck className="h-4 w-4" />
                          <span>Counter Mode</span>
                        </div>
                        <p className="mt-1 font-heading text-lg font-bold">
                          Instant Pickup Queue
                        </p>
                      </div>
                    </>
                  )}
                </div>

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
    </div>
  );
}
