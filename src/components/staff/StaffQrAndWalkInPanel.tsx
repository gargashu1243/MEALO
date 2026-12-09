'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  Camera,
  CameraOff,
  CheckCircle2,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  getLocalDateKey,
  mergeShiftSlots,
  type CampusShiftNum,
  type MaterializedSlot,
} from '@/lib/domain/slots';
import {
  staffCreateWalkInOrder,
  staffVerifyQrAndHandover,
  type StaffActor,
} from '@/lib/firebase/kitchenService';
import {
  getEffectiveShiftWindows,
  subscribeCanteenSettings,
  subscribeDateSlots,
} from '@/lib/firebase/slotService';
import type {
  CanteenSettingsDoc,
  MenuItemDoc,
  OrderDoc,
  OrderItemSnapshot,
  TimeSlotDoc,
} from '@/types/firestore';

interface BarcodeDetectorResult {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: HTMLVideoElement) => Promise<BarcodeDetectorResult[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: {
      formats?: string[];
    }) => BarcodeDetectorInstance;
  }
}

export function StaffQrAndWalkInPanel({
  firebaseUser,
  actor,
  orders,
  menuItems,
  defaultShift,
}: {
  firebaseUser: FirebaseUser;
  actor: StaffActor;
  orders: OrderDoc[];
  menuItems: MenuItemDoc[];
  defaultShift: CampusShiftNum;
}) {
  const dateKey = useMemo(() => getLocalDateKey(), []);
  const [qrInput, setQrInput] = useState('');
  const [verifyingQr, setVerifyingQr] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Walk-In Order Entry State
  const [customerName, setCustomerName] = useState('Walk-in Guest');
  const [walkInShift, setWalkInShift] = useState<CampusShiftNum>(defaultShift);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI'>('CASH');
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [itemSearch, setItemSearch] = useState('');
  const [walkInQtys, setWalkInQtys] = useState<Record<string, number>>({});
  const [submittingWalkIn, setSubmittingWalkIn] = useState(false);
  const [lastIssuedToken, setLastIssuedToken] = useState<string | null>(null);

  const [settings, setSettings] = useState<CanteenSettingsDoc | null>(null);
  const [persistedSlots, setPersistedSlots] = useState<TimeSlotDoc[]>([]);

  useEffect(() => {
    const unsubSettings = subscribeCanteenSettings(setSettings, () => {});
    const unsubSlots = subscribeDateSlots(dateKey, setPersistedSlots, () => {});
    return () => {
      unsubSettings();
      unsubSlots();
    };
  }, [dateKey]);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      }
    };
  }, []);

  const handleQrHandover = async (raw: string) => {
    setVerifyingQr(true);
    try {
      const res = await staffVerifyQrAndHandover({
        firebaseUser,
        rawInput: raw,
        orders,
        actor,
      });
      setQrInput('');
      toast.success(`Handed Over: Token ${res.order.tokenNumber}`, {
        description: `${res.order.studentName} · 30s Undo active in Kanban.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to verify QR token.';
      toast.error('QR Handover failed', { description: msg });
    } finally {
      setVerifyingQr(false);
    }
  };

  const startCameraScanner = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera access is unavailable in this browser. Use USB scanner or paste token below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);

      if (window.BarcodeDetector) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const scanTick = async () => {
          if (!streamRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const raw = codes[0]?.rawValue;
            if (raw) {
              stopCamera();
              setQrInput(raw);
              await handleQrHandover(raw);
              return;
            }
          } catch {
            // ignore transient frame decode issues
          }
          if (streamRef.current) {
            window.setTimeout(scanTick, 450);
          }
        };
        window.setTimeout(scanTick, 500);
      } else {
        setCameraError(
          'Live camera preview started, but automatic QR decoding is not supported in this browser. Enter Token # below.'
        );
      }
    } catch {
      setCameraError(
        'Camera permission denied or unavailable. Enter QR / Token # manually below.'
      );
      stopCamera();
    }
  };

  const readyOrders = useMemo(
    () => orders.filter((o) => o.status === 'READY'),
    [orders]
  );

  const shiftSlots: MaterializedSlot[] = useMemo(() => {
    const eff = getEffectiveShiftWindows(settings);
    const activeWindows = walkInShift === 1 ? eff.shift1 : eff.shift2;
    return mergeShiftSlots({
      dateKey,
      shift: walkInShift,
      windows: activeWindows,
      persistedSlots,
    });
  }, [dateKey, walkInShift, settings, persistedSlots]);

  const selectedSlot = useMemo(
    () => shiftSlots.find((s) => s.id === selectedSlotId) ?? null,
    [shiftSlots, selectedSlotId]
  );

  const availableItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return menuItems.filter(
      (item) =>
        item.availabilityStatus !== 'UNAVAILABLE' &&
        (!q ||
          item.name.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q))
    );
  }, [menuItems, itemSearch]);

  const walkInItemsSnapshot: OrderItemSnapshot[] = useMemo(() => {
    const list: OrderItemSnapshot[] = [];
    for (const item of menuItems) {
      const qty = walkInQtys[item.id] ?? 0;
      if (qty > 0) {
        list.push({
          itemId: item.id,
          name: item.name.slice(0, 120),
          qty,
          unitPrice: item.price,
          prepType: item.prepType,
          batchSize: Math.max(1, item.batchSize || 1),
          batchTimeMinutes: Math.max(0, item.batchTimeMinutes || 5),
          bufferMinutes: Math.max(0, item.bufferMinutes || 2),
        });
      }
    }
    return list;
  }, [menuItems, walkInQtys]);

  const walkInTotal = useMemo(
    () =>
      walkInItemsSnapshot.reduce((sum, i) => sum + i.unitPrice * i.qty, 0),
    [walkInItemsSnapshot]
  );

  const handleSubmitWalkIn = async () => {
    if (walkInItemsSnapshot.length === 0) {
      toast.error('Tap + on one or more dishes for the walk-in guest.');
      return;
    }

    setSubmittingWalkIn(true);
    try {
      const res = await staffCreateWalkInOrder({
        firebaseUser,
        customerName: customerName.trim() || 'Walk-in Guest',
        shift: walkInShift,
        items: walkInItemsSnapshot,
        paymentMethod,
        slot: selectedSlot,
        actor,
      });
      setLastIssuedToken(res.tokenNumber);
      setWalkInQtys({});
      setCustomerName('Walk-in Guest');
      toast.success(`Walk-in Order Created: ${res.tokenNumber}`, {
        description: `Paid via ${paymentMethod} · Added to Preparing queue.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to create walk-in order.';
      toast.error('Walk-in failed', { description: msg });
    } finally {
      setSubmittingWalkIn(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* QR Handover Scanner */}
      <Card className="p-5 lg:col-span-5 space-y-5">
        <CardHeader className="p-0">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
            <QrCode className="h-4 w-4" />
            <span>Verified Pickup Handover</span>
          </div>
          <CardTitle className="text-xl">QR Scanner &amp; Token Lookup</CardTitle>
        </CardHeader>

        <CardContent className="p-0 space-y-4">
          <div className="flex flex-wrap gap-2">
            {!cameraActive ? (
              <Button
                type="button"
                size="staff"
                variant="outline"
                className="w-full"
                onClick={startCameraScanner}
              >
                <Camera className="h-5 w-5 text-[#2F9E44]" />
                <span>Open Camera QR Scanner</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="staff"
                variant="destructive"
                className="w-full"
                onClick={stopCamera}
              >
                <CameraOff className="h-5 w-5" />
                <span>Stop Camera</span>
              </Button>
            )}
          </div>

          {cameraActive && (
            <div className="overflow-hidden rounded-2xl border border-[var(--mealo-border)] bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="aspect-video w-full object-cover"
              />
            </div>
          )}

          {cameraError && (
            <p className="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#B45309] dark:text-[#FBBF24]">
              {cameraError}
            </p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleQrHandover(qrInput);
            }}
            className="space-y-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="staff-qr-input">
                Signed QR Payload or Token # (e.g., ML-1209-XXXXXX)
              </Label>
              <Input
                id="staff-qr-input"
                placeholder="Scan QR or type token number..."
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                className="h-12 font-mono text-sm"
              />
            </div>
            <Button
              type="submit"
              size="staff"
              variant="accent"
              className="w-full"
              disabled={verifyingQr || !qrInput.trim()}
            >
              {verifyingQr ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
              <span>Verify &amp; Hand Over</span>
            </Button>
          </form>

          {/* Ready Queue Quick Reference */}
          <div className="border-t border-[var(--mealo-border)] pt-4 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
              Ready Tokens ({readyOrders.length})
            </p>
            {readyOrders.length === 0 ? (
              <p className="text-xs text-[var(--mealo-muted)]">
                No orders currently waiting at pickup desk.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {readyOrders.map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setQrInput(ord.qrToken || ord.tokenNumber)}
                    className="rounded-xl border border-[#2F9E44]/40 bg-[#2F9E44]/10 px-3 py-2 text-xs font-mono font-bold text-[#15803D] hover:bg-[#2F9E44]/20 dark:text-[#4ADE80]"
                  >
                    {ord.tokenNumber} · {ord.studentName}
                  </button>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Walk-In Order Entry (Cash / UPI) */}
      <Card className="p-5 lg:col-span-7 space-y-5">
        <CardHeader className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#FF8A3D]">
                <ShoppingBag className="h-4 w-4" />
                <span>Counter Walk-In Entry</span>
              </div>
              <CardTitle className="text-xl">
                Walk-In Order (Cash / UPI)
              </CardTitle>
            </div>
            {lastIssuedToken && (
              <Badge variant="success" className="font-mono text-xs">
                Last Issued: {lastIssuedToken}
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-0 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="walkin-name">Guest Name</Label>
              <Input
                id="walkin-name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Walk-in Guest"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="walkin-shift">Dining Shift</Label>
              <select
                id="walkin-shift"
                value={walkInShift}
                onChange={(e) => {
                  const s = Number(e.target.value) === 2 ? 2 : 1;
                  setWalkInShift(s);
                  setSelectedSlotId('');
                }}
                className="min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] px-3 text-sm font-medium"
              >
                <option value={1}>Shift 1</option>
                <option value={2}>Shift 2</option>
              </select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="walkin-slot">Target Window</Label>
              <select
                id="walkin-slot"
                value={selectedSlotId}
                onChange={(e) => setSelectedSlotId(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] px-3 text-sm font-medium"
              >
                <option value="">Instant Counter</option>
                {shiftSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.startTime}–{slot.endTime} (Walk-ins {slot.walkInCount}/
                    {slot.walkInReserveCount})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Payment Method Big Toggle */}
          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              size="staff"
              variant={paymentMethod === 'CASH' ? 'default' : 'outline'}
              onClick={() => setPaymentMethod('CASH')}
            >
              <Banknote className="h-5 w-5" />
              <span>Cash Payment</span>
            </Button>
            <Button
              type="button"
              size="staff"
              variant={paymentMethod === 'UPI' ? 'default' : 'outline'}
              onClick={() => setPaymentMethod('UPI')}
            >
              <CreditCard className="h-5 w-5" />
              <span>UPI Counter</span>
            </Button>
          </div>

          {/* Item Picker */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--mealo-muted)]" />
              <Input
                placeholder="Search available menu items..."
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                className="pl-10"
              />
            </div>

            <div className="grid max-h-64 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {availableItems.map((item) => {
                const qty = walkInQtys[item.id] ?? 0;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {item.name}
                      </p>
                      <p className="text-xs font-semibold text-[#FF8A3D] tabular-nums">
                        ₹{item.price}
                        {item.availabilityStatus === 'LIMITED' &&
                        item.limitedQtyRemaining !== undefined
                          ? ` · ${item.limitedQtyRemaining} left`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.name}`}
                        onClick={() =>
                          setWalkInQtys((prev) => ({
                            ...prev,
                            [item.id]: Math.max(0, (prev[item.id] ?? 0) - 1),
                          }))
                        }
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--mealo-border)] bg-[var(--mealo-surface)]"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-6 text-center text-sm font-bold tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.name}`}
                        onClick={() =>
                          setWalkInQtys((prev) => ({
                            ...prev,
                            [item.id]: Math.min(25, (prev[item.id] ?? 0) + 1),
                          }))
                        }
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#2F9E44] bg-[#2F9E44] text-white"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <Button
            type="button"
            size="staff"
            variant="accent"
            className="w-full"
            disabled={submittingWalkIn || walkInItemsSnapshot.length === 0}
            onClick={handleSubmitWalkIn}
          >
            {submittingWalkIn ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
            <span>
              {submittingWalkIn
                ? 'Creating Walk-In Order...'
                : `Create Walk-In (${paymentMethod}) · ₹${walkInTotal}`}
            </span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
