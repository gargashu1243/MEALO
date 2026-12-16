'use client';

import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import {
  canRetryPushEvent,
  createDefaultEnabledMap,
  DEFAULT_NOTIFICATION_TEMPLATES,
  enforceMandatoryPreferences,
  getPushRetryDelayMs,
  isEventEnabledForUser,
  isMandatoryNotificationEvent,
  MAX_PUSH_RETRY_ATTEMPTS,
  renderBilingualNotification,
  type NotificationEnabledMap,
  type NotificationEventType,
  type NotificationTargetRole,
} from '@/lib/domain/notifications';
import type {
  CounterDisplayDoc,
  NotificationDoc,
  NotificationEventDoc,
  NotificationPreferencesDoc,
  NotificationTemplateDoc,
  OrderMode,
  OrderStatus,
  PushAttemptLog,
  UserRole,
} from '@/types/firestore';

function createRandomId(prefix: string): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

export async function emitNotificationEvent(params: {
  eventType: NotificationEventType;
  actorUid: string;
  recipientUid: string;
  targetRole?: NotificationTargetRole;
  variables: Record<string, string | number | undefined | null>;
  orderId?: string;
  tokenNumber?: string;
  orderStatus?: OrderStatus;
  linkPath?: string;
  dedupeKey?: string;
  deterministicEventId?: string;
  simulatePushFailure?: boolean;
}): Promise<{ eventId: string; skippedByUserPreference: boolean }> {
  const {
    eventType,
    actorUid,
    recipientUid,
    targetRole = DEFAULT_NOTIFICATION_TEMPLATES[eventType].defaultTargetRole,
    variables,
    orderId,
    tokenNumber,
    orderStatus,
    linkPath,
    dedupeKey,
    deterministicEventId,
    simulatePushFailure = false,
  } = params;

  const eventId = deterministicEventId ?? createRandomId('evt');
  const resolvedDedupeKey = (dedupeKey ?? eventId).slice(0, 160);
  const eventRef = doc(db, 'notification_events', eventId);

  try {
    if (deterministicEventId) {
      const existingSnap = await getDoc(eventRef);
      if (existingSnap.exists()) {
        return { eventId, skippedByUserPreference: false };
      }
    }

    // Check recipient preferences (READY and CANCELLED_REFUND can NEVER be disabled)
    let allowedByUser = true;
    let recipientHasPushTokens = false;
    if (targetRole === 'user' && recipientUid) {
      const [prefSnap, privateSnap] = await Promise.all([
        getDoc(doc(db, 'notification_preferences', recipientUid)).catch(() => null),
        recipientUid === actorUid
          ? getDoc(doc(db, 'users', recipientUid, 'private', 'profile')).catch(
              () => null
            )
          : Promise.resolve(null),
      ]);
      if (prefSnap && prefSnap.exists()) {
        const prefData = prefSnap.data() as NotificationPreferencesDoc;
        allowedByUser = isEventEnabledForUser(eventType, prefData.enabledEvents);
      }
      if (privateSnap && privateSnap.exists()) {
        const tokens = privateSnap.data()?.fcmTokens as unknown;
        recipientHasPushTokens = Array.isArray(tokens) && tokens.length > 0;
      }
    }

    // Load active Admin template (or fallback to built-in EN/HI copy)
    const tplSnap = await getDoc(doc(db, 'notification_templates', eventType)).catch(
      () => null
    );
    const customTpl =
      tplSnap && tplSnap.exists()
        ? (tplSnap.data() as NotificationTemplateDoc)
        : null;

    const copy = renderBilingualNotification({
      eventType,
      variables,
      customTemplate: customTpl,
    });

    const batch = writeBatch(db);
    const notifId = `notif-${eventId}`;
    const notifRef = doc(db, 'notifications', notifId);

    let initialStatus: NotificationEventDoc['deliveryStatus'] = 'SENT';
    let initialRetryCount = 0;
    let initialLogs: PushAttemptLog[] = [
      { attempt: 1, status: 'SENT', attemptedAtMs: Date.now() },
    ];
    let lastError: string | undefined;

    if (!allowedByUser) {
      initialStatus = 'SKIPPED_DISABLED';
      initialLogs = [];
    } else if (simulatePushFailure) {
      initialStatus = 'RETRYING';
      initialRetryCount = 1;
      lastError = 'Simulated FCM push transport error';
      initialLogs = [
        {
          attempt: 1,
          status: 'FAILED',
          error: lastError,
          attemptedAtMs: Date.now(),
        },
      ];
    } else if (recipientHasPushTokens) {
      // Cloud Function onDocumentCreated picks up PENDING and sends FCM multicast (with 3x retry)
      initialStatus = 'PENDING';
      initialLogs = [];
    }

    const eventPayload: Record<string, unknown> = {
      id: eventId,
      dedupeKey: resolvedDedupeKey,
      eventType,
      targetRole,
      recipientUid,
      titleEn: copy.titleEn,
      titleHi: copy.titleHi,
      bodyEn: copy.bodyEn,
      bodyHi: copy.bodyHi,
      deliveryStatus: initialStatus,
      retryCount: initialRetryCount,
      maxRetries: MAX_PUSH_RETRY_ATTEMPTS,
      attemptLogs: initialLogs,
      createdBy: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (orderId) eventPayload.orderId = orderId;
    if (tokenNumber) eventPayload.tokenNumber = tokenNumber;
    if (linkPath) eventPayload.linkPath = linkPath;
    if (lastError) eventPayload.lastError = lastError;
    if (initialStatus === 'RETRYING') {
      eventPayload.nextRetryAt = Timestamp.fromMillis(
        Date.now() + getPushRetryDelayMs(1)
      );
    }

    batch.set(eventRef, eventPayload);

    if (allowedByUser) {
      const notifPayload: Record<string, unknown> = {
        id: notifId,
        eventId,
        eventType,
        targetRole,
        userId: recipientUid,
        titleEn: copy.titleEn,
        titleHi: copy.titleHi,
        bodyEn: copy.bodyEn,
        bodyHi: copy.bodyHi,
        isRead: false,
        readByUids: [],
        createdAt: serverTimestamp(),
      };
      if (orderId) notifPayload.orderId = orderId;
      if (tokenNumber) notifPayload.tokenNumber = tokenNumber;
      if (orderStatus) notifPayload.status = orderStatus;
      if (linkPath) notifPayload.linkPath = linkPath;

      batch.set(notifRef, notifPayload);
    }

    await batch.commit();
    return { eventId, skippedByUserPreference: !allowedByUser };
  } catch (err) {
    // Notifications should never break primary checkout/kitchen mutations if a secondary dispatch fails
    console.warn('[Mealo] Notification emit skipped:', err);
    return { eventId, skippedByUserPreference: false };
  }
}

export async function retryNotificationEventPush(params: {
  event: NotificationEventDoc;
  forceSucceed?: boolean;
}): Promise<{ deliveryStatus: NotificationEventDoc['deliveryStatus']; retryCount: number }> {
  const { event, forceSucceed = true } = params;
  if (
    !canRetryPushEvent({
      deliveryStatus: event.deliveryStatus,
      retryCount: event.retryCount,
      maxRetries: event.maxRetries,
    })
  ) {
    return {
      deliveryStatus: event.deliveryStatus,
      retryCount: event.retryCount,
    };
  }

  const nextAttempt = event.retryCount + 1;
  const logs = [...(event.attemptLogs ?? [])];
  const succeeded = forceSucceed;
  const errMsg = succeeded ? undefined : `Push delivery failed on attempt ${nextAttempt}`;

  logs.push({
    attempt: nextAttempt,
    status: succeeded ? 'SENT' : 'FAILED',
    ...(errMsg ? { error: errMsg } : {}),
    attemptedAtMs: Date.now(),
  });

  const nextStatus: NotificationEventDoc['deliveryStatus'] = succeeded
    ? 'SENT'
    : nextAttempt >= MAX_PUSH_RETRY_ATTEMPTS
      ? 'FAILED'
      : 'RETRYING';

  const patch: Record<string, unknown> = {
    deliveryStatus: nextStatus,
    retryCount: nextAttempt,
    attemptLogs: logs.slice(-MAX_PUSH_RETRY_ATTEMPTS),
    updatedAt: serverTimestamp(),
  };
  if (errMsg) {
    patch.lastError = errMsg;
  }
  if (nextStatus === 'RETRYING') {
    patch.nextRetryAt = Timestamp.fromMillis(
      Date.now() + getPushRetryDelayMs(nextAttempt)
    );
  }

  try {
    await updateDoc(doc(db, 'notification_events', event.id), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notification_events/${event.id}`);
  }

  return { deliveryStatus: nextStatus, retryCount: nextAttempt };
}

export async function syncCounterDisplayToken(params: {
  orderId: string;
  tokenNumber: string;
  mode: OrderMode;
  status: 'READY' | 'PICKED_UP' | 'CANCELLED' | 'EXPIRED';
  readyAtMs?: number;
  expiresAtMs?: number;
}): Promise<void> {
  const { orderId, tokenNumber, mode, status, readyAtMs, expiresAtMs } = params;
  const ref = doc(db, 'counter_display', orderId);
  try {
    const payload: Record<string, unknown> = {
      orderId,
      tokenNumber,
      mode,
      status,
      readyAt: Timestamp.fromMillis(readyAtMs ?? Date.now()),
      updatedAt: serverTimestamp(),
    };
    if (expiresAtMs) {
      payload.expiresAt = Timestamp.fromMillis(expiresAtMs);
    }
    await setDoc(ref, payload, { merge: true });
  } catch (err) {
    console.warn('[Mealo] counter_display sync skipped:', err);
  }
}

export function subscribeCounterDisplayReadyTokens(
  onData: (tokens: CounterDisplayDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'counter_display'),
    where('status', '==', 'READY'),
    limit(60)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => d.data() as CounterDisplayDoc);
      rows.sort(
        (a, b) => (b.readyAt?.toMillis?.() ?? 0) - (a.readyAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'counter_display');
    }
  );
}

export function subscribeNotificationsForUser(
  uid: string,
  role: UserRole,
  onData: (notifications: NotificationDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!uid || !role) {
    onData([]);
    return () => {};
  }

  let personalRows: NotificationDoc[] = [];
  let roleRows: NotificationDoc[] = [];
  let adminExtraRows: NotificationDoc[] = [];

  const emitMerged = () => {
    const byId = new Map<string, NotificationDoc>();
    for (const row of [...personalRows, ...roleRows, ...adminExtraRows]) {
      byId.set(row.id, row);
    }
    const merged = Array.from(byId.values()).sort(
      (a, b) =>
        (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
    );
    onData(merged.slice(0, 60));
  };

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'notifications'),
        where('userId', '==', uid),
        limit(40)
      ),
      (snap) => {
        personalRows = snap.docs.map((d) => d.data() as NotificationDoc);
        emitMerged();
      },
      (err) => {
        if (onError) onError(err);
      }
    )
  );

  if (role === 'student') {
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'notifications'),
          where('targetRole', '==', 'student_broadcast'),
          limit(20)
        ),
        (snap) => {
          roleRows = snap.docs.map((d) => d.data() as NotificationDoc);
          emitMerged();
        },
        () => {}
      )
    );
  } else if (role === 'staff' || role === 'collector') {
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'notifications'),
          where('targetRole', '==', role),
          limit(30)
        ),
        (snap) => {
          roleRows = snap.docs.map((d) => d.data() as NotificationDoc);
          emitMerged();
        },
        () => {}
      )
    );
  } else if (role === 'admin') {
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'notifications'),
          orderBy('createdAt', 'desc'),
          limit(45)
        ),
        (snap) => {
          adminExtraRows = snap.docs.map((d) => d.data() as NotificationDoc);
          emitMerged();
        },
        () => {}
      )
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export function isNotificationUnreadForUser(
  notif: NotificationDoc,
  uid: string
): boolean {
  if (notif.targetRole === 'user') {
    return !notif.isRead;
  }
  return !(notif.readByUids ?? []).includes(uid) && !notif.isRead;
}

export async function markNotificationRead(
  notif: NotificationDoc,
  uid: string
): Promise<void> {
  if (!isNotificationUnreadForUser(notif, uid)) return;
  const ref = doc(db, 'notifications', notif.id);
  try {
    if (notif.targetRole === 'user') {
      await updateDoc(ref, {
        isRead: true,
        readAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        readByUids: arrayUnion(uid),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notif.id}`);
  }
}

export async function markAllNotificationsRead(
  notifications: NotificationDoc[],
  uid: string
): Promise<void> {
  const unread = notifications.filter((n) => isNotificationUnreadForUser(n, uid));
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  for (const n of unread.slice(0, 40)) {
    const ref = doc(db, 'notifications', n.id);
    if (n.targetRole === 'user') {
      batch.update(ref, {
        isRead: true,
        readAt: serverTimestamp(),
      });
    } else {
      batch.update(ref, {
        readByUids: arrayUnion(uid),
      });
    }
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

export function subscribeNotificationPreferences(
  uid: string,
  onData: (prefs: NotificationPreferencesDoc) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!uid) {
    return () => {};
  }
  const ref = doc(db, 'notification_preferences', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const raw = snap.data() as NotificationPreferencesDoc;
        onData({
          ...raw,
          enabledEvents: enforceMandatoryPreferences(raw.enabledEvents),
        });
      } else {
        onData({
          uid,
          enabledEvents: createDefaultEnabledMap(),
          pushEnabled: true,
          updatedAt: Timestamp.now(),
        });
      }
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.GET, `notification_preferences/${uid}`);
    }
  );
}

