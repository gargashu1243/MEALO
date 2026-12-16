'use client';

import React, { useEffect, useState } from 'react';
import {
  Loader2,
  PauseCircle,
  PlayCircle,
  Save,
  Sliders,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { DEFAULT_MANUAL_ACTIVE_LIMIT } from '@/lib/firebase/queueHelpers';
import {
  adminSaveRulesSettings,
  fetchCanteenSettings,
} from '@/lib/firebase/slotService';
import type { CanteenSettingsDoc } from '@/types/firestore';

export function AdminRulesSettingsPanel({
  adminUid,
  adminName,
}: {
  adminUid: string;
  adminName: string;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [defaultBatchTimeMinutes, setDefaultBatchTimeMinutes] = useState(5);
  const [manualActiveLimit, setManualActiveLimit] = useState(
    DEFAULT_MANUAL_ACTIVE_LIMIT
  );
  const [defaultCancelCutoffMinutes, setDefaultCancelCutoffMinutes] =
    useState(20);
  const [refundPercent, setRefundPercent] = useState(100);
  const [readyExpiryMinutes, setReadyExpiryMinutes] = useState(20);
  const [staffUndoSeconds, setStaffUndoSeconds] = useState(30);
  const [shift1Start, setShift1Start] = useState('09:30');
  const [shift1End, setShift1End] = useState('13:00');
  const [shift2Start, setShift2Start] = useState('13:00');
  const [shift2End, setShift2End] = useState('17:40');
  const [emergencyOrdersPaused, setEmergencyOrdersPaused] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchCanteenSettings()
      .then((docData: CanteenSettingsDoc | null) => {
        if (cancelled) return;
        if (docData) {
          setDefaultBatchTimeMinutes(docData.defaultBatchTimeMinutes ?? 5);
          setManualActiveLimit(
            docData.manualActiveLimit ??
              docData.defaultSlotCapacity ??
              DEFAULT_MANUAL_ACTIVE_LIMIT
          );
          setDefaultCancelCutoffMinutes(
            docData.defaultCancelCutoffMinutes ?? 20
          );
          setRefundPercent(docData.refundPercent ?? 100);
          setReadyExpiryMinutes(docData.readyExpiryMinutes ?? 20);
          setStaffUndoSeconds(docData.staffUndoSeconds ?? 30);
          setShift1Start(docData.shift1Start ?? '09:30');
          setShift1End(docData.shift1End ?? '13:00');
          setShift2Start(docData.shift2Start ?? '13:00');
          setShift2End(docData.shift2End ?? '17:40');
          setEmergencyOrdersPaused(Boolean(docData.emergencyOrdersPaused));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await adminSaveRulesSettings({
        actor: {
          uid: adminUid,
          name: adminName,
          role: 'admin',
        },
        rules: {
          manualActiveLimit,
          readyExpiryMinutes,
          staffUndoSeconds,
          defaultBatchTimeMinutes,
          defaultCancelCutoffMinutes,
          refundPercent,
          shift1Start,
          shift1End,
          shift2Start,
          shift2End,
          emergencyOrdersPaused,
        },
      });
      toast.success('Canteen operational rules saved', {
        description: `Live FCFS manual active-order threshold synced (${res.manualActiveLimit} active orders).`,
      });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to save canteen rules'
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <Skeleton className="h-96 w-full rounded-2xl" />;
  }

  return (
    <Card className="p-6">
      <CardHeader className="p-0 pb-5">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Sliders className="h-5 w-5 text-[#2F9E44]" />
            <span>Operational Rules, Queue Threshold &amp; Timing Settings</span>
          </CardTitle>
          <p className="mt-1 text-xs text-[var(--mealo-muted)]">
            Configure FCFS queue thresholds, batch prep defaults, shift hours, and wallet refunds. Visual overload warnings never auto-close ordering.
          </p>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <form onSubmit={handleSave} className="space-y-6">
          {/* Emergency Order Ordering Switch */}
          <div
            className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
              emergencyOrdersPaused
                ? 'border-[#EF4444]/40 bg-[#EF4444]/8'
                : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
            }`}
          >
            <div className="flex items-start gap-3">
              {emergencyOrdersPaused ? (
                <PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C] dark:text-[#F87171]" />
              ) : (
                <PlayCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#2F9E44]" />
              )}
              <div>
                <p className="text-sm font-semibold">
                  {emergencyOrdersPaused
                    ? 'Emergency Pause Active — New Student Orders Blocked'
                    : 'Ordering Open — Normal FCFS Queue Flow'}
                </p>
                <p className="text-xs text-[var(--mealo-muted)]">
                  Temporarily halt incoming student checkouts during outages or rush cleanups without deleting active orders.
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant={emergencyOrdersPaused ? 'default' : 'outline'}
              onClick={() => setEmergencyOrdersPaused((prev) => !prev)}
            >
              {emergencyOrdersPaused ? 'Resume Ordering' : 'Pause New Orders'}
            </Button>
          </div>

          {/* Core Numeric Parameters */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="rule-manual-limit">
                Manual Active-Order Limit (Warning Only)
              </Label>
              <Input
                id="rule-manual-limit"
                type="number"
                min={1}
                max={5000}
                value={manualActiveLimit}
                onChange={(e) =>
                  setManualActiveLimit(
                    Math.max(1, Math.min(5000, Number(e.target.value) || 30))
                  )
                }
                className="tabular-nums"
              />
              <p className="text-[11px] text-[var(--mealo-muted)]">
                Visual warning threshold only — nothing auto-closes unless Staff marks Queue Busy.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rule-batch-time">Default Batch Time (min)</Label>
              <Input
                id="rule-batch-time"
                type="number"
                min={0}
                max={120}
                value={defaultBatchTimeMinutes}
                onChange={(e) =>
                  setDefaultBatchTimeMinutes(Number(e.target.value) || 0)
                }
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rule-cutoff">Default Cancel Cutoff (min)</Label>
              <Input
                id="rule-cutoff"
                type="number"
                min={0}
                max={1440}
                value={defaultCancelCutoffMinutes}
                onChange={(e) =>
                  setDefaultCancelCutoffMinutes(Number(e.target.value) || 0)
                }
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rule-refund-pct">Default Refund (%)</Label>
              <Input
                id="rule-refund-pct"
                type="number"
                min={0}
                max={100}
                value={refundPercent}
                onChange={(e) =>
                  setRefundPercent(
                    Math.max(0, Math.min(100, Number(e.target.value) || 0))
                  )
                }
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rule-expiry">READY Token Expiry (min)</Label>
              <Input
                id="rule-expiry"
                type="number"
                min={5}
                max={120}
                value={readyExpiryMinutes}
                onChange={(e) =>
                  setReadyExpiryMinutes(Number(e.target.value) || 20)
                }
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rule-undo">Staff Undo Window (sec)</Label>
              <Input
                id="rule-undo"
                type="number"
                min={10}
                max={120}
                value={staffUndoSeconds}
                onChange={(e) =>
                  setStaffUndoSeconds(Number(e.target.value) || 30)
                }
                className="tabular-nums"
              />
            </div>
          </div>

          {/* Shift Timings */}
          <div className="grid gap-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:grid-cols-2">
            <div className="space-y-3">
              <p className="text-sm font-semibold">Shift 1 Timings (Morning)</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="shift1-start" className="text-xs">
                    Start Time
                  </Label>
                  <Input
                    id="shift1-start"
                    type="time"
                    value={shift1Start}
                    onChange={(e) => setShift1Start(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="shift1-end" className="text-xs">
                    End Time
                  </Label>
                  <Input
                    id="shift1-end"
                    type="time"
                    value={shift1End}
                    onChange={(e) => setShift1End(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-sm font-semibold">Shift 2 Timings (Afternoon)</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="shift2-start" className="text-xs">
                    Start Time
                  </Label>
                  <Input
                    id="shift2-start"
                    type="time"
                    value={shift2Start}
                    onChange={(e) => setShift2Start(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="shift2-end" className="text-xs">
                    End Time
                  </Label>
                  <Input
                    id="shift2-end"
                    type="time"
                    value={shift2End}
                    onChange={(e) => setShift2End(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={saving}>
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Save Queue Rules</span>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
