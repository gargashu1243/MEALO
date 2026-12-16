'use client';

import React, { useEffect, useState } from 'react';
import { BellRing, Check, Lock, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DEFAULT_NOTIFICATION_TEMPLATES,
  enforceMandatoryPreferences,
  isMandatoryNotificationEvent,
  NOTIFICATION_EVENT_TYPES,
  type NotificationEnabledMap,
  type NotificationEventType,
} from '@/lib/domain/notifications';
import {
  isWebPushSupported,
  registerUserFcmPush,
} from '@/lib/firebase/messagingClient';
import {
  saveNotificationPreferences,
  subscribeNotificationPreferences,
} from '@/lib/firebase/notificationService';
import type { UserRole } from '@/types/firestore';

function getRelevantEventsForRole(role?: UserRole): NotificationEventType[] {
  if (role === 'student') {
    return [
      'READY',
      'CANCELLED_REFUND',
      'PLACED',
      'ACCEPTED',
      'PREPARING',
      'PICKUP_REMINDER_10M',
      'PICKED_UP',
      'DELAY',
      'ITEM_UNAVAILABLE',
    ];
  }
  if (role === 'staff') {
    return [
      'READY',
      'CANCELLED_REFUND',
      'WASTE_RECEIVED',
      'WEIGHT_MISMATCH',
      'ITEM_UNAVAILABLE',
      'DELAY',
    ];
  }
  if (role === 'collector') {
    return ['WASTE_PICKUP', 'WASTE_RECEIVED', 'WEIGHT_MISMATCH', 'READY', 'CANCELLED_REFUND'];
  }
  return [...NOTIFICATION_EVENT_TYPES];
}

