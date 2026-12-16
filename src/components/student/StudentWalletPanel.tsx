'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CreditCard,
  PlusCircle,
  Receipt,
  RefreshCcw,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  RazorpayTestModal,
  type RazorpayVerifiedResult,
} from '@/components/student/RazorpayTestModal';
import {
  rechargeWalletWithRazorpayTest,
  subscribeStudentPayments,
  subscribeStudentRefunds,
  subscribeStudentWallet,
  subscribeWalletTransactions,
} from '@/lib/firebase/walletService';
import type {
  PaymentDoc,
  PaymentMethod,
  RefundDoc,
  WalletDoc,
  WalletTransactionDoc,
} from '@/types/firestore';

type LedgerTab = 'wallet' | 'payments' | 'refunds';

const QUICK_AMOUNTS = [100, 200, 500, 1000];

function formatDateTime(ts?: { toDate: () => Date }): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatPaymentPurpose(purpose: PaymentDoc['purpose']): string {
  return purpose === 'WALLET_RECHARGE' ? 'Wallet Top-Up' : 'Meal Order';
}

function formatMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'CAMPUS_WALLET':
      return 'Campus Wallet';
    case 'RAZORPAY_TEST':
      return 'UPI / Card';
    case 'COUNTER_HOLD':
      return 'Pay at Counter';
    default:
      return method;
  }
}

function formatPaymentStatusLabel(status: PaymentDoc['status']): string {
  switch (status) {
    case 'PAID':
      return 'Paid';
    case 'PENDING_COUNTER':
      return 'Pay at Counter';
    case 'REFUNDED':
      return 'Refunded';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return status;
  }
}

