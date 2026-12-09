'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  CreditCard,
  Loader2,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface RazorpayVerifiedResult {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  amountInr: number;
  purpose: 'WALLET_RECHARGE' | 'ORDER_PAYMENT';
}

interface CreatedOrderState {
  mode: 'razorpay_live_test' | 'razorpay_sandbox_test';
  keyId: string;
  razorpayOrderId: string;
  amountPaise: number;
  amountInr: number;
  currency: string;
  receipt: string;
  challengeToken: string;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

async function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function RazorpayTestModal({
  open,
  onOpenChange,
  firebaseUser,
  studentName,
  amountInr,
  purpose,
  description,
  onVerified,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  firebaseUser: FirebaseUser;
  studentName: string;
  amountInr: number;
  purpose: 'WALLET_RECHARGE' | 'ORDER_PAYMENT';
  description: string;
  onVerified: (result: RazorpayVerifiedResult) => Promise<void> | void;
}) {
  const [creating, setCreating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [orderState, setOrderState] = useState<CreatedOrderState | null>(null);
  const [selectedInstrument, setSelectedInstrument] = useState<
    'upi' | 'card' | 'netbanking'
  >('upi');

  const initiateOrder = useCallback(async () => {
    setCreating(true);
    setErrorMsg(null);
    setOrderState(null);
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ amountInr, purpose }),
      });