export function NotificationPreferencesPanel({
  uid,
  role,
  compact = false,
}: {
  uid: string;
  role?: UserRole;
  compact?: boolean;
}) {
  const { locale } = useAppPreferences();
  const isHi = locale === 'hi';

  const [enabledEvents, setEnabledEvents] = useState<NotificationEnabledMap>(() =>
    enforceMandatoryPreferences()
  );
  const [pushEnabled, setPushEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushPermission, setPushPermission] = useState<
    NotificationPermission | 'unsupported'
  >('default');

  useEffect(() => {
    let active = true;
    void isWebPushSupported().then((supported) => {
      if (!active) return;
      if (!supported || typeof window === 'undefined' || !('Notification' in window)) {
        setPushPermission('unsupported');
      } else {
        setPushPermission(Notification.permission);
      }
    });
    if (!uid) {
      return () => {
        active = false;
      };
    }
    const unsub = subscribeNotificationPreferences(uid, (prefs) => {
      setEnabledEvents(enforceMandatoryPreferences(prefs.enabledEvents));
      setPushEnabled(prefs.pushEnabled);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [uid]);

  const handleToggleEvent = async (evt: NotificationEventType) => {
    if (!uid) return;
    if (isMandatoryNotificationEvent(evt)) {
      toast.info(
        isHi
          ? 'READY और CANCELLED_REFUND सूचनाएँ अनिवार्य हैं और इन्हें बंद नहीं किया जा सकता।'
          : 'READY and CANCELLED_REFUND alerts are mandatory and cannot be disabled.'
      );
      return;
    }

    const nextMap = enforceMandatoryPreferences({
      ...enabledEvents,
      [evt]: !enabledEvents[evt],
    });
    setEnabledEvents(nextMap);
    setSaving(true);
    try {
      await saveNotificationPreferences({
        uid,
        enabledEvents: nextMap,
        pushEnabled,
      });
      toast.success(isHi ? 'सूचना प्राथमिकता सहेजी गई' : 'Notification preference saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save preference');
    } finally {
      setSaving(false);
    }
  };

  const handleEnablePush = async () => {
    if (!uid) return;
    setEnablingPush(true);
    try {
      const res = await registerUserFcmPush(uid);
      setPushPermission(res.permission);
      if (res.permission === 'granted') {
        await saveNotificationPreferences({
          uid,
          enabledEvents,
          pushEnabled: true,
        });
        setPushEnabled(true);
        toast.success(
          res.token
            ? isHi
              ? 'FCM पुश अलर्ट सक्रिय हो गए'
              : 'FCM background push alerts activated'
            : isHi
              ? 'ब्राउज़र अलर्ट सक्रिय हो गए'
              : 'Browser alerts activated',
          res.reason ? { description: res.reason } : undefined
        );
      } else {
        toast.warning(res.reason ?? 'Push permission not granted.');
      }
    } finally {
      setEnablingPush(false);
    }
  };

  const eventList = getRelevantEventsForRole(role);

  const innerContent = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-3.5">
        <div className="flex items-start gap-2.5">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#2F9E44]" />
          <div>
            <p className="text-sm font-semibold">
              {isHi ? 'पुश और लाइव अलर्ट स्थिति' : 'Push & Live Alert Delivery'}
            </p>
            <p className="text-xs text-[var(--mealo-muted)]">
              {pushPermission === 'granted'
                ? isHi
                  ? 'ब्राउज़र पुश अनुमति सक्रिय है · लाइव इन-ऐप अपडेट चालू'
                  : 'Browser notification permission granted · Live in-app updates active'
                : pushPermission === 'denied'
                  ? isHi
                    ? 'ब्राउज़र में अनुमति अवरुद्ध है (इन-ऐप बेल इतिहास चालू रहेगा)'
                    : 'Blocked in browser settings (live in-app bell remains active)'
                  : isHi
                    ? 'काउंटर तैयार टोकन और रिफंड अलर्ट तुरंत पाने के लिए पुश चालू करें'
                    : 'Enable push alerts for instant token ready & refund updates'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={pushPermission === 'granted' ? 'success' : 'neutral'}>
            {pushPermission === 'granted'
              ? isHi
                ? 'सक्रिय'
                : 'Granted'
              : pushPermission === 'denied'
                ? isHi
                  ? 'अवरुद्ध'
                  : 'Denied'
                : isHi
                  ? 'बंद'
                  : 'Default'}
          </Badge>
          {pushPermission !== 'granted' && pushPermission !== 'unsupported' && (
            <Button
              type="button"
              size="sm"
              onClick={handleEnablePush}
              disabled={enablingPush}
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>{isHi ? 'पुश चालू करें' : 'Enable Push'}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="divide-y divide-[var(--mealo-border)] rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)]">
        {eventList.map((evt) => {
          const def = DEFAULT_NOTIFICATION_TEMPLATES[evt];
          const mandatory = isMandatoryNotificationEvent(evt);
          const checked = mandatory ? true : Boolean(enabledEvents[evt]);

          return (
            <div
              key={evt}
              className={`flex items-start justify-between gap-4 p-3.5 ${
                mandatory ? 'bg-[#2F9E44]/[0.04]' : 'hover:bg-[var(--mealo-cream)]/60'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">
                    {isHi ? def.labelHi : def.labelEn}
                  </span>
                  {mandatory && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#2F9E44]/30 bg-[#2F9E44]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#2F9E44]">
                      <Lock className="h-3 w-3" />
                      <span>{isHi ? 'अनिवार्य' : 'Mandatory'}</span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--mealo-muted)]">
                  {isHi ? def.descriptionHi : def.descriptionEn}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={isHi ? def.labelHi : def.labelEn}
                disabled={mandatory || saving}
                onClick={() => void handleToggleEvent(evt)}
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  checked
                    ? 'border-[#2F9E44] bg-[#2F9E44]'
                    : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]'
                } ${mandatory ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-flex h-4 w-4 transform items-center justify-center rounded-full bg-white shadow transition-transform ${
                    checked ? 'translate-x-5' : 'translate-x-1'
                  }`}
                >
                  {checked && <Check className="h-2.5 w-2.5 text-[#2F9E44]" />}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );

  if (compact) {
    return innerContent;
  }

  return (
    <Card className="p-6">
      <CardHeader className="p-0 pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
            <BellRing className="h-4 w-4" />
            <span>{isHi ? 'सूचना और पुश सेटिंग्स' : 'Notification & Push Preferences'}</span>
          </div>
          <Badge variant="neutral">
            {isHi ? 'तैयार और रिफंड लॉक' : 'READY & Refund Locked'}
          </Badge>
        </div>
        <CardTitle className="mt-1 text-lg">
          {isHi
            ? 'अपने कैंटीन अलर्ट चुनें (तैयार व रिफंड हमेशा चालू)'
            : 'Choose your canteen alerts (Ready & Refund always ON)'}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">{innerContent}</CardContent>
    </Card>
  );
}
