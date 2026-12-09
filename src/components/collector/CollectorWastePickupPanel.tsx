'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Scale,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  collectorAcceptWastePickup,
  collectorCompleteWastePickup,
  subscribeWastePickupRequests,
  type WasteActor,
} from '@/lib/firebase/wasteService';
import type { WastePickupRequestDoc } from '@/types/firestore';

export function CollectorWastePickupPanel({ actor }: { actor: WasteActor }) {
  const [requests, setRequests] = useState<WastePickupRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);

  const [kgByReq, setKgByReq] = useState<Record<string, string>>({});
  const [litresByReq, setLitresByReq] = useState<Record<string, string>>({});
  const [notesByReq, setNotesByReq] = useState<Record<string, string>>({});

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
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, []);

  const handleAccept = async (reqId: string) => {
    setActiveId(reqId);
    try {
      await collectorAcceptWastePickup({ requestId: reqId, actor });
      toast.success('Pickup accepted and assigned to you.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to accept pickup');
    } finally {
      setActiveId(null);
    }
  };

  const handleComplete = async (req: WastePickupRequestDoc) => {
    const collectedKg = Number(kgByReq[req.id] ?? req.estimatedFoodWasteKg);
    const collectedLitres = Number(
      litresByReq[req.id] ?? req.estimatedWastewaterLitres
    );
    if (Number.isNaN(collectedKg) || Number.isNaN(collectedLitres)) {
      toast.error('Enter valid collected kg and litres.');
      return;
    }

    setActiveId(req.id);
    try {
      const res = await collectorCompleteWastePickup({
        requestId: req.id,
        actor,
        collectedFoodWasteKg: collectedKg,
        collectedWastewaterLitres: collectedLitres,
        notes: notesByReq[req.id],
      });
      if (res.weightMismatch) {
        toast.warning(
          `Waste received — Weight mismatch flagged (${res.varianceKg} kg / ${res.variancePercent}% variance)`,
          {
            description:
              'WASTE_RECEIVED sent to Staff and WEIGHT_MISMATCH alert dispatched to Admin.',
          }
        );
      } else {
        toast.success('Waste pickup verified & marked COLLECTED.', {
          description: 'WASTE_RECEIVED notification sent to Kitchen Staff.',
        });
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to complete pickup'
      );
    } finally {
      setActiveId(null);
    }
  };

  if (loading) {
    return <Skeleton className="h-56 w-full" />;
  }

  return (
    <Card className="p-6">
      <CardHeader className="p-0 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
            <Scale className="h-4 w-4" />
            <span>Kitchen Waste &amp; Wastewater Pickup Queue</span>
          </div>
          <Badge variant="neutral" className="tabular-nums">
            {requests.filter((r) => r.status !== 'COLLECTED').length} active
          </Badge>
        </div>
        <CardTitle className="mt-1 text-lg">
          Accept Pickups &amp; Log Weighed Collection
        </CardTitle>
      </CardHeader>

      <CardContent className="p-0">
        {requests.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--mealo-border)] p-6 text-center text-sm text-[var(--mealo-muted)]">
            No kitchen waste pickup requests yet. Staff requests appear here instantly.
          </div>
        ) : (
          <div className="space-y-4">
            {requests.map((req) => {
              const isCollected = req.status === 'COLLECTED';
              return (
                <div
                  key={req.id}
                  className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            isCollected
                              ? 'success'
                              : req.status === 'ASSIGNED'
                                ? 'info'
                                : 'warning'
                          }
                        >
                          {req.status}
                        </Badge>
                        {req.weightMismatchFlag && (
                          <Badge variant="danger">
                            <AlertTriangle className="h-3 w-3" />
                            <span>
                              Weight Mismatch ({req.weightVarianceKg ?? 0} kg diff)
                            </span>
                          </Badge>
                        )}
                        <span className="font-mono text-xs text-[var(--mealo-muted)]">
                          {req.id} · {req.date} · Shift {req.shift}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold">
                        Kitchen Estimate: {req.estimatedFoodWasteKg} kg food waste ·{' '}
                        {req.estimatedWastewaterLitres} L wastewater
                      </p>
                      <p className="text-xs text-[var(--mealo-muted)]">
                        Requested by {req.requestedByName}
                        {req.notes ? ` · "${req.notes}"` : ''}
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
                        <span>Accept Pickup</span>
                      </Button>
                    )}
                  </div>

                  {isCollected ? (
                    <div className="rounded-xl border border-[#2F9E44]/30 bg-[#2F9E44]/10 p-3 text-xs">
                      <span className="font-semibold text-[#2F9E44]">
                        Collected by {req.assignedCollectorName ?? actor.name}:
                      </span>{' '}
                      {req.collectedFoodWasteKg ?? 0} kg food waste ·{' '}
                      {req.collectedWastewaterLitres ?? 0} L wastewater
                    </div>
                  ) : (
                    <div className="grid gap-3 border-t border-[var(--mealo-border)] pt-3 sm:grid-cols-4 sm:items-end">
                      <div className="space-y-1">
                        <Label htmlFor={`kg-${req.id}`}>Weighed Food (kg)</Label>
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
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`litres-${req.id}`}>Wastewater (L)</Label>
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
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`notes-${req.id}`}>Weighing Note</Label>
                        <Input
                          id={`notes-${req.id}`}
                          placeholder="Optional note..."
                          value={notesByReq[req.id] ?? ''}
                          onChange={(e) =>
                            setNotesByReq((prev) => ({
                              ...prev,
                              [req.id]: e.target.value,
                            }))
                          }
                        />
                      </div>
                      <Button
                        type="button"
                        disabled={activeId === req.id}
                        onClick={() => void handleComplete(req)}
                      >
                        {activeId === req.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        <span>Confirm Received</span>
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
