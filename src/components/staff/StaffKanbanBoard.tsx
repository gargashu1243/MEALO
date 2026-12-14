'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClockPlus,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  Layers,
  Loader2,
  PackageCheck,
  RotateCcw,
  Sparkles,
  Timer,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  buildCombinedBatchTasks,
  formatClockShort,
  getOrderKitchenStartMs,
  getOrderReadyByMs,
  isOrderAwaitingAdvanceApproval,
  sortOrdersFcfs,
  type CombinedBatchTask,
} from '@/lib/domain/kitchen';
import {
  staffApproveAdvanceOrder,
  staffBatchAdvanceOrders,
  staffBatchUndoOrders,
  staffDelayOrder,
  staffRejectAdvanceOrder,
  staffTransitionOrder,
  staffUndoOrderTransition,
  type StaffActor,
} from '@/lib/firebase/kitchenService';
import { getOrderExpiryStatus } from '@/lib/domain/cancellation';
import { expireReadyOrderTransaction } from '@/lib/firebase/walletService';
import type { OrderDoc } from '@/types/firestore';

function getUndoRemainingSeconds(order: OrderDoc, nowMs: number): number {
  if (!order.previousStatus || !order.undoDeadlineAt) return 0;
  return Math.max(
    0,
    Math.ceil((order.undoDeadlineAt.toMillis() - nowMs) / 1000)
  );
}

