'use client';

import { arrayUnion, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { app, db, firebaseConfig } from '@/lib/firebase/client';

export interface FcmRegistrationResult {
  permission: NotificationPermission | 'unsupported';
  token: string | null;
  vapidConfigured: boolean;
  reason?: string;
}

export async function isWebPushSupported(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  try {
    return await isSupported();
  } catch {
    return false;
  }
}

export async function registerUserFcmPush(uid: string): Promise<FcmRegistrationResult> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      permission: 'unsupported',
      token: null,
      vapidConfigured: false,
      reason: 'Browser notifications are not supported on this device.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    return {
      permission,
      token: null,
      vapidConfigured: Boolean(process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY),
      reason: 'Notification permission was denied in browser settings.',
    };
  }

  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim() || '';
  const supported = await isWebPushSupported();
  if (!supported || !vapidKey || !('serviceWorker' in navigator)) {
    return {
      permission,
      token: null,
      vapidConfigured: Boolean(vapidKey),
      reason: !vapidKey
        ? 'Browser notifications enabled. Live in-app & desktop alerts are active (configure NEXT_PUBLIC_FIREBASE_VAPID_KEY for background FCM push).'
        : 'Service worker push is unavailable in this browser context.',
    };
  }

  try {
    const encodedConfig = encodeURIComponent(JSON.stringify(firebaseConfig));
    const registration = await navigator.serviceWorker.register(
      `/firebase-messaging-sw.js?config=${encodedConfig}`
    );
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });

    if (token) {
      const profileRef = doc(db, 'users', uid, 'private', 'profile');
      const snap = await getDoc(profileRef);
      if (snap.exists()) {
        const existingTokens = (snap.data().fcmTokens as string[] | undefined) ?? [];
        if (!existingTokens.includes(token) && existingTokens.length < 10) {
          await updateDoc(profileRef, {
            fcmTokens: arrayUnion(token),
            updatedAt: serverTimestamp(),
          });
        }
      }
      return { permission, token, vapidConfigured: true };
    }

    return {
      permission,
      token: null,
      vapidConfigured: true,
      reason: 'No FCM registration token was returned by the browser.',
    };
  } catch (err) {
    return {
      permission,
      token: null,
      vapidConfigured: true,
      reason: err instanceof Error ? err.message : 'Unable to register FCM token.',
    };
  }
}

export async function subscribeForegroundFcmMessages(
  onPayload: (payload: MessagePayload) => void
): Promise<() => void> {
  const supported = await isWebPushSupported();
  if (!supported) {
    return () => {};
  }
  try {
    const messaging = getMessaging(app);
    return onMessage(messaging, onPayload);
  } catch {
    return () => {};
  }
}