export function StudentWalletPanel({
  firebaseUser,
  uid,
  studentName,
}: {
  firebaseUser: FirebaseUser;
  uid: string;
  studentName: string;
}) {
  const [wallet, setWallet] = useState<WalletDoc | null>(null);
  const [txs, setTxs] = useState<WalletTransactionDoc[]>([]);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [refunds, setRefunds] = useState<RefundDoc[]>([]);
  const [activeTab, setActiveTab] = useState<LedgerTab>('wallet');
  const [customAmount, setCustomAmount] = useState('200');
  const [rzpOpen, setRzpOpen] = useState(false);
  const [rzpAmount, setRzpAmount] = useState(200);

  useEffect(() => {
    const unsubWallet = subscribeStudentWallet(uid, setWallet, () => {});
    const unsubTxs = subscribeWalletTransactions(uid, setTxs, () => {});
    const unsubPayments = subscribeStudentPayments(uid, setPayments, () => {});
    const unsubRefunds = subscribeStudentRefunds(uid, setRefunds, () => {});

    return () => {
      unsubWallet();
      unsubTxs();
      unsubPayments();
      unsubRefunds();
    };
  }, [uid]);

  const startRecharge = (amount: number) => {
    if (!Number.isFinite(amount) || amount < 10 || amount > 50000) {
      toast.error('Enter an amount between ₹10 and ₹50,000.');
      return;
    }
    setRzpAmount(amount);
    setRzpOpen(true);
  };

  const handleVerifiedRecharge = async (result: RazorpayVerifiedResult) => {
    const res = await rechargeWalletWithRazorpayTest({
      uid,
      studentName,
      amountInr: result.amountInr,
      gatewayOrderId: result.gatewayOrderId,
      gatewayPaymentId: result.gatewayPaymentId,
    });
    toast.success(`₹${result.amountInr} added to Campus Wallet!`, {
      description: `Updated balance: ₹${res.newBalance}`,
    });
  };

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
            Campus Wallet &amp; Refunds
          </h1>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Top up your balance for fast one-tap checkout and instant cancellation refunds.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Button asChild variant="outline" size="sm" className="min-h-[40px]">
            <Link href="/student/orders">My Orders</Link>
          </Button>
          <Button asChild variant="accent" size="sm" className="min-h-[40px]">
            <Link href="/student/cart">Checkout</Link>
          </Button>
        </div>
      </div>

      {/* Wallet KPI + Recharge Card */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="p-5 sm:p-6 lg:col-span-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#2F9E44]">
              <Wallet className="h-4 w-4" />
              <span>Available Balance</span>
            </span>
            <Badge variant="success">Instant Refunds</Badge>
          </div>
          <p className="font-heading text-4xl font-bold tabular-nums text-[var(--mealo-charcoal)]">
            ₹{wallet?.balance ?? 0}
          </p>
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--mealo-border)] text-xs tabular-nums">
            <div>
              <span className="block text-[var(--mealo-muted)]">Added</span>
              <strong className="text-sm">₹{wallet?.totalRecharged ?? 0}</strong>
            </div>
            <div>
              <span className="block text-[var(--mealo-muted)]">Spent</span>
              <strong className="text-sm">₹{wallet?.totalSpent ?? 0}</strong>
            </div>
            <div>
              <span className="block text-[var(--mealo-muted)]">Refunded</span>
              <strong className="text-sm text-[#2F9E44]">
                ₹{wallet?.totalRefunded ?? 0}
              </strong>
            </div>
          </div>
        </Card>

        <Card className="p-5 sm:p-6 lg:col-span-7 space-y-4">
          <CardHeader className="p-0">
            <CardTitle className="flex items-center gap-2 text-lg">
              <PlusCircle className="h-5 w-5 text-[#FF8A3D]" />
              <span>Add Money to Wallet</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {QUICK_AMOUNTS.map((amt) => (
                <Button
                  key={amt}
                  type="button"
                  variant="outline"
                  onClick={() => startRecharge(amt)}
                >
                  + ₹{amt}
                </Button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                startRecharge(Number(customAmount));
              }}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="wallet-recharge-amount">Custom Amount (₹)</Label>
                <Input
                  id="wallet-recharge-amount"
                  type="number"
                  min={10}
                  max={50000}
                  step={1}
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                />
              </div>
              <Button type="submit" variant="accent" size="lg" className="w-full sm:w-auto">
                <CreditCard className="h-4 w-4" />
                <span>Add ₹{customAmount || 0}</span>
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Ledger Tabs */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 overflow-x-auto border-b border-[var(--mealo-border)] pb-3">
          {(
            [
              {
                key: 'wallet' as LedgerTab,
                label: `Transactions (${txs.length})`,
                icon: Wallet,
              },
              {
                key: 'payments' as LedgerTab,
                label: `Payments (${payments.length})`,
                icon: Receipt,
              },
              {
                key: 'refunds' as LedgerTab,
                label: `Refunds (${refunds.length})`,
                icon: RefreshCcw,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <Button
                key={tab.key}
                type="button"
                size="sm"
                variant={active ? 'default' : 'outline'}
                onClick={() => setActiveTab(tab.key)}
                className="shrink-0"
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </Button>
            );
          })}
        </div>

        {activeTab === 'wallet' && (
          <div className="space-y-2">
            {txs.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--mealo-muted)]">
                No wallet activity yet. Add money above to get started.
              </p>
            ) : (
              txs.map((tx) => {
                const isCredit = tx.type !== 'ORDER_PAYMENT';
                return (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          isCredit
                            ? 'bg-[#2F9E44]/15 text-[#2F9E44]'
                            : 'bg-[#FF8A3D]/15 text-[#FF8A3D]'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{tx.description}</p>
                        <p className="text-xs text-[var(--mealo-muted)]">
                          {formatDateTime(tx.createdAt)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <p
                        className={`font-heading text-base font-bold ${
                          isCredit ? 'text-[#2F9E44]' : 'text-[#FF8A3D]'
                        }`}
                      >
                        {isCredit ? '+' : '-'}₹{tx.amount}
                      </p>
                      <p className="text-[11px] text-[var(--mealo-muted)]">
                        Bal: ₹{tx.balanceAfter}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'payments' && (
          <div className="space-y-2">
            {payments.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--mealo-muted)]">
                No payments recorded yet.
              </p>
            ) : (
              payments.map((pay) => (
                <div
                  key={pay.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral">
                        {formatPaymentPurpose(pay.purpose)}
                      </Badge>
                      <Badge variant="info">{formatMethodLabel(pay.method)}</Badge>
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
                        {formatPaymentStatusLabel(pay.status)}
                      </Badge>
                    </div>
                    <p className="text-xs text-[var(--mealo-muted)]">
                      {formatDateTime(pay.createdAt)}
                      {pay.tokenNumber ? ` · Token ${pay.tokenNumber}` : ''}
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
            {refunds.length === 0 ? (
              <p className="py-6 text-center text-sm text-[var(--mealo-muted)]">
                No refunds yet. Cancelled paid orders refund straight to your wallet.
              </p>
            ) : (
              refunds.map((ref) => (
                <div
                  key={ref.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="success">Refunded to Wallet</Badge>
                      <span className="font-mono text-sm font-bold text-[#2F9E44]">
                        {ref.tokenNumber}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--mealo-charcoal)]">
                      {ref.reason}
                    </p>
                    <p className="text-[11px] text-[var(--mealo-muted)]">
                      {formatDateTime(ref.createdAt)} · {formatMethodLabel(ref.originalMethod)}
                    </p>
                  </div>
                  <p className="font-heading text-lg font-bold text-[#2F9E44] tabular-nums">
                    +₹{ref.amount}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      <RazorpayTestModal
        open={rzpOpen}
        onOpenChange={setRzpOpen}
        firebaseUser={firebaseUser}
        studentName={studentName}
        amountInr={rzpAmount}
        purpose="WALLET_RECHARGE"
        description={`Top up Mealo Campus Wallet by ₹${rzpAmount}`}
        onVerified={handleVerifiedRecharge}
      />
    </div>
  );
}
