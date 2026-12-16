'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Loader2,
  Receipt,
  RefreshCcw,
  RotateCw,
  Search,
  ShieldAlert,
  Wallet,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { buildDailyCollectionRows } from '@/lib/export/adminReports';
import {
  adminReviewCancellationRequest,
  fetchAllCancellationRequests,
  fetchAllPayments,
  fetchAllRefunds,
} from '@/lib/firebase/walletService';
import type {
  CancellationRequestDoc,
  PaymentDoc,
  PaymentRecordStatus,
  RefundDoc,
} from '@/types/firestore';

type AdminFinanceTab = 'approvals' | 'payments' | 'refunds' | 'daily';
type PaymentStatusFilter = 'ALL' | PaymentRecordStatus;

function formatTs(ts?: { toDate: () => Date }): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminFinanceAndCancellationsPanel({
  adminUid,
  adminName,
}: {
  adminUid: string;
  adminName: string;
}) {
  const [requests, setRequests] = useState<CancellationRequestDoc[]>([]);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [refunds, setRefunds] = useState<RefundDoc[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminFinanceTab>('approvals');
  const [paymentStatusFilter, setPaymentStatusFilter] =
    useState<PaymentStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  const loadFinanceData = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    setLoadError(null);
    try {
      const [reqsRes, paysRes, refsRes] = await Promise.allSettled([
        fetchAllCancellationRequests(120),
        fetchAllPayments(120),
        fetchAllRefunds(120),
      ]);

      const errors: string[] = [];
      if (reqsRes.status === 'fulfilled') setRequests(reqsRes.value);
      else errors.push(reqsRes.reason instanceof Error ? reqsRes.reason.message : 'Unable to load cancellation requests.');

      if (paysRes.status === 'fulfilled') setPayments(paysRes.value);
      else errors.push(paysRes.reason instanceof Error ? paysRes.reason.message : 'Unable to load payments.');

      if (refsRes.status === 'fulfilled') setRefunds(refsRes.value);
      else errors.push(refsRes.reason instanceof Error ? refsRes.reason.message : 'Unable to load refunds.');

      if (errors.length > 0) {
        setLoadError(errors[0]);
      }
    } finally {
      setLoaded(true);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadFinanceData(false);
  }, [loadFinanceData]);

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'PENDING'),
    [requests]
  );

  const dailyRows = useMemo(
    () => buildDailyCollectionRows(payments, refunds),
    [payments, refunds]
  );

  const stats = useMemo(() => {
    const paidVolume = payments
      .filter((p) => p.status === 'PAID' || p.status === 'REFUNDED')
      .reduce((sum, p) => sum + p.amount, 0);
    const failedCount = payments.filter((p) => p.status === 'FAILED').length;
    const totalRefunded = refunds.reduce((sum, r) => sum + r.amount, 0);
    return {
      pendingApprovals: pendingRequests.length,
      paidVolume: Math.round(paidVolume * 100) / 100,
      totalRefunded: Math.round(totalRefunded * 100) / 100,
      netCollection: Math.round((paidVolume - totalRefunded) * 100) / 100,
      failedCount,
      paymentsCount: payments.length,
    };
  }, [pendingRequests.length, payments, refunds]);

  const queryLower = searchQuery.trim().toLowerCase();

  const filteredRequests = useMemo(() => {
    const sorted = [...requests].sort((a, b) => {
      if (a.status === 'PENDING' && b.status !== 'PENDING') return -1;
      if (a.status !== 'PENDING' && b.status === 'PENDING') return 1;
      return (
        (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
    });
    if (!queryLower) return sorted;
    return sorted.filter(
      (r) =>
        r.tokenNumber.toLowerCase().includes(queryLower) ||
        r.studentName.toLowerCase().includes(queryLower) ||
        r.reason.toLowerCase().includes(queryLower)
    );
  }, [requests, queryLower]);

  const filteredPayments = useMemo(() => {
    return payments.filter((p) => {
      if (
        paymentStatusFilter !== 'ALL' &&
        p.status !== paymentStatusFilter
      ) {
        return false;
      }
      if (!queryLower) return true;
      return (
        (p.tokenNumber ?? '').toLowerCase().includes(queryLower) ||
        p.userName.toLowerCase().includes(queryLower) ||
        p.method.toLowerCase().includes(queryLower) ||
        (p.gatewayPaymentId ?? '').toLowerCase().includes(queryLower)
      );
    });
  }, [payments, paymentStatusFilter, queryLower]);

  const filteredRefunds = useMemo(() => {
    if (!queryLower) return refunds;
    return refunds.filter(
      (r) =>
        r.tokenNumber.toLowerCase().includes(queryLower) ||
        r.studentName.toLowerCase().includes(queryLower) ||
        r.reason.toLowerCase().includes(queryLower)
    );
  }, [refunds, queryLower]);

  const handleReview = async (
    req: CancellationRequestDoc,
    decision: 'APPROVED' | 'REJECTED'
  ) => {
    setBusyReqId(req.id);
    try {
      const res = await adminReviewCancellationRequest({
        request: req,
        decision,
        adminUid,
        adminName,
        adminNote: noteById[req.id] ?? '',
      });
      if (decision === 'APPROVED') {
        toast.success(`Cancellation approved for ${req.tokenNumber}`, {
          description:
            res.refundedAmount > 0
              ? `₹${res.refundedAmount} refunded instantly to student Campus Wallet.`
              : 'Order cancelled cleanly.',
        });
      } else {
        toast.info(`Cancellation request rejected for ${req.tokenNumber}.`);
      }
      await loadFinanceData(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process request.';
      toast.error('Review failed', { description: msg });
    } finally {
      setBusyReqId(null);
    }
  };

  if (!loaded) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-4 py-3 text-sm text-[#92400E] dark:text-[#FCD34D]"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Could not load all finance records ({loadError}). Ensure the latest
              Firestore security rules are published.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={() => void loadFinanceData(true)}
          >
            <RotateCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {/* Finance KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Pending Approvals
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#FF8A3D] tabular-nums">
            {stats.pendingApprovals}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Settled Volume
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#2F9E44] tabular-nums">
            ₹{stats.paidVolume}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Refunded to Wallets
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#FF8A3D] tabular-nums">
            ₹{stats.totalRefunded}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Net Collection
          </p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            ₹{stats.netCollection}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Failed Payments
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#B91C1C] dark:text-[#F87171] tabular-nums">
            {stats.failedCount}
          </p>
        </Card>
      </div>

      {/* Tabs & Search */}
      <Card className="p-5 space-y-5">
        <CardHeader className="p-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={activeTab === 'approvals' ? 'default' : 'outline'}
                onClick={() => setActiveTab('approvals')}
              >
                <ShieldAlert className="h-4 w-4" />
                <span>
                  Approvals ({pendingRequests.length})
                </span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeTab === 'daily' ? 'default' : 'outline'}
                onClick={() => setActiveTab('daily')}
              >
                <CalendarDays className="h-4 w-4" />
                <span>Daily Collection ({dailyRows.length})</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeTab === 'payments' ? 'default' : 'outline'}
                onClick={() => setActiveTab('payments')}
              >
                <Receipt className="h-4 w-4" />
                <span>Payments ({payments.length})</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeTab === 'refunds' ? 'default' : 'outline'}
                onClick={() => setActiveTab('refunds')}
              >
                <RefreshCcw className="h-4 w-4" />
                <span>Refunds ({refunds.length})</span>
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search token, student, reason..."
                  className="pl-9"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={refreshing}
                onClick={() => void loadFinanceData(true)}
                aria-label="Refresh finance data"
              >
                <RotateCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {activeTab === 'approvals' && (
            <div className="space-y-3">
              {filteredRequests.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                  No post-PREPARING or past-cutoff cancellation requests found.
                </p>
              ) : (
                filteredRequests.map((req) => {
                  const busy = busyReqId === req.id;
                  return (
                    <div
                      key={req.id}
                      className={`rounded-2xl border p-4 space-y-3 ${
                        req.status === 'PENDING'
                          ? 'border-[#FF8A3D]/50 bg-[#FF8A3D]/5'
                          : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-base font-bold text-[#2F9E44]">
                              {req.tokenNumber}
                            </span>
                            <Badge
                              variant={
                                req.status === 'PENDING'
                                  ? 'warning'
                                  : req.status === 'APPROVED'
                                    ? 'success'
                                    : 'danger'
                              }
                            >
                              {req.status}
                            </Badge>
                            <Badge variant="neutral">
                              Stage: {req.orderStatus}
                            </Badge>
                            <Badge variant="info">
                              {req.orderMode} · ₹{req.totalAmount}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                            Student: <strong>{req.studentName}</strong> ·
                            Requested {formatTs(req.createdAt)} ·{' '}
                            {req.paymentStatus === 'PAID'
                              ? `Paid (${req.paymentMethod ?? 'ONLINE'})`
                              : 'Pay at Counter Hold'}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-3 text-xs">
                        <span className="font-semibold text-[var(--mealo-muted)]">
                          Student Reason:{' '}
                        </span>
                        <span>{req.reason}</span>
                      </div>

                      {req.status === 'PENDING' ? (
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <Input
                            value={noteById[req.id] ?? ''}
                            onChange={(e) =>
                              setNoteById((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional admin decision note..."
                            maxLength={240}
                            className="flex-1"
                          />
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy}
                              onClick={() => handleReview(req, 'APPROVED')}
                            >
                              {busy ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                              <span>
                                {req.paymentStatus === 'PAID'
                                  ? `Approve & Refund ₹${req.totalAmount}`
                                  : 'Approve Cancel'}
                              </span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy}
                              onClick={() => handleReview(req, 'REJECTED')}
                              className="border-[#EF4444]/40 text-[#B91C1C] dark:text-[#F87171]"
                            >
                              <XCircle className="h-4 w-4" />
                              <span>Reject</span>
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-[var(--mealo-muted)]">
                          Reviewed by {req.reviewedByName ?? 'Admin'} on{' '}
                          {formatTs(req.reviewedAt)}
                          {req.adminNote ? ` · Note: ${req.adminNote}` : ''}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === 'daily' && (
            <div className="overflow-x-auto rounded-2xl border border-[var(--mealo-border)]">
              {dailyRows.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                  No daily payment collections recorded yet.
                </p>
              ) : (
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-muted)] uppercase">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Date</th>
                      <th className="px-3 py-3 font-semibold">Paid Txns</th>
                      <th className="px-3 py-3 font-semibold">Wallet</th>
                      <th className="px-3 py-3 font-semibold">UPI / Razorpay</th>
                      <th className="px-3 py-3 font-semibold">Cash</th>
                      <th className="px-3 py-3 font-semibold">Pending Hold</th>
                      <th className="px-3 py-3 font-semibold">Failed</th>
                      <th className="px-3 py-3 font-semibold">Refunded</th>
                      <th className="px-4 py-3 text-right font-semibold">Net INR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--mealo-border)]">
                    {dailyRows.map((row) => (
                      <tr key={row.date} className="hover:bg-[var(--mealo-cream)]/60">
                        <td className="px-4 py-3 font-semibold">{row.date}</td>
                        <td className="px-3 py-3">{row.paidCount}</td>
                        <td className="px-3 py-3">₹{row.walletAmount}</td>
                        <td className="px-3 py-3">₹{row.upiRazorpayAmount}</td>
                        <td className="px-3 py-3">₹{row.cashAmount}</td>
                        <td className="px-3 py-3 text-[#FF8A3D]">
                          ₹{row.pendingCounterAmount}
                        </td>
                        <td className="px-3 py-3 text-[#B91C1C] dark:text-[#F87171]">
                          {row.failedCount}
                        </td>
                        <td className="px-3 py-3 text-[#B91C1C] dark:text-[#F87171]">
                          ₹{row.refundedAmount}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-[#2F9E44]">
                          ₹{row.netCollected}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'payments' && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    'ALL',
                    'PAID',
                    'FAILED',
                    'PENDING_COUNTER',
                    'REFUNDED',
                    'CANCELLED',
                  ] as PaymentStatusFilter[]
                ).map((st) => (
                  <Button
                    key={st}
                    type="button"
                    size="sm"
                    variant={paymentStatusFilter === st ? 'default' : 'outline'}
                    onClick={() => setPaymentStatusFilter(st)}
                  >
                    {st.replace('_', ' ')}
                  </Button>
                ))}
              </div>

              <div className="space-y-2">
                {filteredPayments.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                    No payment records match your filter.
                  </p>
                ) : (
                  filteredPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">
                            {pay.userName}
                          </span>
                          <Badge
                            variant={
                              pay.status === 'PAID'
                                ? 'success'
                                : pay.status === 'PENDING_COUNTER'
                                  ? 'warning'
                                  : pay.status === 'REFUNDED'
                                    ? 'info'
                                    : 'danger'
                            }
                          >
                            {pay.status}
                          </Badge>
                          <span className="text-xs text-[var(--mealo-muted)]">
                            · {pay.purpose.replace('_', ' ')} ·{' '}
                            {pay.method.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[var(--mealo-muted)] tabular-nums">
                          {formatTs(pay.createdAt)}
                          {pay.tokenNumber ? ` · Token ${pay.tokenNumber}` : ''}
                          {pay.gatewayPaymentId
                            ? ` · Gateway ${pay.gatewayPaymentId}`
                            : ''}
                        </p>
                      </div>
                      <p className="font-heading text-lg font-bold tabular-nums">
                        ₹{pay.amount}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'refunds' && (
            <div className="space-y-2">
              {filteredRefunds.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--mealo-muted)]">
                  No wallet refunds recorded yet.
                </p>
              ) : (
                filteredRefunds.map((ref) => (
                  <div
                    key={ref.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#2F9E44]">
                          {ref.tokenNumber}
                        </span>
                        <span className="text-sm font-semibold">
                          {ref.studentName}
                        </span>
                        <Badge variant="success">
                          <Wallet className="h-3 w-3" />
                          <span>{ref.refundMethod}</span>
                        </Badge>
                        <Badge variant="neutral">
                          By {ref.processedByRole}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-[var(--mealo-charcoal)]">
                        Reason: {ref.reason}
                      </p>
                      <p className="text-[11px] text-[var(--mealo-muted)]">
                        {formatTs(ref.createdAt)} · Orig Method:{' '}
                        {ref.originalMethod.replace('_', ' ')}
                      </p>
                    </div>
                    <p className="font-heading text-lg font-bold text-[#2F9E44] tabular-nums">
                      ₹{ref.amount}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