export async function saveNotificationPreferences(params: {
  uid: string;
  enabledEvents: Partial<NotificationEnabledMap>;
  pushEnabled: boolean;
}): Promise<NotificationEnabledMap> {
  const { uid, enabledEvents, pushEnabled } = params;
  if (!uid) {
    throw new Error('User ID is required.');
  }
  const sanitized = enforceMandatoryPreferences(enabledEvents);
  const ref = doc(db, 'notification_preferences', uid);
  try {
    await setDoc(ref, {
      uid,
      enabledEvents: sanitized,
      pushEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `notification_preferences/${uid}`);
  }
  return sanitized;
}

export function subscribeNotificationTemplates(
  onData: (templates: Record<NotificationEventType, NotificationTemplateDoc>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'notification_templates'), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const map = {} as Record<NotificationEventType, NotificationTemplateDoc>;
      for (const key of Object.keys(
        DEFAULT_NOTIFICATION_TEMPLATES
      ) as NotificationEventType[]) {
        const def = DEFAULT_NOTIFICATION_TEMPLATES[key];
        map[key] = {
          eventType: key,
          titleEn: def.titleEn,
          titleHi: def.titleHi,
          bodyEn: def.bodyEn,
          bodyHi: def.bodyHi,
          mandatory: def.mandatory,
          updatedBy: 'default',
          updatedAt: Timestamp.now(),
        };
      }
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data() as NotificationTemplateDoc;
        if (data.eventType in DEFAULT_NOTIFICATION_TEMPLATES) {
          map[data.eventType] = {
            ...data,
            mandatory: isMandatoryNotificationEvent(data.eventType),
          };
        }
      }
      onData(map);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'notification_templates');
    }
  );
}

