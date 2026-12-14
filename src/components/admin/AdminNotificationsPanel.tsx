'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  canRetryPushEvent,
  DEFAULT_NOTIFICATION_TEMPLATES,
  isMandatoryNotificationEvent,
  MAX_PUSH_RETRY_ATTEMPTS,
  NOTIFICATION_EVENT_TYPES,
  renderBilingualNotification,
  type NotificationEventType,
} from '@/lib/domain/notifications';
import {
  adminSaveNotificationTemplate,
  emitNotificationEvent,
  retryNotificationEventPush,
  subscribeNotificationTemplates,
  subscribeRecentNotificationEvents,
} from '@/lib/firebase/notificationService';
import type {
  NotificationDeliveryStatus,
  NotificationEventDoc,
  NotificationTemplateDoc,
} from '@/types/firestore';

type DeliveryFilter = 'ALL' | NotificationDeliveryStatus;

const SAMPLE_VARIABLES: Record<string, string | number> = {
  tokenNumber: 'ML-1042',
  mode: 'Advance',
  totalAmount: 145,
  etaText: 'Ready ~12:40 PM',
  itemName: 'Masala Dosa',
  slotTime: '12:45 PM',
  refundAmount: 145,
  reason: 'Class schedule changed',
  delayMinutes: 5,
  foodWasteKg: 14.5,
  wastewaterLitres: 32,
  shift: 1,
  collectedWeightKg: 17.8,
  collectedLitres: 32,
  collectorName: 'Eco Team',
  estimatedWeightKg: 14.5,
  varianceKg: 3.3,
  variancePercent: 23,
};

