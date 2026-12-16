'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  Camera,
  CameraOff,
  CheckCircle2,
  Droplets,
  History,
  ImagePlus,
  Leaf,
  Loader2,
  Printer,
  QrCode,
  Scale,
  Trash2,
  Truck,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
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
import { getLocalDateKey } from '@/lib/domain/slots';
import {
  calculateCompostYieldKg,
  calculateWastewaterTreatmentSplit,
  CAMPUS_BIN_TANKS,
  evaluateTenPercentDiscrepancy,
  parseBinOrTankQr,
  WASTE_DESTINATIONS,
  type WasteDestination,
} from '@/lib/domain/sustainability';
import {
  collectorAcceptWastePickup,
  collectorMarkWasteReceived,
  subscribeWastePickupRequests,
  type WasteActor,
} from '@/lib/firebase/wasteService';
import type { WastePickupRequestDoc } from '@/types/firestore';

function formatPickupLabel(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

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

async function compressImageToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Select a valid image file (JPEG, PNG, or WebP).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load selected photo.'));
      el.src = objectUrl;
    });

    const maxDim = 480;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image compression unavailable in this browser.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.72;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > 82000 && quality > 0.28) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    if (dataUrl.length > 88000) {
      const tinyCanvas = document.createElement('canvas');
      tinyCanvas.width = Math.max(1, Math.round(width * 0.65));
      tinyCanvas.height = Math.max(1, Math.round(height * 0.65));
      const tinyCtx = tinyCanvas.getContext('2d');
      if (tinyCtx) {
        tinyCtx.drawImage(img, 0, 0, tinyCanvas.width, tinyCanvas.height);
        dataUrl = tinyCanvas.toDataURL('image/jpeg', 0.55);
      }
    }

    if (dataUrl.length > 90000) {
      throw new Error('Photo is still too large after compression. Try another photo.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function CollectorWastePickupPanel({ actor }: { actor: WasteActor }) {
  const todayKey = useMemo(() => getLocalDateKey(), []);
  const [requests, setRequests] = useState<WastePickupRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'today' | 'history'>('today');
  const [activeId, setActiveId] = useState<string | null>(null);

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);

  // Per-request interactive drafts
  const [binQrByReq, setBinQrByReq] = useState<Record<string, string>>({});
  const [destByReq, setDestByReq] = useState<Record<string, WasteDestination>>({});
  const [kgByReq, setKgByReq] = useState<Record<string, string>>({});
  const [litresByReq, setLitresByReq] = useState<Record<string, string>>({});
  const [notesByReq, setNotesByReq] = useState<Record<string, string>>({});
  const [photoByReq, setPhotoByReq] = useState<Record<string, string>>({});
  const [compressingReq, setCompressingReq] = useState<string | null>(null);

  // Camera scanner state
  const [scannerTargetReqId, setScannerTargetReqId] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    const unsub = subscribeWastePickupRequests(
      (rows) => {
        setRequests(rows);
        setLoading(false);
        setKgByReq((prev) => {
          const next = { ...prev };
          for (const r of rows) {
            if (next[r.id] === undefined) {
              next[r.id] = String(r.estimatedFoodWasteKg);
            }
          }
          return next;
        });
        setLitresByReq((prev) => {
          const next = { ...prev };
          for (const r of rows) {
            if (next[r.id] === undefined) {
              next[r.id] = String(r.estimatedWastewaterLitres);
            }
          }
          return next;
        });
        setDestByReq((prev) => {
          const next = { ...prev };
          for (const r of rows) {
            if (next[r.id] === undefined) {
              next[r.id] = r.estimatedWastewaterLitres > r.estimatedFoodWasteKg * 5
                ? 'GARDEN'
                : 'COMPOST';
            }
          }
          return next;
        });
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setScannerTargetReqId(null);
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

  const applyScannedQr = (reqId: string, rawQr: string) => {
    const parsed = parseBinOrTankQr(rawQr);
    if (!parsed.valid) {
      toast.error('Unrecognized Bin/Tank QR code', {
        description: 'Scan a Campus Bin/Tank QR such as MEALO-BIN:BIN-PREP-01 or MEALO-TANK:TANK-GREY-01.',
      });
      return;
    }
    setBinQrByReq((prev) => ({ ...prev, [reqId]: parsed.code }));
    if (parsed.matchedTarget?.defaultDestination) {
      setDestByReq((prev) => ({
        ...prev,
        [reqId]: parsed.matchedTarget!.defaultDestination!,
      }));
    }
    toast.success(`Scanned ${parsed.kind} QR: ${parsed.code}`, {
      description: parsed.matchedTarget
        ? `${parsed.matchedTarget.label} · ${parsed.matchedTarget.location}`
        : undefined,
    });
  };

  const startCameraForRequest = async (reqId: string) => {
    setCameraError(null);
    if (scannerTargetReqId === reqId) {
      stopCamera();
      return;
    }
    stopCamera();

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera unavailable here. Select or enter a Bin/Tank code below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScannerTargetReqId(reqId);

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
              applyScannedQr(reqId, raw);
              return;
            }
          } catch {
            // keep scanning frame by frame
          }
          if (streamRef.current) {
            window.setTimeout(scanTick, 350);
          }
        };
        window.setTimeout(scanTick, 450);
      } else {
        setCameraError(
          'Live camera opened, but native QR auto-detect requires Chromium. Pick a bin/tank button below.'
        );
      }
    } catch {
      setCameraError('Camera permission denied. Enter or tap a Bin/Tank code manually.');
    }
  };

  const handlePhotoUpload = async (
    reqId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCompressingReq(reqId);
    try {
      const compressed = await compressImageToDataUrl(file);
      setPhotoByReq((prev) => ({ ...prev, [reqId]: compressed }));
      toast.success('Verification photo attached & compressed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to attach photo.');
    } finally {
      setCompressingReq(null);
    }
  };

  const handleAccept = async (reqId: string) => {
    setActiveId(reqId);
    try {
      await collectorAcceptWastePickup({ requestId: reqId, actor });
      toast.success('Pickup task accepted.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to accept pickup');
    } finally {
      setActiveId(null);
    }
  };

  const handleMarkReceived = async (req: WastePickupRequestDoc) => {
    const binCodeInput = (binQrByReq[req.id] ?? '').trim();
    if (!binCodeInput) {
      toast.error('Scan or select a Bin/Tank QR code first.');
      return;
    }

    const collectedKg = Number(kgByReq[req.id] ?? req.estimatedFoodWasteKg);
    const collectedLitres = Number(
      litresByReq[req.id] ?? req.estimatedWastewaterLitres
    );
    if (Number.isNaN(collectedKg) || Number.isNaN(collectedLitres)) {
      toast.error('Enter valid actual kg and litres.');
      return;
    }

    const destination = destByReq[req.id] ?? 'COMPOST';

    setActiveId(req.id);
    try {
      const res = await collectorMarkWasteReceived({
        requestId: req.id,
        actor,
        binTankCode: binCodeInput,
        destination,
        collectedFoodWasteKg: collectedKg,
        collectedWastewaterLitres: collectedLitres,
        photoDataUrl: photoByReq[req.id],
        notes: notesByReq[req.id],
      });

      if (res.weightMismatch) {
        toast.warning(
          `RECEIVED with >10% Variance Alert (${Math.max(
            res.variancePercent,
            res.waterVariancePercent
          )}% diff)`,
          {
            description:
              'Confirmation sent to Staff, and >10% discrepancy alert dispatched to Admin & Staff.',
          }
        );
      } else {
        toast.success(`Marked RECEIVED -> ${destination}`, {
          description: `${res.compostProducedKg} kg compost output · ${res.wastewaterReusedLitres} L water reused. Staff confirmed.`,
        });
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to mark pickup RECEIVED'
      );
    } finally {
      setActiveId(null);
    }
  };

  const todayTasks = useMemo(
    () =>
      requests.filter(
        (r) =>
          (r.status === 'PENDING' || r.status === 'ASSIGNED') &&
          r.date === todayKey
      ),
    [requests, todayKey]
  );

  const overdueOpenTasks = useMemo(
    () =>
      requests.filter(
        (r) =>
          (r.status === 'PENDING' || r.status === 'ASSIGNED') &&
          r.date !== todayKey
      ),
    [requests, todayKey]
  );

  const activeQueue = useMemo(
    () => [...todayTasks, ...overdueOpenTasks],
    [todayTasks, overdueOpenTasks]
  );

  const historyList = useMemo(
    () =>
      requests.filter(
        (r) => r.status === 'RECEIVED' || r.status === 'COLLECTED'
      ),
    [requests]
  );

  const todaySummary = useMemo(() => {
    let receivedToday = 0;
    let compostKg = 0;
    let waterReusedL = 0;
    for (const r of historyList) {
      if (r.date !== todayKey) continue;
      receivedToday += 1;
      compostKg += Number(r.compostProducedKg ?? 0);
      waterReusedL += Number(r.wastewaterReusedLitres ?? 0);
    }
    return {
      receivedToday,
      compostKg: Number(compostKg.toFixed(1)),
      waterReusedL: Math.round(waterReusedL),
    };
  }, [historyList, todayKey]);

  if (loading) {
    return <Skeleton className="h-72 w-full" />;
  }

  return (
    <div className="space-y-6">
      {/* Daily KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Today&apos;s Open Tasks
          </p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#FF8A3D]">
            {todayTasks.length}
          </p>
          <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">{todayKey}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Received Today
          </p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#2F9E44]">
            {todaySummary.receivedToday}
          </p>
          <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
            Verified with staff
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Compost Yield Today
          </p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {todaySummary.compostKg} kg
          </p>
          <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
            Compost · Vermi · Mulch
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Water Reused Today
          </p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#2563EB] dark:text-[#60A5FA]">
            {todaySummary.waterReusedL} L
          </p>
          <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
            Bio-filter irrigation
          </p>
        </Card>
      </div>

      {/* Main Collector Operations Card */}
      <Card className="p-6">
        <CardHeader className="p-0 pb-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
                <Scale className="h-4 w-4" />
                <span>Bin / Tank Verification &amp; Eco Dispatch</span>
              </div>
              <CardTitle className="mt-1 text-xl">
                {activeTab === 'today'
                  ? "Today's Pickup Tasks"
                  : 'Collection History & Verified Receipts'}
              </CardTitle>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setQrModalOpen(true)}
              >
                <QrCode className="h-4 w-4 text-[#2F9E44]" />
                <span>Bin &amp; Tank QR Labels</span>
              </Button>
              <Link href="/sustainability">
                <Button type="button" variant="outline" size="sm">
                  <BarChart3 className="h-4 w-4 text-[#FF8A3D]" />
                  <span>Sustainability Analytics</span>
                </Button>
              </Link>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--mealo-border)] pt-4">
            <Button
              type="button"
              variant={activeTab === 'today' ? 'default' : 'outline'}
              onClick={() => setActiveTab('today')}
            >
              <Truck className="h-4 w-4" />
              <span>Pickup Tasks ({activeQueue.length})</span>
            </Button>
            <Button
              type="button"
              variant={activeTab === 'history' ? 'default' : 'outline'}
              onClick={() => setActiveTab('history')}
            >
              <History className="h-4 w-4" />
              <span>Collection History ({historyList.length})</span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {activeTab === 'today' ? (
            activeQueue.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--mealo-border)] p-8 text-center text-sm text-[var(--mealo-muted)]">
                {requests.length === 0 ? (
                  <>
                    <p className="font-heading text-base font-bold text-[var(--mealo-charcoal)]">
                      No Pickup Tasks Yet
                    </p>
                    <p className="mt-1 text-xs">
                      Waste and water pickup requests from kitchen staff will appear here.
                    </p>
                  </>
                ) : (
                  <>
                    All pickup tasks are complete for {todayKey}. View Collection History or Campus Eco Impact.
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {activeQueue.map((req) => {
                  const binCode = binQrByReq[req.id] ?? '';
                  const dest = destByReq[req.id] ?? 'COMPOST';
                  const actualKg = Number(kgByReq[req.id] ?? req.estimatedFoodWasteKg) || 0;
                  const actualLitres =
                    Number(litresByReq[req.id] ?? req.estimatedWastewaterLitres) || 0;

                  const liveDiff = evaluateTenPercentDiscrepancy({
                    estimatedKg: req.estimatedFoodWasteKg,
                    collectedKg: actualKg,
                    estimatedLitres: req.estimatedWastewaterLitres,
                    collectedLitres: actualLitres,
                  });
                  const projectedCompost = calculateCompostYieldKg(actualKg, dest);
                  const projectedWater = calculateWastewaterTreatmentSplit({
                    collectedLitres: actualLitres,
                    destination: dest,
                  });
                  const photoUrl = photoByReq[req.id];
                  const isScanningThis = scannerTargetReqId === req.id;

                  return (
                    <div
                      key={req.id}
                      className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-5 space-y-4"
                    >
                      {/* Request Header */}
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant={
                                req.status === 'ASSIGNED' ? 'info' : 'warning'
                              }
                            >
                              {formatPickupLabel(req.status)}
                            </Badge>
                            <span className="text-xs text-[var(--mealo-muted)]">
                              {req.date} · Shift {req.shift}
                            </span>
                          </div>
                          <p className="text-base font-bold tabular-nums">
                            Staff Estimate: {req.estimatedFoodWasteKg} kg waste ·{' '}
                            {req.estimatedWastewaterLitres} L wastewater
                          </p>
                          <p className="text-xs text-[var(--mealo-muted)]">
                            Requested by {req.requestedByName}
                            {req.notes ? ` · ${req.notes}` : ''}
                          </p>
                        </div>

                        {req.status === 'PENDING' && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={activeId === req.id}
                            onClick={() => void handleAccept(req.id)}
                          >
                            {activeId === req.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Truck className="h-4 w-4 text-[#2F9E44]" />
                            )}
                            <span>Accept Task</span>
                          </Button>
                        )}
                      </div>

                      {/* Step 1: Scan Bin / Tank QR */}
                      <div className="rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Label htmlFor={`qr-${req.id}`} className="font-semibold">
                            1. Scan Bin or Wastewater Tank QR
                          </Label>
                          <Button
                            type="button"
                            size="sm"
                            variant={isScanningThis ? 'destructive' : 'outline'}
                            onClick={() => void startCameraForRequest(req.id)}
                          >
                            {isScanningThis ? (
                              <CameraOff className="h-4 w-4" />
                            ) : (
                              <Camera className="h-4 w-4 text-[#2F9E44]" />
                            )}
                            <span>
                              {isScanningThis ? 'Close Camera' : 'Scan QR Camera'}
                            </span>
                          </Button>
                        </div>

                        {isScanningThis && (
                          <div className="overflow-hidden rounded-xl border border-[#2F9E44] bg-black/90 p-2 space-y-2">
                            <video
                              ref={videoRef}
                              playsInline
                              muted
                              className="h-44 w-full rounded-lg object-cover"
                            />
                            {cameraError && (
                              <p className="text-xs text-[#FFB37B]">{cameraError}</p>
                            )}
                          </div>
                        )}

                        {!isScanningThis && cameraError && (
                          <p className="text-xs text-[#FF8A3D]">{cameraError}</p>
                        )}

                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Input
                            id={`qr-${req.id}`}
                            placeholder="Scan QR or type code (e.g., MEALO-BIN:BIN-PREP-01)"
                            value={binCode}
                            onChange={(e) =>
                              setBinQrByReq((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            className="font-mono text-sm"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => applyScannedQr(req.id, binCode)}
                          >
                            <QrCode className="h-4 w-4" />
                            <span>Verify QR</span>
                          </Button>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {CAMPUS_BIN_TANKS.map((target) => {
                            const selected = binCode.toUpperCase() === target.code;
                            return (
                              <button
                                key={target.code}
                                type="button"
                                onClick={() => applyScannedQr(req.id, target.qrValue)}
                                className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                  selected
                                    ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                                    : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] hover:border-[#2F9E44]'
                                }`}
                              >
                                {target.code} · {target.kind}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Step 2: Actual Weights & Live >10% Discrepancy Check */}
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor={`kg-${req.id}`}>
                            2. Actual Weighed Food Waste (kg)
                          </Label>
                          <Input
                            id={`kg-${req.id}`}
                            type="number"
                            step="0.1"
                            min="0"
                            value={kgByReq[req.id] ?? ''}
                            onChange={(e) =>
                              setKgByReq((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            className="h-11 font-bold tabular-nums"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`litres-${req.id}`}>
                            Actual Wastewater Collected (L)
                          </Label>
                          <Input
                            id={`litres-${req.id}`}
                            type="number"
                            step="0.5"
                            min="0"
                            value={litresByReq[req.id] ?? ''}
                            onChange={(e) =>
                              setLitresByReq((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                            className="h-11 font-bold tabular-nums"
                          />
                        </div>
                      </div>

                      {liveDiff.isMismatch && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-[#DC2626]/40 bg-[#DC2626]/10 p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-bold">
                              &gt;10% Weight / Volume Variance Detected
                            </p>
                            <p>
                              Food diff: {liveDiff.varianceKg} kg ({liveDiff.variancePercent}%) ·
                              Wastewater diff: {liveDiff.waterVarianceLitres} L (
                              {liveDiff.waterVariancePercent}%). Submitting will alert both Staff and Admin.
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Step 3: Destination Selection */}
                      <div className="space-y-2">
                        <Label className="font-semibold">
                          3. Choose Processing Destination
                        </Label>
                        <div className="grid gap-2 sm:grid-cols-3">
                          {WASTE_DESTINATIONS.map((opt) => {
                            const active = dest === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setDestByReq((prev) => ({
                                    ...prev,
                                    [req.id]: opt.value,
                                  }))
                                }
                                className={`rounded-xl border p-3 text-left transition-colors ${
                                  active
                                    ? 'border-[#2F9E44] bg-[#2F9E44]/10'
                                    : 'border-[var(--mealo-border)] bg-[var(--mealo-surface)]'
                                }`}
                              >
                                <p className="text-sm font-bold">{opt.label}</p>
                                <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                                  {opt.description}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-xs text-[var(--mealo-muted)] tabular-nums">
                          Estimated output: <strong>{projectedCompost} kg</strong>{' '}
                          {dest.toLowerCase()} ·{' '}
                          <strong>{projectedWater.treatedLitres} L</strong> treated ·{' '}
                          <strong>{projectedWater.reusedLitres} L</strong> reused
                        </p>
                      </div>

                      {/* Step 4: Photo Proof & Notes */}
                      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
                        <div className="space-y-1.5">
                          <Label htmlFor={`photo-${req.id}`}>
                            4. Photo Proof (Optional, Auto-Compressed)
                          </Label>
                          <div className="flex flex-wrap items-center gap-2">
                            <label
                              htmlFor={`photo-${req.id}`}
                              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-xs font-semibold hover:border-[#2F9E44]"
                            >
                              {compressingReq === req.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <ImagePlus className="h-4 w-4 text-[#2F9E44]" />
                              )}
                              <span>
                                {photoUrl ? 'Replace Photo' : 'Capture / Upload Photo'}
                              </span>
                            </label>
                            <input
                              id={`photo-${req.id}`}
                              type="file"
                              accept="image/*"
                              capture="environment"
                              className="sr-only"
                              onChange={(e) => void handlePhotoUpload(req.id, e)}
                            />
                            {photoUrl && (
                              <div className="flex items-center gap-2">
                                <img
                                  src={photoUrl}
                                  alt="Bin proof preview"
                                  className="h-10 w-10 rounded-lg border border-[var(--mealo-border)] object-cover"
                                />
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() =>
                                    setPhotoByReq((prev) => {
                                      const next = { ...prev };
                                      delete next[req.id];
                                      return next;
                                    })
                                  }
                                >
                                  <Trash2 className="h-4 w-4 text-[#DC2626]" />
                                </Button>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor={`notes-${req.id}`}>Collector Remarks</Label>
                          <Input
                            id={`notes-${req.id}`}
                            placeholder="Moisture check, bin seal status, garden bay..."
                            value={notesByReq[req.id] ?? ''}
                            onChange={(e) =>
                              setNotesByReq((prev) => ({
                                ...prev,
                                [req.id]: e.target.value,
                              }))
                            }
                          />
                        </div>
                      </div>

                      {/* Submit */}
                      <div className="flex justify-end pt-1">
                        <Button
                          type="button"
                          size="lg"
                          disabled={activeId === req.id || compressingReq === req.id}
                          onClick={() => void handleMarkReceived(req)}
                        >
                          {activeId === req.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          <span>Mark RECEIVED</span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : historyList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--mealo-border)] p-8 text-center text-sm text-[var(--mealo-muted)]">
              No completed RECEIVED pickups logged yet.
            </div>
          ) : (
            <div className="space-y-3">
              {historyList.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-col gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="success">{formatPickupLabel(req.status)}</Badge>
                      {req.destination && (
                        <Badge variant="info">{formatPickupLabel(req.destination)}</Badge>
                      )}
                      {req.weightMismatchFlag && (
                        <Badge variant="danger">
                          <AlertTriangle className="h-3 w-3" />
                          <span>
                            &gt;10% Variance ({req.weightVariancePercent ?? 0}%)
                          </span>
                        </Badge>
                      )}
                      <span className="font-mono text-xs text-[var(--mealo-muted)]">
                        {req.binTankCode ?? 'BIN'} · {req.date} · Shift {req.shift}
                      </span>
                    </div>

                    <p className="text-sm font-bold tabular-nums">
                      Actual: {req.collectedFoodWasteKg ?? 0} kg food →{' '}
                      <span className="text-[#2F9E44]">
                        {req.compostProducedKg ?? 0} kg compost
                      </span>{' '}
                      · {req.collectedWastewaterLitres ?? 0} L water →{' '}
                      <span className="text-[#2563EB] dark:text-[#60A5FA]">
                        {req.wastewaterReusedLitres ?? 0} L reused
                      </span>
                    </p>
                    <p className="text-xs text-[var(--mealo-muted)] tabular-nums">
                      Staff Est: {req.estimatedFoodWasteKg} kg /{' '}
                      {req.estimatedWastewaterLitres} L · Collector:{' '}
                      {req.assignedCollectorName ?? actor.name}
                      {req.notes ? ` · ${req.notes}` : ''}
                    </p>
                  </div>

                  {req.photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setPhotoPreviewUrl(req.photoDataUrl ?? null)}
                      className="shrink-0 overflow-hidden rounded-xl border border-[var(--mealo-border)] hover:border-[#2F9E44]"
                    >
                      <img
                        src={req.photoDataUrl}
                        alt={`Receipt photo for ${req.id}`}
                        className="h-16 w-20 object-cover"
                      />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Printable Campus Bin & Tank QR Sheet Dialog */}
      <Dialog open={qrModalOpen} onOpenChange={setQrModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Leaf className="h-5 w-5 text-[#2F9E44]" />
              <span>Campus Waste Bin &amp; Greywater Tank QR Codes</span>
            </DialogTitle>
            <DialogDescription>
              Print and affix these QR tags to kitchen waste drums and treatment tanks for Eco Collector scanning.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            {CAMPUS_BIN_TANKS.map((t) => (
              <div
                key={t.code}
                className="flex items-center gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3"
              >
                <div className="rounded-lg bg-white p-2">
                  <QRCodeSVG value={t.qrValue} size={76} />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="font-mono text-xs font-bold text-[#2F9E44]">
                    {t.code}
                  </p>
                  <p className="text-sm font-semibold truncate">{t.label}</p>
                  <p className="text-xs text-[var(--mealo-muted)]">{t.location}</p>
                  <p className="font-mono text-[11px] text-[var(--mealo-muted)]">
                    {t.qrValue}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => window.print()}
            >
              <Printer className="h-4 w-4" />
              <span>Print Sheet</span>
            </Button>
            <Button type="button" onClick={() => setQrModalOpen(false)}>
              Close
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Full Photo Proof Preview Dialog */}
      <Dialog
        open={Boolean(photoPreviewUrl)}
        onOpenChange={(open) => {
          if (!open) setPhotoPreviewUrl(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Droplets className="h-5 w-5 text-[#2F9E44]" />
              <span>Collector Photo Verification</span>
            </DialogTitle>
          </DialogHeader>
          {photoPreviewUrl && (
            <img
              src={photoPreviewUrl}
              alt="Collector waste pickup verification"
              className="w-full rounded-xl border border-[var(--mealo-border)] object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