export async function adminSaveNotificationTemplate(params: {
  eventType: NotificationEventType;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  adminUid: string;
  adminName: string;
}): Promise<void> {
  const { eventType, titleEn, titleHi, bodyEn, bodyHi, adminUid, adminName } =
    params;

  const cleanTitleEn = titleEn.trim().slice(0, 120);
  const cleanTitleHi = titleHi.trim().slice(0, 120);
  const cleanBodyEn = bodyEn.trim().slice(0, 300);
  const cleanBodyHi = bodyHi.trim().slice(0, 300);

  if (
    cleanTitleEn.length < 2 ||
    cleanTitleHi.length < 2 ||
    cleanBodyEn.length < 2 ||
    cleanBodyHi.length < 2
  ) {
    throw new Error('English and Hindi title and body must each be at least 2 characters.');
  }

  const batch = writeBatch(db);
  const tplRef = doc(db, 'notification_templates', eventType);
  const auditId = createRandomId('aud');

  batch.set(tplRef, {
    eventType,
    titleEn: cleanTitleEn,
    titleHi: cleanTitleHi,
    bodyEn: cleanBodyEn,
    bodyHi: cleanBodyHi,
    mandatory: isMandatoryNotificationEvent(eventType),
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'audit_logs', auditId), {
    id: auditId,
    actorId: adminUid,
    actorName: adminName.slice(0, 80),
    actorRole: 'admin',
    action: 'NOTIFICATION_TEMPLATE_UPDATED',
    targetCollection: 'notification_templates',
    targetId: eventType,
    summary: `Updated bilingual EN/HI notification template for ${eventType}`,
    newValue: cleanTitleEn,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `notification_templates/${eventType}`
    );
  }
}

export function subscribeRecentNotificationEvents(
  onData: (events: NotificationEventDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'notification_events'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as NotificationEventDoc));
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'notification_events');
    }
  );
}