export function StaffKanbanBoard({
  orders,
  actor,
}: {
  orders: OrderDoc[];
  actor: StaffActor;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyBatchKey, setBusyBatchKey] = useState<string | null>(null);
  const [rejectTargetOrder, setRejectTargetOrder] = useState<OrderDoc | null>(null);
  const [rejectReason, setRejectReason] = useState('Kitchen capacity unavailable for requested time');
  const [recentBatchUndo, setRecentBatchUndo] = useState<{
    label: string;
    orderIds: string[];
    expiresAtMs: number;
  } | null>(null);

  const autoExpiredRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    for (const ord of orders) {
      if (ord.status !== 'READY') continue;
      const expiry = getOrderExpiryStatus(ord, nowMs - 2000);
      if (expiry.isExpiredDue && !autoExpiredRef.current.has(ord.id)) {
        autoExpiredRef.current.add(ord.id);
        void expireReadyOrderTransaction({
          orderId: ord.id,
          actorUid: actor.uid,
          actorName: actor.name,
          actorRole: actor.role,
        })
          .then((expired) => {
            if (expired) {
              toast.warning(`Token ${ord.tokenNumber} expired (20m post-READY).`);
            } else {
              autoExpiredRef.current.delete(ord.id);
            }
          })
          .catch(() => {
            autoExpiredRef.current.delete(ord.id);
          });
      }
    }
  }, [orders, nowMs, actor]);

  const batchTasks = useMemo(() => buildCombinedBatchTasks(orders), [orders]);

  const newOrders = useMemo(
    () =>
      sortOrdersFcfs(
        orders.filter((o) => o.status === 'PLACED' || o.status === 'ACCEPTED')
      ),
    [orders]
  );

  const preparingOrders = useMemo(
    () => sortOrdersFcfs(orders.filter((o) => o.status === 'PREPARING')),
    [orders]
  );

  const readyOrders = useMemo(
    () => sortOrdersFcfs(orders.filter((o) => o.status === 'READY')),
    [orders]
  );

  const recentPickedUpUndoable = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status === 'PICKED_UP' && getUndoRemainingSeconds(o, nowMs) > 0
      ),
    [orders, nowMs]
  );

  const batchUndoSec = recentBatchUndo
    ? Math.max(0, Math.ceil((recentBatchUndo.expiresAtMs - nowMs) / 1000))
    : 0;

  const handleTransition = async (
    order: OrderDoc,
    nextStatus: 'ACCEPTED' | 'PREPARING' | 'READY' | 'PICKED_UP'
  ) => {
    setBusyOrderId(order.id);
    try {
      await staffTransitionOrder({ orderId: order.id, nextStatus, actor });
      toast.success(`Token ${order.tokenNumber} -> ${nextStatus}`, {
        description: '30-second Undo is active.',
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to advance order.';
      toast.error('Order update failed', { description: msg });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleUndo = async (order: OrderDoc) => {
    setBusyOrderId(order.id);
    try {
      await staffUndoOrderTransition({ orderId: order.id, actor });
      toast.info(`Undid Token ${order.tokenNumber} back to ${order.previousStatus}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to undo transition.';
      toast.error('Undo failed', { description: msg });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDelay = async (order: OrderDoc, addMinutes: 5 | 10) => {
    setBusyOrderId(order.id);
    try {
      await staffDelayOrder({ orderId: order.id, addMinutes, actor });
      toast.warning(
        `Token ${order.tokenNumber} delayed +${addMinutes} min. Ready-by ETA updated.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delay order.';
      toast.error('Delay update failed', { description: msg });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCombinedBatchAction = async (
    task: CombinedBatchTask,
    action: 'ACCEPT_ALL' | 'START_PREPARING'
  ) => {
    const targetIds =
      action === 'ACCEPT_ALL' ? task.placedOrderIds : task.acceptedOrderIds;
    const targetOrders = orders.filter((o) => targetIds.includes(o.id));
    if (targetOrders.length === 0) return;

    setBusyBatchKey(`${task.key}:${action}`);
    try {
      const nextStatus = action === 'ACCEPT_ALL' ? 'ACCEPTED' : 'PREPARING';
      const updatedIds = await staffBatchAdvanceOrders({
        orders: targetOrders,
        nextStatus,
        actor,
        batchSummary: `${task.totalQty} ${task.itemName}`,
      });
      if (updatedIds.length > 0) {
        setRecentBatchUndo({
          label: `${
            action === 'ACCEPT_ALL' ? 'Accepted' : 'Started'
          } ${task.totalQty} ${task.itemName} (${updatedIds.length} orders)`,
          orderIds: updatedIds,
          expiresAtMs: Date.now() + 29_000,
        });
        toast.success(
          `${
            action === 'ACCEPT_ALL' ? 'Accepted' : 'Started'
          } ${updatedIds.length} linked orders in one tap.`
        );
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Batch transition failed.';
      toast.error('Batch update failed', { description: msg });
    } finally {
      setBusyBatchKey(null);
    }
  };

  const handleBatchUndo = async () => {
    if (!recentBatchUndo) return;
    setBusyBatchKey('UNDO_BATCH');
    try {
      await staffBatchUndoOrders({
        orderIds: recentBatchUndo.orderIds,
        actor,
      });
      toast.info(`Undid batch: ${recentBatchUndo.label}`);
      setRecentBatchUndo(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not undo batch.';
      toast.error('Batch undo failed', { description: msg });
    } finally {
      setBusyBatchKey(null);
    }
  };

  const handleApproveAdvance = async (order: OrderDoc) => {
    setBusyOrderId(order.id);
    try {
      await staffApproveAdvanceOrder({ orderId: order.id, actor });
      toast.success(`Advance Order ${order.tokenNumber} Approved`, {
        description: 'Added to active FCFS kitchen batch queue.',
      });
    } catch (err) {
      toast.error('Approval failed', {
        description: err instanceof Error ? err.message : 'Unable to approve advance order.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRejectAdvanceConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTargetOrder) return;
    setBusyOrderId(rejectTargetOrder.id);
    try {
      const res = await staffRejectAdvanceOrder({
        orderId: rejectTargetOrder.id,
        reason: rejectReason,
        actor,
      });
      toast.info(`Advance Order ${rejectTargetOrder.tokenNumber} Rejected`, {
        description:
          res.refundedAmount > 0
            ? `₹${res.refundedAmount} refunded to student Campus Wallet.`
            : 'Order cancelled and student notified.',
      });
      setRejectTargetOrder(null);
    } catch (err) {
      toast.error('Rejection failed', {
        description: err instanceof Error ? err.message : 'Unable to reject advance order.',
      });
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Recent Handed Over 30s Undo Banner */}
      {recentPickedUpUndoable.length > 0 && (
        <Card className="border-[#FF8A3D] bg-[#FF8A3D]/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Timer className="h-5 w-5 text-[#FF8A3D]" />
              <span>Recently Handed Over (30s Undo available):</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {recentPickedUpUndoable.map((ord) => {
                const sec = getUndoRemainingSeconds(ord, nowMs);
                return (
                  <Button
                    key={ord.id}
                    type="button"
                    size="staff"
                    variant="outline"
                    disabled={busyOrderId === ord.id}
                    onClick={() => handleUndo(ord)}
                  >
                    <RotateCcw className="h-4 w-4 text-[#FF8A3D]" />
                    <span>
                      Undo {ord.tokenNumber} ({sec}s)
                    </span>
                  </Button>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* Combined Batch Tasks Strip */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
              <Layers className="h-4 w-4" />
              <span>Combined Kitchen Batch Tasks</span>
            </div>
            <h2 className="mt-1 font-heading text-xl font-bold">
              One-Tap Batch Preparation ({batchTasks.length})
            </h2>
          </div>

          {recentBatchUndo && batchUndoSec > 0 && (
            <Button
              type="button"
              size="staff"
              variant="outline"
              disabled={busyBatchKey === 'UNDO_BATCH'}
              onClick={handleBatchUndo}
              className="border-[#FF8A3D]"
            >
              <RotateCcw className="h-4 w-4 text-[#FF8A3D]" />
              <span>Undo Batch ({batchUndoSec}s)</span>
            </Button>
          )}
        </div>

        {batchTasks.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--mealo-border)] p-4 text-sm text-[var(--mealo-muted)]">
            No pending batch tasks right now. Incoming New &amp; Accepted dishes auto-group here across the first-come-first-served queue.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {batchTasks.map((task) => {
              const startClock = formatClockShort(task.targetStartMs);
              const readyClock = formatClockShort(task.readyByMs);
              const acceptBusy = busyBatchKey === `${task.key}:ACCEPT_ALL`;
              const startBusy = busyBatchKey === `${task.key}:START_PREPARING`;
              return (
                <div
                  key={task.key}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant={
                          task.mode === 'ADVANCE' || task.mode === 'PRE_ORDER'
                            ? 'info'
                            : 'warning'
                        }
                      >
                        {task.bucketLabel}
                      </Badge>
                      <span className="text-xs font-semibold text-[var(--mealo-muted)] tabular-nums">
                        Ready {readyClock}
                      </span>
                    </div>
                    <p className="font-heading text-lg font-bold text-[var(--mealo-charcoal)]">
                      Start {task.totalQty} {task.itemName} at {startClock}
                    </p>
                    <p className="text-xs text-[var(--mealo-muted)]">
                      {task.linkedOrders.length} linked{' '}
                      {task.linkedOrders.length === 1 ? 'order' : 'orders'}:{' '}
                      <span className="font-mono">
                        {task.linkedOrders
                          .map((l) => `${l.tokenNumber}(${l.qty})`)
                          .join(', ')}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {task.placedOrderIds.length > 0 && (
                      <Button
                        type="button"
                        size="staff"
                        variant="outline"
                        className="flex-1"
                        disabled={acceptBusy || startBusy}
                        onClick={() =>
                          handleCombinedBatchAction(task, 'ACCEPT_ALL')
                        }
                      >
                        {acceptBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 text-[#2F9E44]" />
                        )}
                        <span>Accept ({task.placedOrderIds.length})</span>
                      </Button>
                    )}

                    {task.acceptedOrderIds.length > 0 && (
                      <Button
                        type="button"
                        size="staff"
                        variant="accent"
                        className="flex-1"
                        disabled={acceptBusy || startBusy}
                        onClick={() =>
                          handleCombinedBatchAction(task, 'START_PREPARING')
                        }
                      >
                        {startBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Flame className="h-4 w-4" />
                        )}
                        <span>
                          Start Batch ({task.acceptedOrderIds.length})
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* 0 Orders Empty State */}
      {orders.length === 0 && (
        <Card className="border-dashed p-8 text-center">
          <p className="font-heading text-lg font-bold">0 orders · No orders yet</p>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Incoming student and walk-in orders will appear in the live kitchen queue automatically.
          </p>
        </Card>
      )}

      {/* 3-Column Live Kanban Board (Sorted Earliest Ready-By First) */}
      <div className="grid gap-5 lg:grid-cols-3">
        {(
          [
            {
              key: 'NEW',
              title: 'New Orders',
              subtitle: 'PLACED & ACCEPTED · First-come-first-served',
              badgeVariant: 'warning' as const,
              list: newOrders,
            },
            {
              key: 'PREPARING',
              title: 'Preparing',
              subtitle: 'Active cooking batches',
              badgeVariant: 'info' as const,
              list: preparingOrders,
            },
            {
              key: 'READY',
              title: 'Ready for Pickup',
              subtitle: 'Tap Handed Over or scan QR',
              badgeVariant: 'success' as const,
              list: readyOrders,
            },
          ] as const
        ).map((col) => (
          <div
            key={col.key}
            className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-4 mealo-card-shadow"
          >
            <div className="flex items-center justify-between border-b border-[var(--mealo-border)] pb-3">
              <div>
                <h3 className="font-heading text-lg font-bold">{col.title}</h3>
                <p className="text-xs text-[var(--mealo-muted)]">
                  {col.subtitle}
                </p>
              </div>
              <Badge variant={col.badgeVariant} className="text-sm tabular-nums">
                {col.list.length}
              </Badge>
            </div>

            {col.list.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--mealo-border)] p-6 text-center text-sm text-[var(--mealo-muted)]">
                No orders in {col.title}.
              </div>
            ) : (
              <div className="space-y-3">
                {col.list.map((order) => {
                  const awaitingAdvance = isOrderAwaitingAdvanceApproval(order);
                  const readyByMs = getOrderReadyByMs(order);
                  const kitchenStartMs = getOrderKitchenStartMs(order);
                  const undoSec = getUndoRemainingSeconds(order, nowMs);
                  const isBusy = busyOrderId === order.id;
                  const isOverdue =
                    !awaitingAdvance && order.status !== 'READY' && readyByMs < nowMs;
                  const neededByFormatted = order.neededByTime?.toDate
                    ? order.neededByTime.toDate().toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : null;

                  return (
                    <Card
                      key={order.id}
                      className={`p-4 space-y-3 border ${
                        awaitingAdvance
                          ? 'border-[#F59E0B]/70 bg-[#F59E0B]/5'
                          : isOverdue
                            ? 'border-[#EF4444]/60 bg-[#EF4444]/5'
                            : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-base font-bold text-[#2F9E44]">
                              {order.tokenNumber}
                            </span>
                            {order.orderChannel === 'WALK_IN' ? (
                              <Badge variant="info">
                                Walk-in · {order.paymentMethod ?? 'CASH'}
                              </Badge>
                            ) : (
                              <Badge
                                variant={order.mode === 'ADVANCE' ? 'warning' : 'neutral'}
                              >
                                {order.mode === 'ADVANCE'
                                  ? 'Advance Needed-by'
                                  : order.mode === 'PRE_ORDER'
                                    ? 'Advance (Legacy)'
                                    : 'Instant FCFS'}
                              </Badge>
                            )}
                            {awaitingAdvance && (
                              <Badge variant="warning">Needs Approval</Badge>
                            )}
                            {(order.delayMinutes ?? 0) > 0 && (
                              <Badge variant="danger">
                                +{order.delayMinutes}m Delayed
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs font-medium text-[var(--mealo-muted)]">
                            {order.studentName} · ₹{order.totalAmount}
                          </p>
                        </div>

                        <div className="text-right tabular-nums">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-bold ${
                              isOverdue
                                ? 'text-[#B91C1C] dark:text-[#F87171]'
                                : 'text-[var(--mealo-charcoal)]'
                            }`}
                          >
                            <Clock className="h-3.5 w-3.5 text-[#FF8A3D]" />
                            <span>
                              {order.mode === 'ADVANCE' && neededByFormatted
                                ? `Need ${neededByFormatted}`
                                : `Ready ${formatClockShort(readyByMs)}`}
                            </span>
                          </span>
                          {order.status === 'READY' && (
                            <p className="text-[11px] font-semibold text-[#B45309] dark:text-[#FBBF24]">
                              Expires in{' '}
                              {Math.ceil(
                                getOrderExpiryStatus(order, nowMs).remainingMs /
                                  60000
                              )}
                              m
                            </p>
                          )}
                          {order.mode === 'PRE_ORDER' && (
                            <p className="text-[11px] text-[var(--mealo-muted)]">
                              Start {formatClockShort(kitchenStartMs)}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Order Items */}
                      <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-2.5 space-y-1">
                        {order.items.map((item) => (
                          <div
                            key={item.itemId}
                            className="flex items-center justify-between text-sm font-semibold"
                          >
                            <span>
                              <span className="text-[#FF8A3D]">{item.qty}×</span>{' '}
                              {item.name}
                            </span>
                            <span className="text-xs text-[var(--mealo-muted)]">
                              Type {item.prepType}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Big Tablet Tap Action Buttons */}
                      <div className="space-y-2">
                        {awaitingAdvance ? (
                          <div className="grid grid-cols-2 gap-2">
                            <Button
                              type="button"
                              size="staff"
                              disabled={isBusy}
                              onClick={() => handleApproveAdvance(order)}
                            >
                              {isBusy ? (
                                <Loader2 className="h-5 w-5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-5 w-5" />
                              )}
                              <span>Approve</span>
                            </Button>
                            <Button
                              type="button"
                              size="staff"
                              variant="destructive"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectReason(
                                  'Requested time cannot be accommodated right now'
                                );
                                setRejectTargetOrder(order);
                              }}
                            >
                              <XCircle className="h-5 w-5" />
                              <span>Reject</span>
                            </Button>
                          </div>
                        ) : (
                          order.status === 'PLACED' && (
                            <Button
                              type="button"
                              size="staff"
                              className="w-full"
                              disabled={isBusy}
                              onClick={() => handleTransition(order, 'ACCEPTED')}
                            >
                              {isBusy ? (
                                <Loader2 className="h-5 w-5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-5 w-5" />
                              )}
                              <span>Accept</span>
                            </Button>
                          )
                        )}

                        {order.status === 'ACCEPTED' && (
                          <Button
                            type="button"
                            size="staff"
                            variant="accent"
                            className="w-full"
                            disabled={isBusy}
                            onClick={() => handleTransition(order, 'PREPARING')}
                          >
                            {isBusy ? (
                              <Loader2 className="h-5 w-5 animate-spin" />
                            ) : (
                              <ChefHat className="h-5 w-5" />
                            )}
                            <span>Preparing</span>
                          </Button>
                        )}

                        {order.status === 'PREPARING' && (
                          <Button
                            type="button"
                            size="staff"
                            className="w-full"
                            disabled={isBusy}
                            onClick={() => handleTransition(order, 'READY')}
                          >
                            {isBusy ? (
                              <Loader2 className="h-5 w-5 animate-spin" />
                            ) : (
                              <Sparkles className="h-5 w-5" />
                            )}
                            <span>Ready</span>
                          </Button>
                        )}

                        {order.status === 'READY' && (
                          <Button
                            type="button"
                            size="staff"
                            variant="accent"
                            className="w-full"
                            disabled={isBusy}
                            onClick={() => handleTransition(order, 'PICKED_UP')}
                          >
                            {isBusy ? (
                              <Loader2 className="h-5 w-5 animate-spin" />
                            ) : (
                              <PackageCheck className="h-5 w-5" />
                            )}
                            <span>Handed Over</span>
                          </Button>
                        )}

                        {/* Delay (+5 / +10 min) & 30-second Undo row */}
                        <div className="flex flex-wrap items-center gap-2">
                          {['PLACED', 'ACCEPTED', 'PREPARING'].includes(
                            order.status
                          ) &&
                            !awaitingAdvance && (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="min-h-[44px] flex-1"
                                  disabled={isBusy}
                                  onClick={() => handleDelay(order, 5)}
                                >
                                  <AlarmClockPlus className="h-4 w-4 text-[#FF8A3D]" />
                                  <span>+5 min</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="min-h-[44px] flex-1"
                                  disabled={isBusy}
                                  onClick={() => handleDelay(order, 10)}
                                >
                                  <AlarmClockPlus className="h-4 w-4 text-[#EF4444]" />
                                  <span>+10 min</span>
                                </Button>
                              </>
                            )}

                          {undoSec > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="min-h-[44px] flex-1 border-[#FF8A3D] text-[#B45309] dark:text-[#FBBF24]"
                              disabled={isBusy}
                              onClick={() => handleUndo(order)}
                            >
                              <RotateCcw className="h-4 w-4" />
                              <span>Undo ({undoSec}s)</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Reject Advance Order Modal */}
      <Dialog
        open={Boolean(rejectTargetOrder)}
        onOpenChange={(open) => {
          if (!open && !busyOrderId) setRejectTargetOrder(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Reject Advance Order · {rejectTargetOrder?.tokenNumber}
            </DialogTitle>
            <DialogDescription>
              Rejecting cancels this advance order and immediately refunds any paid amount to the student&apos;s Campus Wallet.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRejectAdvanceConfirm} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reject-advance-reason">Reason for Student</Label>
              <Input
                id="reject-advance-reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                minLength={3}
                maxLength={240}
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={Boolean(busyOrderId)}
                onClick={() => setRejectTargetOrder(null)}
              >
                Keep Pending
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={Boolean(busyOrderId) || rejectReason.trim().length < 3}
              >
                {busyOrderId === rejectTargetOrder?.id && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                <span>Reject &amp; Refund</span>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
