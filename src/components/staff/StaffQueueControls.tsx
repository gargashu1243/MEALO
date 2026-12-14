'use client';

import React, { useEffect, useState } from 'react';
import {
  AlarmClockPlus,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  PauseOctagon,
  PlayCircle,
  Sliders,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  staffUpdateQueueControls,
  type StaffActor,
} from '@/lib/firebase/kitchenService';
import { subscribeQueueState } from '@/lib/firebase/orderService';
import {
  DEFAULT_MANUAL_ACTIVE_LIMIT,
  resolveEffectiveQueueState,
} from '@/lib/firebase/queueHelpers';
import { subscribeCanteenSettings } from '@/lib/firebase/slotService';
import type { CanteenSettingsDoc, QueueStateDoc } from '@/types/firestore';

export function StaffQueueControls({
  actor,
  activeOrdersCount,
}: {
  actor: StaffActor;
  activeOrdersCount: number;
}) {
  const [queueState, setQueueState] = useState<QueueStateDoc | null>(null);
  const [settings, setSettings] = useState<CanteenSettingsDoc | null>(null);
  const [busyReasonDraft, setBusyReasonDraft] = useState('');
  const [delayMinutesDraft, setDelayMinutesDraft] = useState<number>(0);
  const [delayNoteDraft, setDelayNoteDraft] = useState('');
  const [limitDraft, setLimitDraft] = useState<number>(DEFAULT_MANUAL_ACTIVE_LIMIT);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const unsubQueue = subscribeQueueState((docData) => {
      setQueueState(docData);
      if (docData?.busyReason !== undefined) {
        setBusyReasonDraft(docData.busyReason);
      }
      if (typeof docData?.manualActiveLimit === 'number') {
        setLimitDraft(docData.manualActiveLimit);
      }
      if (typeof docData?.kitchenDelayMinutes === 'number') {
        setDelayMinutesDraft(docData.kitchenDelayMinutes);
      }
      if (docData?.delayNote !== undefined) {
        setDelayNoteDraft(docData.delayNote);
      }
    });
    const unsubSettings = subscribeCanteenSettings((s) => {
      setSettings(s);
      if (typeof s?.manualActiveLimit === 'number' && !queueState?.manualActiveLimit) {
        setLimitDraft(s.manualActiveLimit);
      }
    });
    return () => {
      unsubQueue();
      unsubSettings();
    };
  }, [queueState?.manualActiveLimit]);

  const resolved = resolveEffectiveQueueState(
    queueState,
    settings?.manualActiveLimit ?? DEFAULT_MANUAL_ACTIVE_LIMIT
  );

  const effectiveLimit = resolved.manualActiveLimit;
  const displayedActive = Math.max(activeOrdersCount, resolved.activeOrderCount);
  const ratioPct =
    effectiveLimit > 0 ? Math.round((displayedActive / effectiveLimit) * 100) : 0;
  const isOverLimit = displayedActive >= effectiveLimit;

  const handleSaveControls = async (
    nextStatus: 'ACCEPTING' | 'BUSY',
    overrideDelayMinutes?: number
  ) => {
    setSaving(true);
    const nextDelay =
      typeof overrideDelayMinutes === 'number'
        ? overrideDelayMinutes
        : delayMinutesDraft;
    try {
      await staffUpdateQueueControls({
        queueStatus: nextStatus,
        busyReason: nextStatus === 'BUSY' ? busyReasonDraft : '',
        manualActiveLimit: limitDraft,
        kitchenDelayMinutes: nextDelay,
        delayNote: nextDelay > 0 ? delayNoteDraft : '',
        actor,
      });
      if (typeof overrideDelayMinutes === 'number') {
        setDelayMinutesDraft(overrideDelayMinutes);
      }
      toast.success(
        nextStatus === 'BUSY'
          ? 'Canteen queue set to BUSY (manual pause)'
          : 'Kitchen queue settings saved',
        {
          description:
            nextDelay > 0
              ? `Live ETA previews now include +${nextDelay}m kitchen delay.`
              : `Warning threshold set at ${limitDraft} active orders (no extra delay).`,
        }
      );
    } catch (err) {
      toast.error('Queue control update failed', {
        description:
          err instanceof Error ? err.message : 'Unable to update queue status.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="p-6 space-y-6">
        <CardHeader className="p-0">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
                <Sliders className="h-4 w-4" />
                <span>Manual Kitchen Queue Controls</span>
              </div>
              <CardTitle className="mt-1 text-xl">
                Accepting Orders / Busy Toggle, Live Delay &amp; Active-Order Limit
              </CardTitle>
              <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                Orders enter a first-come-first-served queue. Nothing closes automatically—only Staff manually toggles Busy, adds a live delay, or resumes Accepting orders.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start">
              {resolved.kitchenDelayMinutes > 0 && (
                <Badge variant="warning" className="px-3 py-1.5 text-sm tabular-nums">
                  +{resolved.kitchenDelayMinutes}m Live Delay
                </Badge>
              )}
              <Badge
                variant={resolved.queueStatus === 'ACCEPTING' ? 'success' : 'danger'}
                className="px-3 py-1.5 text-sm"
              >
                {resolved.queueStatus === 'ACCEPTING' ? 'ACCEPTING ORDERS' : 'BUSY (PAUSED)'}
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0 space-y-6">
          {/* Manual Accepting / Busy Big Tablet Buttons */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Button
              type="button"
              size="staff"
              variant={resolved.queueStatus === 'ACCEPTING' ? 'default' : 'outline'}
              disabled={saving}
              onClick={() => handleSaveControls('ACCEPTING')}
              className="h-auto py-4 justify-start text-left"
            >
              {saving ? (
                <Loader2 className="h-5 w-5 animate-spin shrink-0" />
              ) : (
                <PlayCircle className="h-6 w-6 shrink-0" />
              )}
              <div>
                <p className="font-heading text-base font-bold">
                  Accepting Orders
                </p>
                <p className="text-xs font-normal opacity-90">
                  Students can place instant queue &amp; advance orders normally
                </p>
              </div>
            </Button>

            <Button
              type="button"
              size="staff"
              variant={resolved.queueStatus === 'BUSY' ? 'destructive' : 'outline'}
              disabled={saving}
              onClick={() => handleSaveControls('BUSY')}
              className="h-auto py-4 justify-start text-left"
            >
              {saving ? (
                <Loader2 className="h-5 w-5 animate-spin shrink-0" />
              ) : (
                <PauseOctagon className="h-6 w-6 shrink-0" />
              )}
              <div>
                <p className="font-heading text-base font-bold">
                  Mark Kitchen Busy
                </p>
                <p className="text-xs font-normal opacity-90">
                  Temporarily pause new student checkouts while clearing backlog
                </p>
              </div>
            </Button>
          </div>

          {/* Kitchen-Wide Pre-Booking Delay Controls */}
          <div className="rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <AlarmClockPlus className="h-4 w-4 text-[#FF8A3D]" />
                <span>Live Pre-Booking Kitchen Delay (Broadcast to Menu &amp; Checkout)</span>
              </div>
              <span className="font-mono text-xs font-bold text-[#B45309] dark:text-[#FBBF24] tabular-nums">
                Active: +{resolved.kitchenDelayMinutes} min
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {[0, 5, 10, 15].map((mins) => (
                <Button
                  key={mins}
                  type="button"
                  size="staff"
                  variant={resolved.kitchenDelayMinutes === mins ? 'accent' : 'outline'}
                  disabled={saving}
                  onClick={() => handleSaveControls(resolved.queueStatus, mins)}
                >
                  {mins === 0 ? 'No Delay (0m)' : `+${mins} min`}
                </Button>
              ))}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1">
                <Label htmlFor="queue-delay-note">
                  Delay Note Shown Before Checkout (optional)
                </Label>
                <Input
                  id="queue-delay-note"
                  value={delayNoteDraft}
                  onChange={(e) => setDelayNoteDraft(e.target.value)}
                  placeholder="e.g. Fresh tawa batch heating up (+5m)"
                  maxLength={160}
                />
              </div>
              <Button
                type="button"
                size="staff"
                variant="outline"
                disabled={saving}
                onClick={() => handleSaveControls(resolved.queueStatus)}
              >
                Save Delay Note
              </Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="queue-busy-reason">
                Busy Notice Shown to Students (optional)
              </Label>
              <Input
                id="queue-busy-reason"
                value={busyReasonDraft}
                onChange={(e) => setBusyReasonDraft(e.target.value)}
                placeholder="e.g. Clearing 15-order rush — reopening in ~8 min"
                maxLength={160}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="queue-active-limit">
                Manual Active-Order Warning Limit
              </Label>
              <div className="flex gap-2">
                <Input
                  id="queue-active-limit"
                  type="number"
                  min={1}
                  max={5000}
                  value={limitDraft}
                  onChange={(e) =>
                    setLimitDraft(
                      Math.max(1, Math.min(5000, Number(e.target.value) || 30))
                    )
                  }
                  className="tabular-nums font-semibold"
                />
                <Button
                  type="button"
                  size="staff"
                  variant="outline"
                  disabled={saving}
                  onClick={() => handleSaveControls(resolved.queueStatus)}
                >
                  Save Limit
                </Button>
              </div>
            </div>
          </div>

          {/* Live Load Indicator (Visual Warning Only — Never Auto-Closes) */}
          <div
            className={`rounded-2xl border p-4 space-y-3 ${
              isOverLimit
                ? 'border-[#F59E0B]/60 bg-[#F59E0B]/10'
                : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                {isOverLimit ? (
                  <AlertTriangle className="h-4 w-4 text-[#B45309] dark:text-[#FBBF24]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-[#2F9E44]" />
                )}
                <span>Active Kitchen Load vs. Manual Limit</span>
              </div>
              <span className="font-mono text-base font-bold tabular-nums">
                {displayedActive} / {effectiveLimit} ({ratioPct}%)
              </span>
            </div>

            <div className="h-3 w-full overflow-hidden rounded-full bg-[var(--mealo-border)]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isOverLimit ? 'bg-[#EF4444]' : ratioPct >= 80 ? 'bg-[#F59E0B]' : 'bg-[#2F9E44]'
                }`}
                style={{ width: `${Math.min(100, ratioPct)}%` }}
              />
            </div>

            <p className="text-xs text-[var(--mealo-muted)]">
              {isOverLimit
                ? 'Warning: Active orders meet or exceed your manual limit. Nothing closes automatically—tap "Mark Kitchen Busy" above if you want to pause new incoming orders.'
                : 'Visual load monitor only. Kitchen stays open until you manually switch to Busy.'}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
