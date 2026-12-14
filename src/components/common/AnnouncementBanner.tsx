'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Info, Megaphone, X } from 'lucide-react';
import { subscribeActiveAnnouncementsForRole } from '@/lib/firebase/adminOpsService';
import type { AnnouncementDoc, UserRole } from '@/types/firestore';

export function AnnouncementBanner({ role }: { role: UserRole }) {
  const [announcements, setAnnouncements] = useState<AnnouncementDoc[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    const unsub = subscribeActiveAnnouncementsForRole(
      role,
      setAnnouncements,
      () => {}
    );
    return () => unsub();
  }, [role]);

  const visible = announcements.filter((a) => !dismissedIds.includes(a.id));
  if (visible.length === 0) return null;

  return (
    <section
      aria-label="Campus canteen announcements"
      className="space-y-2.5"
    >
      {visible.map((ann) => {
        const isEmergency = ann.severity === 'EMERGENCY';
        const isWarning = ann.severity === 'WARNING';

        const containerClasses = isEmergency
          ? 'border-[#EF4444]/45 bg-[#EF4444]/10 text-[#991B1B] dark:text-[#FCA5A5]'
          : isWarning
            ? 'border-[#F59E0B]/45 bg-[#F59E0B]/10 text-[#92400E] dark:text-[#FCD34D]'
            : 'border-[#2F9E44]/35 bg-[#2F9E44]/10 text-[var(--mealo-charcoal)]';

        const Icon = isEmergency
          ? AlertTriangle
          : isWarning
            ? Megaphone
            : Info;

        return (
          <div
            key={ann.id}
            role={isEmergency ? 'alert' : 'region'}
            aria-label={ann.title}
            className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${containerClasses}`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <p className="font-heading text-sm font-bold">
                  {ann.title}
                </p>
                <p className="mt-0.5 text-xs opacity-90">{ann.message}</p>
              </div>
            </div>
            <button
              type="button"
              aria-label={`Dismiss announcement ${ann.title}`}
              onClick={() =>
                setDismissedIds((prev) =>
                  prev.includes(ann.id) ? prev : [...prev, ann.id]
                )
              }
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </section>
  );
}