      const body = (await res.json()) as CreatedOrderState & { error?: string };
      if (!res.ok || !body.razorpayOrderId) {
        throw new Error(body.error || 'Could not initiate Razorpay test order.');
      }
      setOrderState(body);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to start Razorpay checkout.'
      );
    } finally {
      setCreating(false);
    }
  }, [firebaseUser, amountInr, purpose]);

  useEffect(() => {
    if (open && amountInr > 0) {
      void initiateOrder();
    } else if (!open) {
      setOrderState(null);
      setErrorMsg(null);
    }
  }, [open, amountInr, initiateOrder]);

  const verifyWithServer = async (payload: {
    razorpayPaymentId?: string;
    razorpaySignature?: string;
    simulatedSuccess?: boolean;
  }) => {
    if (!orderState) return;
    setVerifying(true);
    setErrorMsg(null);
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch('/api/payments/razorpay/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          challengeToken: orderState.challengeToken,
          razorpayOrderId: orderState.razorpayOrderId,
          ...payload,
        }),
      });
      const data = (await res.json()) as {
        verified?: boolean;
        error?: string;
        gatewayOrderId: string;
        gatewayPaymentId: string;
        amountInr: number;
        purpose: 'WALLET_RECHARGE' | 'ORDER_PAYMENT';
      };

      if (!res.ok || !data.verified) {
        throw new Error(data.error || 'Payment verification failed.');
      }

      await onVerified({
        gatewayOrderId: data.gatewayOrderId,
        gatewayPaymentId: data.gatewayPaymentId,
        amountInr: data.amountInr,
        purpose: data.purpose,
      });
      onOpenChange(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Payment verification failed.';
      setErrorMsg(msg);
      toast.error('Payment failed', { description: msg });
    } finally {
      setVerifying(false);
    }
  };

  const handleOpenLiveRazorpayWidget = async () => {
    if (!orderState) return;
    const loaded = await loadRazorpayCheckoutScript();
    if (!loaded || !window.Razorpay) {
      setErrorMsg(
        'Unable to load Razorpay Checkout script. Check network or test keys.'
      );
      return;
    }

    const rzp = new window.Razorpay({
      key: orderState.keyId,
      amount: orderState.amountPaise,
      currency: orderState.currency,
      name: 'Mealo Campus Canteen',
      description,
      order_id: orderState.razorpayOrderId,
      prefill: {
        name: studentName,
        email: firebaseUser.email ?? undefined,
      },
      theme: { color: '#2F9E44' },
      handler: (response: {
        razorpay_payment_id: string;
        razorpay_order_id: string;
        razorpay_signature: string;
      }) => {
        void verifyWithServer({
          razorpayPaymentId: response.razorpay_payment_id,
          razorpaySignature: response.razorpay_signature,
        });
      },
      modal: {
        ondismiss: () => {
          toast.info('Razorpay checkout dismissed.');
        },
      },
    });
    rzp.open();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !verifying && onOpenChange(next)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <Badge variant="info">Razorpay Test Mode</Badge>
            {orderState && (
              <span className="font-mono text-[11px] text-[var(--mealo-muted)]">
                {orderState.razorpayOrderId}
              </span>
            )}
          </div>
          <DialogTitle className="mt-2 font-heading text-xl">
            Complete Test Payment · ₹{amountInr}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {creating ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8 text-sm text-[var(--mealo-muted)]">
            <Loader2 className="h-7 w-7 animate-spin text-[#2F9E44]" />
            <span>Creating server-signed Razorpay test order...</span>
          </div>
        ) : errorMsg ? (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#B91C1C] dark:text-[#F87171]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
              <Button type="button" onClick={() => void initiateOrder()}>
                Retry
              </Button>
            </div>
          </div>
        ) : orderState?.mode === 'razorpay_live_test' ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 text-xs space-y-1">
              <p className="font-semibold text-[var(--mealo-charcoal)]">
                Razorpay Test API Key Detected
              </p>
              <p className="text-[var(--mealo-muted)]">
                Launch the Razorpay Test Checkout modal to authorize ₹
                {orderState.amountInr} and verify its HMAC signature server-side.
              </p>
            </div>
            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={verifying}
              onClick={() => void handleOpenLiveRazorpayWidget()}
            >
              {verifying ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CreditCard className="h-4 w-4" />
              )}
              <span>Open Razorpay Checkout (₹{orderState.amountInr})</span>
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#2F9E44]/30 bg-[#2F9E44]/8 p-3.5 text-xs space-y-1">
              <div className="flex items-center justify-between font-semibold text-[var(--mealo-charcoal)]">
                <span>Mealo Campus Canteen</span>
                <span className="font-mono text-sm text-[#2F9E44]">
                  ₹{orderState?.amountInr ?? amountInr}
                </span>
              </div>
              <p className="text-[var(--mealo-muted)]">
                Test Key: <code className="font-mono">{orderState?.keyId}</code> · Server HMAC Verified
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
                Select Test Instrument
              </p>
              <div className="grid gap-2">
                {[
                  {
                    id: 'upi' as const,
                    label: 'UPI Test ID',
                    sub: 'success@razorpay',
                    icon: Smartphone,
                  },
                  {
                    id: 'card' as const,
                    label: 'Test Visa Card',
                    sub: '4111 •••• •••• 1111 · CVV 123',
                    icon: CreditCard,
                  },
                  {
                    id: 'netbanking' as const,
                    label: 'Test Netbanking',
                    sub: 'Campus Sandbox Bank',
                    icon: Building2,
                  },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = selectedInstrument === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedInstrument(opt.id)}
                      className={`flex items-center justify-between rounded-xl border p-3 text-left transition-colors ${
                        active
                          ? 'border-[#2F9E44] bg-[#2F9E44]/10'
                          : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="h-4 w-4 text-[#2F9E44]" />
                        <div>
                          <p className="text-sm font-semibold">{opt.label}</p>
                          <p className="text-[11px] font-mono text-[var(--mealo-muted)]">
                            {opt.sub}
                          </p>
                        </div>
                      </div>
                      {active && (
                        <CheckCircle2 className="h-4 w-4 text-[#2F9E44]" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <Button
                type="button"
                size="lg"
                variant="accent"
                disabled={verifying || !orderState}
                onClick={() => void verifyWithServer({ simulatedSuccess: true })}
              >
                {verifying ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>
                  {verifying
                    ? 'Verifying Test Signature...'
                    : `Authorize Test Payment · ₹${orderState?.amountInr ?? amountInr}`}
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={verifying}
                onClick={() => {
                  toast.info('Test payment cancelled.');
                  onOpenChange(false);
                }}
              >
                <XCircle className="h-4 w-4 text-[#EF4444]" />
                <span>Simulate Cancel / Decline</span>
              </Button>
            </div>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-[var(--mealo-muted)]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#2F9E44]" />
              <span>Test mode only — no real money is charged.</span>
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
