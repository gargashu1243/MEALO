'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { isOrderAwaitingAdvanceApproval } from '@/lib/domain/kitchen';
import {
  adminEmergencyBulkCancelRefund,
  adminManualOverrideOrder,
} from '@/lib/firebase/adminOpsService';
import {
  staffApproveAdvanceOrder,
  staffRejectAdvanceOrder,
} from '@/lib/firebase/kitchenService';
import type {
  CanteenSettingsDoc,
  OrderDoc,
  OrderMode,
  OrderStatus,
} from '@/types/firestore';

type StatusFilter = 'ACTIVE' | 'ALL' | OrderStatus;
type ModeFilter = 'ALL' | OrderMode;
type BulkScope = 'ALL_ACTIVE' | 'INSTANT_ONLY' | 'ADVANCE_ONLY' | 'SHIFT_1' | 'SHIFT_2';

const FLOW_STAGES: Array<{ key: OrderStatus; label: string }> = [
  { key: 'PLACED', label: 'Placed' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'PREPARING', label: 'Preparing' },
  { key: 'READY', label: 'Ready' },
  { key: 'PICKED_UP', label: 'Picked Up' },
];

function formatClock(ts?: { toDate: () => Date }): string {
  if (!ts?.toDate) return '—';
  return ts.toDate().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDateTime(ts?: { toDate: () => Date }): string {
  if (!ts?.toDate) return '—';
  return ts.toDate().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusBadgeVariant(
  status: OrderStatus
): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'READY':
    case 'PICKED_UP':
      return 'success';
    case 'PREPARING':
    case 'ACCEPTED':
      return 'warning';
    case 'PLACED':
      return 'info';
    case 'CANCELLED':
    case 'EXPIRED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function AdminLiveOrdersPanel({
  orders,
  loading,
  settings,
  adminUid,
  adminName,
}: {
  orders: OrderDoc[];
  loading: boolean;
  settings: CanteenSettingsDoc | null;
  adminUid: string;
  adminName: string;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ACTIVE');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('ALL');

  // Single-order manual override modal state
  const [overrideOrder, setOverrideOrder] = useState<OrderDoc | null>(null);
  const [overrideAction, setOverrideAction] = useState<
    'FORCE_READY' | 'FORCE_CANCEL_REFUND'
  >('FORCE_READY');
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideRefundPct, setOverrideRefundPct] = useState<number>(
    settings?.refundPercent ?? 100
  );
  const [overrideBusy, setOverrideBusy] = useState(false);

  // Emergency bulk cancel/refund modal state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkScope, setBulkScope] = useState<BulkScope>('ALL_ACTIVE');
  const [bulkRefundPct, setBulkRefundPct] = useState<number>(100);
  const [bulkReason, setBulkReason] = useState(
    'Kitchen equipment outage / emergency counter halt'
  );
  const [bulkPauseOrders, setBulkPauseOrders] = useState(true);
  const [bulkAnnouncement, setBulkAnnouncement] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Advance-only approval / rejection modal state
  const [advanceActionBusyId, setAdvanceActionBusyId] = useState<string | null>(null);
  const [rejectAdvanceOrder, setRejectAdvanceOrder] = useState<OrderDoc | null>(null);
  const [rejectAdvanceReason, setRejectAdvanceReason] = useState(
    'Requested time cannot be fulfilled right now'
  );

  const stageCounts = useMemo(() => {
    const counts: Record<OrderStatus, number> = {
      PLACED: 0,
      ACCEPTED: 0,
      PREPARING: 0,
      READY: 0,
      PICKED_UP: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    };
    for (const o of orders) {
      counts[o.status] = (counts[o.status] ?? 0) + 1;
    }
    return counts;
  }, [orders]);

  const activeOrders = useMemo(
    () =>
      orders.filter((o) =>
        ['PLACED', 'ACCEPTED', 'PREPARING', 'READY'].includes(o.status)
      ),
    [orders]
  );

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter === 'ACTIVE') {
        if (!['PLACED', 'ACCEPTED', 'PREPARING', 'READY'].includes(o.status)) {
          return false;
        }
      } else if (statusFilter !== 'ALL' && o.status !== statusFilter) {
        return false;
      }

      if (modeFilter !== 'ALL' && o.mode !== modeFilter) {
        return false;
      }

      if (!q) return true;
      const itemsText = o.items.map((i) => i.name.toLowerCase()).join(' ');
      return (
        o.tokenNumber.toLowerCase().includes(q) ||
        o.studentName.toLowerCase().includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [orders, statusFilter, modeFilter, searchQuery]);

  const bulkTargetOrders = useMemo(() => {
    return activeOrders.filter((o) => {
      if (bulkScope === 'INSTANT_ONLY') return o.mode === 'INSTANT';
      if (bulkScope === 'ADVANCE_ONLY') {
        return o.mode === 'ADVANCE' || o.mode === 'PRE_ORDER';
      }
      if (bulkScope === 'SHIFT_1') return (o.shift ?? 1) === 1;
      if (bulkScope === 'SHIFT_2') return o.shift === 2;
      return true;
    });
  }, [activeOrders, bulkScope]);

  const openOverrideDialog = (
    order: OrderDoc,
    action: 'FORCE_READY' | 'FORCE_CANCEL_REFUND'
  ) => {
    setOverrideOrder(order);
    setOverrideAction(action);
    setOverrideRefundPct(settings?.refundPercent ?? 100);
    setOverrideReason(
      action === 'FORCE_READY'
        ? 'Counter expedited by Admin override'
        : 'Admin manual cancellation and wallet refund'
    );
  };

  const handleConfirmOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideOrder) return;
    setOverrideBusy(true);
    try {
      const res = await adminManualOverrideOrder({
        orderId: overrideOrder.id,
        action: overrideAction,
        reason: overrideReason,
        refundPercent: overrideRefundPct,
        readyExpiryMinutes: settings?.readyExpiryMinutes ?? 20,
        adminUid,
        adminName,
      });
      if (overrideAction === 'FORCE_READY') {
        toast.success(`Token ${res.tokenNumber} marked READY`, {
          description: 'Counter display and student notification synced.',
        });
      } else {
        toast.success(`Token ${res.tokenNumber} cancelled`, {
          description:
            res.refundedAmount > 0
              ? `₹${res.refundedAmount} credited to student Campus Wallet.`
              : 'Order cancelled and queue released cleanly.',
        });
      }
      setOverrideOrder(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to complete override'
      );
    } finally {
      setOverrideBusy(false);
    }
  };

  const handleApproveAdvance = async (order: OrderDoc) => {
    setAdvanceActionBusyId(order.id);
    try {
      await staffApproveAdvanceOrder({
        orderId: order.id,
        actor: { uid: adminUid, name: adminName, role: 'admin' },
      });
      toast.success(`Advance Order ${order.tokenNumber} Approved`, {
        description: 'Added to active FCFS kitchen batch queue.',
      });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to approve advance order'
      );
    } finally {
      setAdvanceActionBusyId(null);
    }
  };

  const handleConfirmRejectAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectAdvanceOrder) return;
    setAdvanceActionBusyId(rejectAdvanceOrder.id);
    try {
      const res = await staffRejectAdvanceOrder({
        orderId: rejectAdvanceOrder.id,
        reason: rejectAdvanceReason,
        actor: { uid: adminUid, name: adminName, role: 'admin' },
      });
      toast.info(`Advance Order ${rejectAdvanceOrder.tokenNumber} Rejected`, {
        description:
          res.refundedAmount > 0
            ? `₹${res.refundedAmount} refunded to student Campus Wallet.`
            : 'Order cancelled cleanly.',
      });
      setRejectAdvanceOrder(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to reject advance order'
      );
    } finally {
      setAdvanceActionBusyId(null);
    }
  };

  const handleConfirmBulkCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkTargetOrders.length === 0) {
      toast.error('No active orders match the selected emergency scope.');
      return;
    }
    setBulkBusy(true);
    try {
      const res = await adminEmergencyBulkCancelRefund({
        orders: bulkTargetOrders,
        reason: bulkReason,
        refundPercent: bulkRefundPct,
        pauseOrders: bulkPauseOrders,
        publishAnnouncement: bulkAnnouncement,
        adminUid,
        adminName,
      });
      toast.success(
        `Emergency bulk cancel completed: ${res.processedCount} order(s)`,
        {
          description: `Total ₹${res.totalRefunded} refunded to student wallets${
            res.failedCount > 0 ? ` (${res.failedCount} skipped)` : ''
          }.`,
        }
      );
      setBulkOpen(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Emergency bulk cancel failed'
      );
    } finally {
      setBulkBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-96 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Live Flow Pipeline */}
      <Card className="p-5">
        <CardHeader className="p-0 pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-lg">
                Live Kitchen Order Flow &amp; Overrides
              </CardTitle>
              <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                Real-time pipeline across all instant &amp; advance Needed-by tokens ·{' '}
                <span className="tabular-nums font-semibold text-[var(--mealo-charcoal)]">
                  {activeOrders.length} active
                </span>{' '}
                ·{' '}
                <span className="tabular-nums">
                  {stageCounts.CANCELLED + stageCounts.EXPIRED} cancelled/expired
                </span>
              </p>
            </div>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setBulkScope('ALL_ACTIVE');
                setBulkRefundPct(settings?.refundPercent ?? 100);
                setBulkOpen(true);
              }}
              disabled={activeOrders.length === 0}
            >
              <AlertOctagon className="h-4 w-4" />
              <span>Emergency Bulk Cancel / Refund</span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {FLOW_STAGES.map((stage, idx) => (
              <div
                key={stage.key}
                className="relative flex flex-col justify-between rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--mealo-muted)]">
                  <span>{stage.label}</span>
                  {idx < FLOW_STAGES.length - 1 && (
                    <ArrowRight className="hidden h-3.5 w-3.5 text-[var(--mealo-muted)]/60 sm:block" />
                  )}
                </div>
                <p className="mt-2 font-heading text-2xl font-bold tabular-nums text-[var(--mealo-charcoal)]">
                  {stageCounts[stage.key]}
                </p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Filters & Order List */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['ACTIVE', `Active (${activeOrders.length})`],
                ['ALL', `All (${orders.length})`],
                ['PLACED', `Placed (${stageCounts.PLACED})`],
                ['PREPARING', `Preparing (${stageCounts.PREPARING})`],
                ['READY', `Ready (${stageCounts.READY})`],
                ['CANCELLED', `Cancelled (${stageCounts.CANCELLED})`],
              ] as Array<[StatusFilter, string]>
            ).map(([key, label]) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={statusFilter === key ? 'default' : 'outline'}
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-1">
              {(['ALL', 'INSTANT', 'ADVANCE', 'PRE_ORDER'] as ModeFilter[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModeFilter(m)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    modeFilter === m
                      ? 'bg-[var(--mealo-surface)] text-[var(--mealo-charcoal)] shadow-sm'
                      : 'text-[var(--mealo-muted)] hover:text-[var(--mealo-charcoal)]'
                  }`}
                >
                  {m === 'ALL'
                    ? 'All Modes'
                    : m === 'INSTANT'
                      ? 'Instant'
                      : m === 'ADVANCE'
                        ? 'Advance'
                        : 'Legacy'}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Token, student, dish..."
                className="pl-9"
              />
            </div>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--mealo-border)] py-12 text-center">
            <SlidersHorizontal className="mx-auto h-8 w-8 text-[var(--mealo-muted)]" />
            <p className="mt-2 text-sm font-semibold">
              {orders.length === 0 ? '0 orders · No orders yet' : 'No matching orders'}
            </p>
            <p className="mt-1 text-xs text-[var(--mealo-muted)]">
              {orders.length === 0
                ? 'Incoming student and walk-in orders will appear here in real time.'
                : 'Adjust the status filter or search query to inspect kitchen orders.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredOrders.map((order) => {
              const isTerminal = ['CANCELLED', 'EXPIRED', 'PICKED_UP'].includes(
                order.status
              );
              const awaitingAdvance = isOrderAwaitingAdvanceApproval(order);
              const advBusy = advanceActionBusyId === order.id;
              const itemsText = order.items
                .map((i) => `${i.qty}× ${i.name}`)
                .join(', ');

              return (
                <div
                  key={order.id}
                  className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-bold text-[#2F9E44] tabular-nums">
                        {order.tokenNumber}
                      </span>
                      <Badge variant={getStatusBadgeVariant(order.status)}>
                        {order.status}
                      </Badge>
                      {awaitingAdvance && (
                        <Badge variant="warning">Needs Advance Approval</Badge>
                      )}
                      <span className="text-sm font-semibold text-[var(--mealo-charcoal)]">
                        {order.studentName}
                      </span>
                      <span className="text-xs text-[var(--mealo-muted)] tabular-nums">
                        ·{' '}
                        {order.mode === 'ADVANCE'
                          ? 'Advance'
                          : order.mode === 'PRE_ORDER'
                            ? 'Advance (Legacy)'
                            : 'Instant'}
                        {order.neededByTime
                          ? ` (Needed by ${formatDateTime(order.neededByTime)})`
                          : order.slotStartTime
                            ? ` (${formatClock(order.slotStartTime)})`
                            : order.etaMinMinutes
                              ? ` (${order.etaMinMinutes}-${order.etaMaxMinutes ?? order.etaMinMinutes}m ETA)`
                              : ''}
                        {order.orderChannel === 'WALK_IN' ? ' · Walk-In' : ''}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--mealo-charcoal)]">
                      {itemsText}
                    </p>
                    <p className="text-[11px] text-[var(--mealo-muted)] tabular-nums">
                      Placed {formatDateTime(order.createdAt)} · ₹
                      {order.totalAmount} ·{' '}
                      {(order.paymentMethod ?? 'CAMPUS_WALLET').replace('_', ' ')}{' '}
                      ({order.paymentStatus ?? 'PAID'})
                      {order.cancelReason ? ` · Reason: ${order.cancelReason}` : ''}
                    </p>
                  </div>

                  {!isTerminal && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {awaitingAdvance ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={advBusy}
                            onClick={() => handleApproveAdvance(order)}
                          >
                            {advBusy ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4" />
                            )}
                            <span>Approve Advance</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={advBusy}
                            className="border-[#EF4444]/40 text-[#B91C1C] dark:text-[#F87171]"
                            onClick={() => {
                              setRejectAdvanceReason(
                                'Requested time cannot be fulfilled right now'
                              );
                              setRejectAdvanceOrder(order);
                            }}
                          >
                            <XCircle className="h-4 w-4" />
                            <span>Reject &amp; Refund</span>
                          </Button>
                        </>
                      ) : (
                        order.status !== 'READY' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openOverrideDialog(order, 'FORCE_READY')}
                          >
                            <CheckCircle2 className="h-4 w-4 text-[#2F9E44]" />
                            <span>Force Ready</span>
                          </Button>
                        )
                      )}
                      {!awaitingAdvance && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-[#EF4444]/40 text-[#B91C1C] dark:text-[#F87171]"
                          onClick={() =>
                            openOverrideDialog(order, 'FORCE_CANCEL_REFUND')
                          }
                        >
                          <XCircle className="h-4 w-4" />
                          <span>Cancel &amp; Refund</span>
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Single Order Manual Override Dialog */}
      <Dialog
        open={Boolean(overrideOrder)}
        onOpenChange={(open) => {
          if (!open && !overrideBusy) setOverrideOrder(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {overrideAction === 'FORCE_READY'
                ? `Manual Override: Force READY (${overrideOrder?.tokenNumber})`
                : `Manual Override: Cancel & Refund (${overrideOrder?.tokenNumber})`}
            </DialogTitle>
            <DialogDescription>
              {overrideAction === 'FORCE_READY'
                ? 'Immediately marks the order READY, syncs the live counter /display board, and alerts the student.'
                : 'Cancels the order safely, releases queue load, writes an audit entry, and credits the student Campus Wallet.'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmOverride} className="space-y-4">
            {overrideAction === 'FORCE_CANCEL_REFUND' && (
              <div className="space-y-1.5">
                <Label htmlFor="override-refund-pct">
                  Refund Percentage (% of ₹{overrideOrder?.totalAmount ?? 0})
                </Label>
                <Input
                  id="override-refund-pct"
                  type="number"
                  min={0}
                  max={100}
                  value={overrideRefundPct}
                  onChange={(e) =>
                    setOverrideRefundPct(
                      Math.max(0, Math.min(100, Number(e.target.value) || 0))
                    )
                  }
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="override-reason">Mandatory Audit Reason</Label>
              <Input
                id="override-reason"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                minLength={3}
                maxLength={240}
                required
              />
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={overrideBusy}
                onClick={() => setOverrideOrder(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={
                  overrideAction === 'FORCE_CANCEL_REFUND'
                    ? 'destructive'
                    : 'default'
                }
                disabled={overrideBusy}
              >
                {overrideBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {overrideAction === 'FORCE_READY'
                    ? 'Confirm Force Ready'
                    : 'Confirm Cancel & Refund'}
                </span>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Emergency Bulk Cancel & Refund Dialog */}
      <Dialog
        open={bulkOpen}
        onOpenChange={(open) => {
          if (!open && !bulkBusy) setBulkOpen(false);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#B91C1C] dark:text-[#F87171]">
              <ShieldAlert className="h-5 w-5" />
              <span>Emergency Bulk Cancel &amp; Wallet Refund</span>
            </DialogTitle>
            <DialogDescription>
              Cancel all matching active orders atomically, release kitchen queue load, and issue instant Campus Wallet refunds.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmBulkCancel} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="bulk-scope">Target Order Scope</Label>
              <select
                id="bulk-scope"
                value={bulkScope}
                onChange={(e) => setBulkScope(e.target.value as BulkScope)}
                className="h-10 w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
              >
                <option value="ALL_ACTIVE">
                  All Active Orders ({activeOrders.length})
                </option>
                <option value="INSTANT_ONLY">Instant Counter Orders Only</option>
                <option value="ADVANCE_ONLY">Advance Needed-by Orders Only</option>
                <option value="SHIFT_1">Shift 1 Active Orders Only</option>
                <option value="SHIFT_2">Shift 2 Active Orders Only</option>
              </select>
            </div>

            <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/8 p-3 text-xs">
              <strong className="tabular-nums">
                {bulkTargetOrders.length} active order(s)
              </strong>{' '}
              will be cancelled in this batch. Estimated max wallet payout:{' '}
              <strong className="tabular-nums">
                ₹
                {Math.round(
                  bulkTargetOrders
                    .filter((o) => o.paymentStatus === 'PAID')
                    .reduce(
                      (s, o) => s + (o.totalAmount * bulkRefundPct) / 100,
                      0
                    ) * 100
                ) / 100}
              </strong>
              .
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-refund-pct">Refund Percentage (%)</Label>
              <Input
                id="bulk-refund-pct"
                type="number"
                min={0}
                max={100}
                value={bulkRefundPct}
                onChange={(e) =>
                  setBulkRefundPct(
                    Math.max(0, Math.min(100, Number(e.target.value) || 0))
                  )
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bulk-reason">Emergency Reason</Label>
              <Input
                id="bulk-reason"
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value)}
                minLength={3}
                maxLength={240}
                required
              />
            </div>

            <div className="space-y-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkPauseOrders}
                  onChange={(e) => setBulkPauseOrders(e.target.checked)}
                  className="h-4 w-4 accent-[#2F9E44]"
                />
                <span>
                  Pause new student checkouts immediately (`emergencyOrdersPaused`)
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkAnnouncement}
                  onChange={(e) => setBulkAnnouncement(e.target.checked)}
                  className="h-4 w-4 accent-[#2F9E44]"
                />
                <span>
                  Publish campus-wide Emergency Announcement banner automatically
                </span>
              </label>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={bulkBusy}
                onClick={() => setBulkOpen(false)}
              >
                Keep Orders
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={bulkBusy || bulkTargetOrders.length === 0}
              >
                {bulkBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  Cancel {bulkTargetOrders.length} Orders &amp; Issue Refunds
                </span>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {/* Reject Advance Order Modal */}
      <Dialog
        open={Boolean(rejectAdvanceOrder)}
        onOpenChange={(open) => {
          if (!open && !advanceActionBusyId) setRejectAdvanceOrder(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Reject Advance Order · {rejectAdvanceOrder?.tokenNumber}
            </DialogTitle>
            <DialogDescription>
              Cancels the advance request and immediately refunds any paid amount to the student&apos;s Campus Wallet.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmRejectAdvance} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="admin-reject-advance-reason">Reason for Student</Label>
              <Input
                id="admin-reject-advance-reason"
                value={rejectAdvanceReason}
                onChange={(e) => setRejectAdvanceReason(e.target.value)}
                minLength={3}
                maxLength={240}
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={Boolean(advanceActionBusyId)}
                onClick={() => setRejectAdvanceOrder(null)}
              >
                Keep Pending
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={
                  Boolean(advanceActionBusyId) ||
                  rejectAdvanceReason.trim().length < 3
                }
              >
                {advanceActionBusyId === rejectAdvanceOrder?.id && (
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
