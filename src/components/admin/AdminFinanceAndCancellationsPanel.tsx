'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Receipt,
  RefreshCcw,
  Search,
  ShieldAlert,
  Wallet,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  adminReviewCancellationRequest,
  subscribeAllCancellationRequests,
  subscribeAllPayments,
  subscribeAllRefunds,
} from '@/lib/firebase/walletService';
import type {
  CancellationRequestDoc,
  PaymentDoc,
  RefundDoc,
} from '@/types/firestore';

type AdminFinanceTab = 'approvals' | 'payments' | 'refunds';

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
  const [activeTab, setActiveTab] = useState<AdminFinanceTab>('approvals');
  const [searchQuery, setSearchQuery] = useState('');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  useEffect(() => {
    const unsubReqs = subscribeAllCancellationRequests(setRequests, () => {});
    const unsubPays = subscribeAllPayments(setPayments, () => {});
    const unsubRefs = subscribeAllRefunds(setRefunds, () => {});
    return () => {
      unsubReqs();
      unsubPays();
      unsubRefs();
    };
  }, []);

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'PENDING'),
    [requests]
  );

  const stats = useMemo(() => {
    const paidVolume = payments
      .filter((p) => p.status === 'PAID' || p.status === 'REFUNDED')
      .reduce((sum, p) => sum + p.amount, 0);
    const totalRefunded = refunds.reduce((sum, r) => sum + r.amount, 0);
    return {
      pendingApprovals: pendingRequests.length,
      paidVolume: Math.round(paidVolume * 100) / 100,
      totalRefunded: Math.round(totalRefunded * 100) / 100,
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
    if (!queryLower) return payments;
    return payments.filter(
      (p) =>
        (p.tokenNumber ?? '').toLowerCase().includes(queryLower) ||
        p.userName.toLowerCase().includes(queryLower) ||
        p.method.toLowerCase().includes(queryLower) ||
        (p.gatewayPaymentId ?? '').toLowerCase().includes(queryLower)
    );
  }, [payments, queryLower]);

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
              : 'Order cancelled and counter slot released.',
        });
      } else {
        toast.info(`Cancellation request rejected for ${req.tokenNumber}.`);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process request.';
      toast.error('Review failed', { description: msg });
    } finally {
      setBusyReqId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Finance KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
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
            Recorded Payments
          </p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {stats.paymentsCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Settled Payment Volume
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#2F9E44] tabular-nums">
            ₹{stats.paidVolume}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Total Refunded to Wallets
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#FF8A3D] tabular-nums">
            ₹{stats.totalRefunded}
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
                  Cancellation Approvals ({pendingRequests.length} pending)
                </span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeTab === 'payments' ? 'default' : 'outline'}
                onClick={() => setActiveTab('payments')}
              >
                <Receipt className="h-4 w-4" />
                <span>Payments List ({payments.length})</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeTab === 'refunds' ? 'default' : 'outline'}
                onClick={() => setActiveTab('refunds')}
              >
                <RefreshCcw className="h-4 w-4" />
                <span>Refunds Collection ({refunds.length})</span>
              </Button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search token, student, reason..."
                className="pl-9"
              />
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

          {activeTab === 'payments' && (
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
                        <Badge variant="neutral">
                          {pay.purpose.replace('_', ' ')}
                        </Badge>
                        <Badge variant="info">
                          {pay.method.replace('_', ' ')}
                        </Badge>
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
                      </div>
                      <p className="mt-1 text-xs text-[var(--mealo-muted)]">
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