function getDeliveryBadgeVariant(
  status: NotificationEventDoc['deliveryStatus']
): 'success' | 'warning' | 'danger' | 'neutral' {
  switch (status) {
    case 'SENT':
      return 'success';
    case 'PENDING':
    case 'RETRYING':
      return 'warning';
    case 'FAILED':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function AdminNotificationsPanel({
  adminUid,
  adminName,
}: {
  adminUid: string;
  adminName: string;
}) {
  const [templates, setTemplates] = useState<
    Record<NotificationEventType, NotificationTemplateDoc> | null
  >(null);
  const [events, setEvents] = useState<NotificationEventDoc[]>([]);
  const [selectedEvent, setSelectedEvent] =
    useState<NotificationEventType>('READY');

  const [titleEn, setTitleEn] = useState(DEFAULT_NOTIFICATION_TEMPLATES.READY.titleEn);
  const [titleHi, setTitleHi] = useState(DEFAULT_NOTIFICATION_TEMPLATES.READY.titleHi);
  const [bodyEn, setBodyEn] = useState(DEFAULT_NOTIFICATION_TEMPLATES.READY.bodyEn);
  const [bodyHi, setBodyHi] = useState(DEFAULT_NOTIFICATION_TEMPLATES.READY.bodyHi);
  const [savingTpl, setSavingTpl] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [simulatingRetry, setSimulatingRetry] = useState(false);
  const [deliveryFilter, setDeliveryFilter] = useState<DeliveryFilter>('ALL');

  const deliveryStats = useMemo(() => {
    const total = events.length;
    const sent = events.filter((e) => e.deliveryStatus === 'SENT').length;
    const retrying = events.filter(
      (e) => e.deliveryStatus === 'PENDING' || e.deliveryStatus === 'RETRYING'
    ).length;
    const failed = events.filter((e) => e.deliveryStatus === 'FAILED').length;
    const skipped = events.filter(
      (e) => e.deliveryStatus === 'SKIPPED_DISABLED'
    ).length;
    const successRate =
      total > 0 ? Math.round((sent / total) * 100) : 100;
    return { total, sent, retrying, failed, skipped, successRate };
  }, [events]);

  const filteredEvents = useMemo(() => {
    if (deliveryFilter === 'ALL') return events;
    return events.filter((e) => e.deliveryStatus === deliveryFilter);
  }, [events, deliveryFilter]);

  useEffect(() => {
    const unsubTpls = subscribeNotificationTemplates(setTemplates);
    const unsubEvts = subscribeRecentNotificationEvents(setEvents);
    return () => {
      unsubTpls();
      unsubEvts();
    };
  }, []);

  useEffect(() => {
    const def = DEFAULT_NOTIFICATION_TEMPLATES[selectedEvent];
    const current = templates?.[selectedEvent];
    setTitleEn(current?.titleEn ?? def.titleEn);
    setTitleHi(current?.titleHi ?? def.titleHi);
    setBodyEn(current?.bodyEn ?? def.bodyEn);
    setBodyHi(current?.bodyHi ?? def.bodyHi);
  }, [selectedEvent, templates]);

  const previewCopy = useMemo(
    () =>
      renderBilingualNotification({
        eventType: selectedEvent,
        variables: SAMPLE_VARIABLES,
        customTemplate: {
          titleEn,
          titleHi,
          bodyEn,
          bodyHi,
        },
      }),
    [selectedEvent, titleEn, titleHi, bodyEn, bodyHi]
  );

  const selectedDefaults = DEFAULT_NOTIFICATION_TEMPLATES[selectedEvent];

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTpl(true);
    try {
      await adminSaveNotificationTemplate({
        eventType: selectedEvent,
        titleEn,
        titleHi,
        bodyEn,
        bodyHi,
        adminUid,
        adminName,
      });
      toast.success(`Saved EN/HI template for ${selectedEvent}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save template');
    } finally {
      setSavingTpl(false);
    }
  };

  const handleResetDefault = () => {
    setTitleEn(selectedDefaults.titleEn);
    setTitleHi(selectedDefaults.titleHi);
    setBodyEn(selectedDefaults.bodyEn);
    setBodyHi(selectedDefaults.bodyHi);
  };

  const handleRetryPush = async (
    evt: NotificationEventDoc,
    forceSucceed: boolean
  ) => {
    setRetryingId(evt.id);
    try {
      const res = await retryNotificationEventPush({
        event: evt,
        forceSucceed,
      });
      if (res.deliveryStatus === 'SENT') {
        toast.success(
          `Push delivered on attempt ${res.retryCount}/${MAX_PUSH_RETRY_ATTEMPTS}`
        );
      } else if (res.deliveryStatus === 'FAILED') {
        toast.error(
          `Push permanently FAILED after ${MAX_PUSH_RETRY_ATTEMPTS} attempts`
        );
      } else {
        toast.warning(
          `Push retry scheduled (${res.retryCount}/${MAX_PUSH_RETRY_ATTEMPTS})`
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setRetryingId(null);
    }
  };

  const handleCreateRetryDemo = async () => {
    setSimulatingRetry(true);
    try {
      const res = await emitNotificationEvent({
        eventType: selectedEvent,
        actorUid: adminUid,
        recipientUid: adminUid,
        targetRole: 'user',
        simulatePushFailure: true,
        linkPath: '/admin',
        variables: SAMPLE_VARIABLES,
      });
      toast.info(`Created test push retry event (${res.eventId})`, {
        description:
          'Attempt 1/3 logged as failed. Use Retry or Fail Next in the log below.',
      });
    } finally {
      setSimulatingRetry(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-5 mealo-card-shadow">
        <div>
          <h2 className="font-heading text-xl font-bold">
            Bilingual Notification Templates (EN / HI) &amp; 3x Push Delivery
          </h2>
          <p className="mt-1 text-sm text-[var(--mealo-muted)]">
            Customize all 12 event templates in English and Hindi. READY and CANCELLED_REFUND alerts remain locked mandatory.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href="/display" target="_blank">
            <ExternalLink className="h-4 w-4 text-[#2F9E44]" />
            <span>Open Counter Display (/display)</span>
          </Link>
        </Button>
      </div>

      {/* Template Master-Detail Editor */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-4 lg:col-span-4">
          <CardHeader className="p-0 pb-3">
            <CardTitle className="text-sm font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
              12 Notification Events
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 space-y-1.5">
            {NOTIFICATION_EVENT_TYPES.map((evt) => {
              const def = DEFAULT_NOTIFICATION_TEMPLATES[evt];
              const isSelected = evt === selectedEvent;
              const mandatory = isMandatoryNotificationEvent(evt);
              return (
                <button
                  key={evt}
                  type="button"
                  onClick={() => setSelectedEvent(evt)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition-colors ${
                    isSelected
                      ? 'border-[#2F9E44] bg-[#2F9E44]/10 font-semibold text-[var(--mealo-charcoal)]'
                      : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]/60 hover:bg-[var(--mealo-cream)]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate">{def.labelEn}</p>
                    <p className="truncate text-[11px] text-[var(--mealo-muted)]">
                      {def.labelHi}
                    </p>
                  </div>
                  {mandatory && (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#2F9E44]" />
                  )}
                </button>
              );
            })}
          </CardContent>
        </Card>

        <Card className="p-6 lg:col-span-8">
          <CardHeader className="p-0 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-lg">
                  {selectedDefaults.labelEn} · {selectedDefaults.labelHi}
                </CardTitle>
                <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                  Placeholders:{' '}
                  <span className="font-mono">
                    {selectedDefaults.placeholders
                      .map((p) => `{{${p}}}`)
                      .join(', ')}
                  </span>
                </p>
              </div>
              {selectedDefaults.mandatory && (
                <Badge variant="success">
                  <Lock className="h-3 w-3" />
                  <span>Mandatory Event</span>
                </Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <form onSubmit={handleSaveTemplate} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-title-en">English Title</Label>
                  <Input
                    id="tpl-title-en"
                    value={titleEn}
                    onChange={(e) => setTitleEn(e.target.value)}
                    maxLength={120}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-title-hi">Hindi Title (हिंदी शीर्षक)</Label>
                  <Input
                    id="tpl-title-hi"
                    value={titleHi}
                    onChange={(e) => setTitleHi(e.target.value)}
                    maxLength={120}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-body-en">English Body</Label>
                  <textarea
                    id="tpl-body-en"
                    rows={3}
                    value={bodyEn}
                    onChange={(e) => setBodyEn(e.target.value)}
                    maxLength={300}
                    required
                    className="w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 py-2 text-sm text-[var(--mealo-charcoal)] focus:outline-none focus:ring-2 focus:ring-[#2F9E44]"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tpl-body-hi">Hindi Body (हिंदी संदेश)</Label>
                  <textarea
                    id="tpl-body-hi"
                    rows={3}
                    value={bodyHi}
                    onChange={(e) => setBodyHi(e.target.value)}
                    maxLength={300}
                    required
                    className="w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 py-2 text-sm text-[var(--mealo-charcoal)] focus:outline-none focus:ring-2 focus:ring-[#2F9E44]"
                  />
                </div>
              </div>

              {/* Rendered Live Preview */}
              <div className="grid gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4 sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
                    EN Live Preview
                  </p>
                  <p className="mt-1 text-sm font-bold">{previewCopy.titleEn}</p>
                  <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                    {previewCopy.bodyEn}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mealo-muted)]">
                    HI Live Preview
                  </p>
                  <p className="mt-1 text-sm font-bold">{previewCopy.titleHi}</p>
                  <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                    {previewCopy.bodyHi}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResetDefault}
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Load Default</span>
                </Button>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={simulatingRetry}
                    onClick={() => void handleCreateRetryDemo()}
                  >
                    <Send className="h-4 w-4 text-[#FF8A3D]" />
                    <span>Test Failed Push (3x Retry)</span>
                  </Button>
                  <Button type="submit" disabled={savingTpl}>
                    {savingTpl ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    <span>Save EN/HI Template</span>
                  </Button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Notification Delivery Report Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Delivery Rate
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#2F9E44] tabular-nums">
            {deliveryStats.successRate}%
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Sent / Delivered
          </p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {deliveryStats.sent}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Pending / Retrying
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#FF8A3D] tabular-nums">
            {deliveryStats.retrying}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Failed (3/3 Exhausted)
          </p>
          <p className="mt-1 font-heading text-2xl font-bold text-[#B91C1C] dark:text-[#F87171] tabular-nums">
            {deliveryStats.failed}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-[var(--mealo-muted)]">
            Opted Out / Skipped
          </p>
          <p className="mt-1 font-heading text-2xl font-bold tabular-nums">
            {deliveryStats.skipped}
          </p>
        </Card>
      </div>

      {/* Unique Event & 3x Retry Pipeline Log */}
      <Card className="p-6">
        <CardHeader className="p-0 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-lg">
                Notification Delivery Report &amp; 3-Attempt Retry Log
              </CardTitle>
              <p className="mt-0.5 text-xs text-[var(--mealo-muted)]">
                Every status change stores a unique event ID and retries failed FCM pushes up to 3 times.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  'ALL',
                  'SENT',
                  'RETRYING',
                  'FAILED',
                  'PENDING',
                  'SKIPPED_DISABLED',
                ] as DeliveryFilter[]
              ).map((st) => (
                <Button
                  key={st}
                  type="button"
                  size="sm"
                  variant={deliveryFilter === st ? 'default' : 'outline'}
                  onClick={() => setDeliveryFilter(st)}
                >
                  {st === 'SKIPPED_DISABLED' ? 'SKIPPED' : st}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--mealo-border)] p-6 text-center text-sm text-[var(--mealo-muted)]">
              No notification events match this delivery filter.
            </div>
          ) : (
            <div className="divide-y divide-[var(--mealo-border)] rounded-xl border border-[var(--mealo-border)]">
              {filteredEvents.map((evt) => {
                const retryAllowed = canRetryPushEvent({
                  deliveryStatus: evt.deliveryStatus,
                  retryCount: evt.retryCount,
                  maxRetries: evt.maxRetries,
                });
                return (
                  <div
                    key={evt.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getDeliveryBadgeVariant(evt.deliveryStatus)}>
                          {evt.deliveryStatus}
                        </Badge>
                        <span className="font-mono text-xs font-semibold text-[#2F9E44]">
                          {evt.eventType}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--mealo-muted)]">
                          ID: {evt.id} · Attempts {evt.retryCount}/{evt.maxRetries || 3}
                        </span>
                      </div>
                      <p className="text-sm font-semibold">{evt.titleEn}</p>
                      <p className="text-xs text-[var(--mealo-muted)]">
                        {evt.bodyEn}
                      </p>
                      {evt.lastError && (
                        <p className="flex items-center gap-1 text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{evt.lastError}</span>
                        </p>
                      )}
                    </div>

                    {retryAllowed && (
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={retryingId === evt.id}
                          onClick={() => void handleRetryPush(evt, false)}
                        >
                          <span>Simulate Fail Next</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={retryingId === evt.id}
                          onClick={() => void handleRetryPush(evt, true)}
                        >
                          {retryingId === evt.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          <span>Retry Push ({evt.retryCount + 1}/3)</span>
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
    </div>
  );
}
