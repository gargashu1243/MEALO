'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Bell,
  CheckCheck,
  Clock,
  ExternalLink,
  Settings2,
} from 'lucide-react';
import { toast } from 'sonner';
import { NotificationPreferencesPanel } from '@/components/common/NotificationPreferencesPanel';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  isMandatoryNotificationEvent,
  type NotificationEventType,
} from '@/lib/domain/notifications';
import { subscribeForegroundFcmMessages } from '@/lib/firebase/messagingClient';
import {
  emitNotificationEvent,
  isNotificationUnreadForUser,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotificationsForUser,
} from '@/lib/firebase/notificationService';
import { subscribeStudentOrders } from '@/lib/firebase/orderService';
import type { NotificationDoc, OrderDoc, UserRole } from '@/types/firestore';

function formatRelativeOrClock(ts?: { toDate: () => Date }): string {
  if (!ts) return 'Just now';
  const date = ts.toDate();
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatSlotTime(ts?: { toDate: () => Date }): string {
  if (!ts) return '—';
  return ts.toDate().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getEventAccentClass(eventType: NotificationEventType): string {
  if (eventType === 'READY' || eventType === 'PICKED_UP') {
    return 'border-l-[#2F9E44]';
  }
  if (
    eventType === 'CANCELLED_REFUND' ||
    eventType === 'WEIGHT_MISMATCH' ||
    eventType === 'ITEM_UNAVAILABLE'
  ) {
    return 'border-l-[#EF4444]';
  }
  if (eventType === 'DELAY' || eventType === 'PICKUP_REMINDER_10M') {
    return 'border-l-[#FF8A3D]';
  }
  return 'border-l-[#3B82F6]';
}

export function NotificationBell({
  uid,
  role,
}: {
  uid: string;
  role: UserRole;
}) {
  const router = useRouter();
  const { locale } = useAppPreferences();
  const isHi = locale === 'hi';

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'history' | 'settings'>('history');
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [studentOrders, setStudentOrders] = useState<OrderDoc[]>([]);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef(false);
  const reminderSentRef = useRef<Set<string>>(new Set());
  const isHiRef = useRef(isHi);
  isHiRef.current = isHi;

  useEffect(() => {
    if (!uid || !role) {
      setNotifications([]);
      return;
    }

    initialLoadedRef.current = false;
    seenIdsRef.current.clear();

    const unsub = subscribeNotificationsForUser(uid, role, (rows) => {
      setNotifications(rows);

      if (!initialLoadedRef.current) {
        for (const row of rows) {
          seenIdsRef.current.add(row.id);
        }
        initialLoadedRef.current = true;
        return;
      }

      // Live in-app update toast + optional browser desktop alert for new events
      for (const row of rows) {
        if (!seenIdsRef.current.has(row.id)) {
          seenIdsRef.current.add(row.id);
          const title = isHiRef.current ? row.titleHi : row.titleEn;
          const body = isHiRef.current ? row.bodyHi : row.bodyEn;
          toast.message(title, { description: body });

          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted' &&
            document.visibilityState === 'hidden'
          ) {
            try {
              new Notification(title, {
                body,
                icon: '/icons/icon-192x192.png',
                tag: row.eventId,
              });
            } catch {
              // Ignore browser Notification fallback error
            }
          }
        }
      }
    });

    let active = true;
    let unsubFcm = () => {};
    void subscribeForegroundFcmMessages((payload) => {
      const title = payload.notification?.title ?? payload.data?.titleEn;
      const body = payload.notification?.body ?? payload.data?.bodyEn;
      if (title) {
        toast.info(title, { description: body });
      }
    }).then((cleanup) => {
      if (!active) {
        cleanup();
      } else {
        unsubFcm = cleanup;
      }
    });

    return () => {
      active = false;
      unsub();
      unsubFcm();
    };
  }, [uid, role]);

  // Background 10-minute pickup reminder watcher while student is signed in anywhere
  useEffect(() => {
    if (!uid || role !== 'student') {
      setStudentOrders([]);
      return;
    }
    const unsub = subscribeStudentOrders(uid, setStudentOrders, () => {});
    return () => unsub();
  }, [uid, role]);

  useEffect(() => {
    if (!uid || role !== 'student' || studentOrders.length === 0) return;

    const evaluateReminders = () => {
      const now = Date.now();
      for (const ord of studentOrders) {
        if (ord.mode !== 'ADVANCE' || !ord.neededByTime) continue;
        if (
          ord.status !== 'PLACED' &&
          ord.status !== 'ACCEPTED' &&
          ord.status !== 'PREPARING'
        ) {
          continue;
        }
        const diffMs = ord.neededByTime.toMillis() - now;
        if (diffMs > 0 && diffMs <= 10.5 * 60_000 && !reminderSentRef.current.has(ord.id)) {
          reminderSentRef.current.add(ord.id);
          const neededTimeText = formatSlotTime(ord.neededByTime);
          void emitNotificationEvent({
            eventType: 'PICKUP_REMINDER_10M',
            actorUid: uid,
            recipientUid: uid,
            targetRole: 'user',
            orderId: ord.id,
            tokenNumber: ord.tokenNumber,
            orderStatus: ord.status,
            linkPath: `/student/orders?orderId=${ord.id}`,
            deterministicEventId: `evt-rem10-${ord.id}`,
            dedupeKey: `rem10-${ord.id}`,
            variables: {
              tokenNumber: ord.tokenNumber,
              slotTime: neededTimeText,
            },
          });
        }
      }
    };

    evaluateReminders();
    const timer = window.setInterval(evaluateReminders, 30_000);
    return () => window.clearInterval(timer);
  }, [role, studentOrders, uid]);

  const unreadCount = useMemo(
    () =>
      uid
        ? notifications.filter((n) => isNotificationUnreadForUser(n, uid)).length
        : 0,
    [notifications, uid]
  );

  const handleOpenNotification = async (notif: NotificationDoc) => {
    if (uid) {
      await markNotificationRead(notif, uid);
    }
    if (notif.linkPath) {
      setOpen(false);
      router.push(notif.linkPath);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setTab('history');
          setOpen(true);
        }}
        aria-label={
          unreadCount > 0
            ? `${unreadCount} unread notifications`
            : 'Notifications'
        }
        className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/8 transition-colors shrink-0"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#FF8A3D] px-1 text-[11px] font-bold text-white tabular-nums shadow-sm">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl max-h-[85vh] overflow-hidden flex flex-col p-0">
          <DialogHeader className="border-b border-[var(--mealo-border)] px-6 py-4">
            <div className="flex items-center justify-between pr-8">
              <div>
                <DialogTitle className="font-heading text-lg font-bold">
                  {isHi ? 'सूचना केंद्र' : 'Notifications'}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {isHi
                    ? 'लाइव ऑर्डर, रिफंड, देरी और इको पिकअप अपडेट'
                    : 'Live order status, refunds, delays & eco waste pickup updates'}
                </DialogDescription>
              </div>
              {tab === 'history' && unreadCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void markAllNotificationsRead(notifications, uid)}
                >
                  <CheckCheck className="h-3.5 w-3.5 text-[#2F9E44]" />
                  <span>{isHi ? 'सभी पढ़ें' : 'Mark all read'}</span>
                </Button>
              )}
            </div>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === 'history'
                    ? 'bg-[#2F9E44] text-white'
                    : 'bg-[var(--mealo-cream)] text-[var(--mealo-muted)] hover:text-[var(--mealo-charcoal)]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>
                  {isHi ? 'इतिहास' : 'History'} ({notifications.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab('settings')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === 'settings'
                    ? 'bg-[#2F9E44] text-white'
                    : 'bg-[var(--mealo-cream)] text-[var(--mealo-muted)] hover:text-[var(--mealo-charcoal)]'
                }`}
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>{isHi ? 'प्राथमिकताएँ' : 'Preferences'}</span>
              </button>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5">
            {tab === 'history' ? (
              notifications.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--mealo-border)] p-8 text-center">
                  <Bell className="mx-auto h-7 w-7 text-[var(--mealo-muted)]" />
                  <p className="mt-2 font-heading text-sm font-semibold">
                    {isHi ? 'अभी कोई सूचना नहीं है' : 'No notifications yet'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--mealo-muted)]">
                    {isHi
                      ? 'ऑर्डर देने या किचन अपडेट होने पर अलर्ट यहाँ दिखेंगे।'
                      : 'Live order updates, pickup reminders, and refunds will appear here.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {notifications.map((notif) => {
                    const unread = isNotificationUnreadForUser(notif, uid);
                    const def = DEFAULT_NOTIFICATION_TEMPLATES[notif.eventType];
                    const mandatory = isMandatoryNotificationEvent(notif.eventType);
                    const title = isHi ? notif.titleHi : notif.titleEn;
                    const body = isHi ? notif.bodyHi : notif.bodyEn;

                    return (
                      <div
                        key={notif.id}
                        className={`rounded-xl border border-[var(--mealo-border)] border-l-4 p-3.5 transition-colors ${getEventAccentClass(
                          notif.eventType
                        )} ${
                          unread
                            ? 'bg-[#2F9E44]/[0.05]'
                            : 'bg-[var(--mealo-surface)] opacity-85'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOpenNotification(notif)}
                            className="flex-1 text-left"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--mealo-muted)]">
                              <span>{isHi ? def.labelHi : def.labelEn}</span>
                              {mandatory && (
                                <span className="font-semibold text-[#2F9E44]">
                                  · {isHi ? 'अनिवार्य' : 'Mandatory'}
                                </span>
                              )}
                              <span className="tabular-nums">
                                · {formatRelativeOrClock(notif.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1 text-sm font-bold text-[var(--mealo-charcoal)]">
                              {title}
                            </p>
                            <p className="mt-0.5 text-xs leading-relaxed text-[var(--mealo-muted)]">
                              {body}
                            </p>
                          </button>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {unread && (
                              <span
                                aria-label="Unread"
                                className="h-2.5 w-2.5 rounded-full bg-[#FF8A3D]"
                              />
                            )}
                            {notif.linkPath && (
                              <button
                                type="button"
                                onClick={() => void handleOpenNotification(notif)}
                                aria-label="Open link"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--mealo-border)] text-[var(--mealo-muted)] hover:text-[#2F9E44]"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <NotificationPreferencesPanel uid={uid} role={role} compact />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
