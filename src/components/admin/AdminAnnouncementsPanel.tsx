'use client';

import React, { useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Loader2,
  Megaphone,
  Send,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  adminCreateAnnouncement,
  adminDeleteAnnouncement,
  adminToggleAnnouncement,
  subscribeAnnouncementsAdmin,
} from '@/lib/firebase/adminOpsService';
import type {
  AnnouncementDoc,
  AnnouncementSeverity,
  AnnouncementTargetRole,
} from '@/types/firestore';

function formatTs(ts?: { toDate: () => Date }): string {
  if (!ts?.toDate) return '—';
  return ts.toDate().toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminAnnouncementsPanel({
  adminUid,
  adminName,
}: {
  adminUid: string;
  adminName: string;
}) {
  const [items, setItems] = useState<AnnouncementDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState<AnnouncementSeverity>('INFO');
  const [targetRole, setTargetRole] = useState<AnnouncementTargetRole>('ALL');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeAnnouncementsAdmin(
      (rows) => {
        setItems(rows);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, []);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await adminCreateAnnouncement({
        title,
        message,
        severity,
        targetRole,
        adminUid,
        adminName,
      });
      toast.success('Announcement published live');
      setTitle('');
      setMessage('');
      setSeverity('INFO');
      setTargetRole('ALL');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to publish announcement'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (ann: AnnouncementDoc) => {
    setBusyId(ann.id);
    try {
      await adminToggleAnnouncement({
        announcement: ann,
        active: !ann.active,
        adminUid,
        adminName,
      });
      toast.success(
        ann.active ? 'Announcement archived' : 'Announcement re-activated'
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to update announcement'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await adminDeleteAnnouncement(id);
      toast.success('Announcement removed');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to remove announcement'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="p-6 lg:col-span-5">
        <CardHeader className="p-0 pb-4">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Megaphone className="h-5 w-5 text-[#2F9E44]" />
            <span>Broadcast Campus Notice</span>
          </CardTitle>
          <p className="mt-1 text-xs text-[var(--mealo-muted)]">
            Active announcements appear at the top of targeted Student, Kitchen Staff, and Eco Collector dashboards in real time.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <form onSubmit={handlePublish} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ann-title">Headline</Label>
              <Input
                id="ann-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Special Zero-Waste Millet Thali Today"
                minLength={2}
                maxLength={100}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ann-severity">Severity</Label>
                <select
                  id="ann-severity"
                  value={severity}
                  onChange={(e) =>
                    setSeverity(e.target.value as AnnouncementSeverity)
                  }
                  className="h-10 w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
                >
                  <option value="INFO">Info (Green)</option>
                  <option value="WARNING">Warning (Amber)</option>
                  <option value="EMERGENCY">Emergency (Red)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ann-audience">Audience</Label>
                <select
                  id="ann-audience"
                  value={targetRole}
                  onChange={(e) =>
                    setTargetRole(e.target.value as AnnouncementTargetRole)
                  }
                  className="h-10 w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 text-sm"
                >
                  <option value="ALL">All Portals</option>
                  <option value="student">Students Only</option>
                  <option value="staff">Kitchen Staff Only</option>
                  <option value="collector">Eco Collectors Only</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ann-message">Message</Label>
              <textarea
                id="ann-message"
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Share break timing updates, counter instructions, or sustainability milestones..."
                minLength={2}
                maxLength={500}
                required
                className="w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 py-2 text-sm text-[var(--mealo-charcoal)] focus:outline-none focus:ring-2 focus:ring-[#2F9E44]"
              />
            </div>

            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>Publish Live Notice</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="p-6 lg:col-span-7">
        <CardHeader className="p-0 pb-4">
          <CardTitle className="text-lg">
            Active &amp; Archived Announcements ({items.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-24 rounded-2xl" />
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--mealo-border)] py-12 text-center text-sm text-[var(--mealo-muted)]">
              No announcements published yet. Create one on the left to notify campus portals.
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((ann) => {
                const busy = busyId === ann.id;
                return (
                  <div
                    key={ann.id}
                    className={`rounded-2xl border p-4 space-y-2 ${
                      ann.active
                        ? 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
                        : 'border-[var(--mealo-border)] bg-[var(--mealo-surface)] opacity-65'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            variant={
                              ann.severity === 'EMERGENCY'
                                ? 'danger'
                                : ann.severity === 'WARNING'
                                  ? 'warning'
                                  : 'success'
                            }
                          >
                            {ann.severity}
                          </Badge>
                          <span className="text-xs font-semibold text-[var(--mealo-muted)]">
                            {ann.targetRole === 'ALL'
                              ? 'All Portals'
                              : `${ann.targetRole.toUpperCase()} Portal`}
                          </span>
                          <span className="text-xs text-[var(--mealo-muted)]">
                            · {ann.active ? 'Live' : 'Archived'}
                          </span>
                        </div>
                        <p className="mt-1 font-heading text-base font-bold">
                          {ann.title}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleToggle(ann)}
                        >
                          {ann.active ? (
                            <>
                              <Archive className="h-3.5 w-3.5" />
                              <span>Archive</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5 text-[#2F9E44]" />
                              <span>Activate</span>
                            </>
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          aria-label={`Delete ${ann.title}`}
                          onClick={() => handleDelete(ann.id)}
                          className="text-[#B91C1C] dark:text-[#F87171]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <p className="text-sm text-[var(--mealo-charcoal)]">
                      {ann.message}
                    </p>
                    <p className="text-[11px] text-[var(--mealo-muted)] tabular-nums">
                      By {ann.createdByName} · {formatTs(ann.createdAt)}
                    </p>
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
