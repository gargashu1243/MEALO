import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

const app = initializeApp();
const FIRESTORE_DB_ID =
  'ai-studio-mealosmartsustai-4e4cdbf5-48e1-469f-834d-87b0dfd1aba3';
const db = getFirestore(app, FIRESTORE_DB_ID);
const messaging = getMessaging(app);

const MAX_RETRIES = 3;
const MANDATORY_EVENTS = new Set(['READY', 'CANCELLED_REFUND']);

interface NotificationEventPayload {
  id: string;
  dedupeKey: string;
  eventType: string;
  targetRole: 'user' | 'staff' | 'collector' | 'admin' | 'student_broadcast';
  recipientUid: string;
  orderId?: string;
  tokenNumber?: string;
  linkPath?: string;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  deliveryStatus: 'PENDING' | 'RETRYING' | 'SENT' | 'FAILED' | 'SKIPPED_DISABLED';
  retryCount: number;
  maxRetries: number;
  attemptLogs?: Array<{
    attempt: number;
    status: 'SENT' | 'FAILED';
    error?: string;
    attemptedAtMs: number;
  }>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryBackoffMs(attempt: number): number {
  if (attempt <= 1) return 2000;
  if (attempt === 2) return 6000;
  return 15000;
}

async function resolveTargetUserIds(
  event: NotificationEventPayload
): Promise<string[]> {
  if (event.targetRole === 'user') {
    return event.recipientUid ? [event.recipientUid] : [];
  }

  const roleFilter =
    event.targetRole === 'student_broadcast'
      ? 'student'
      : event.targetRole;

  const snap = await db
    .collection('users')
    .where('role', '==', roleFilter)
    .where('status', 'in', ['approved', 'ACTIVE'])
    .limit(200)
    .get();

  return snap.docs.map((d) => d.id);
}

async function collectTokensForUsers(uids: string[]): Promise<string[]> {
  const tokenSet = new Set<string>();
  const batchSize = 20;

  for (let i = 0; i < uids.length; i += batchSize) {
    const slice = uids.slice(i, i + batchSize);
    const profiles = await Promise.all(
      slice.map((uid) =>
        db.collection('users').doc(uid).collection('private').doc('profile').get()
      )
    );
    for (const snap of profiles) {
      if (!snap.exists) continue;
      const data = snap.data() as { fcmTokens?: unknown } | undefined;
      if (Array.isArray(data?.fcmTokens)) {
        for (const t of data.fcmTokens) {
          if (typeof t === 'string' && t.length > 0) {
            tokenSet.add(t);
          }
        }
      }
    }
  }

  return Array.from(tokenSet);
}

async function processSingleNotificationEvent(
  eventRef: FirebaseFirestore.DocumentReference,
  event: NotificationEventPayload
): Promise<void> {
  if (event.deliveryStatus === 'SENT' || event.deliveryStatus === 'SKIPPED_DISABLED') {
    return;
  }

  // Enforce user preferences (READY & CANCELLED_REFUND are ALWAYS mandatory)
  if (event.targetRole === 'user' && !MANDATORY_EVENTS.has(event.eventType)) {
    const prefSnap = await db
      .collection('notification_preferences')
      .doc(event.recipientUid)
      .get();
    if (prefSnap.exists) {
      const prefData = prefSnap.data() as {
        enabledEvents?: Record<string, boolean>;
        pushEnabled?: boolean;
      };
      if (prefData.enabledEvents?.[event.eventType] === false) {
        await eventRef.update({
          deliveryStatus: 'SKIPPED_DISABLED',
          updatedAt: FieldValue.serverTimestamp(),
        });
        return;
      }
    }
  }

  // Ensure matching in-app notification document exists
  const notifId = `notif-${event.id}`;
  const notifRef = db.collection('notifications').doc(notifId);
  const notifSnap = await notifRef.get();
  if (!notifSnap.exists) {
    await notifRef.set({
      id: notifId,
      eventId: event.id,
      eventType: event.eventType,
      targetRole: event.targetRole,
      userId: event.recipientUid,
      ...(event.orderId ? { orderId: event.orderId } : {}),
      ...(event.tokenNumber ? { tokenNumber: event.tokenNumber } : {}),
      ...(event.linkPath ? { linkPath: event.linkPath } : {}),
      titleEn: event.titleEn.slice(0, 120),
      titleHi: event.titleHi.slice(0, 120),
      bodyEn: event.bodyEn.slice(0, 300),
      bodyHi: event.bodyHi.slice(0, 300),
      isRead: false,
      readByUids: [],
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  const targetUids = await resolveTargetUserIds(event);
  const tokens = await collectTokensForUsers(targetUids);

  if (tokens.length === 0) {
    // In-app notification was created cleanly; mark SENT without external push token errors
    await eventRef.update({
      deliveryStatus: 'SENT',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return;
  }

  const attemptLogs = Array.isArray(event.attemptLogs)
    ? [...event.attemptLogs]
    : [];
  let retriesUsed = event.retryCount ?? 0;

  while (retriesUsed < MAX_RETRIES) {
    const attemptNumber = retriesUsed + 1;
    try {
      const response = await messaging.sendEachForMulticast({
        tokens,
        notification: {
          title: event.titleEn,
          body: event.bodyEn,
        },
        data: {
          eventId: event.id,
          eventType: event.eventType,
          orderId: event.orderId ?? '',
          tokenNumber: event.tokenNumber ?? '',
          linkPath: event.linkPath ?? '/student/orders',
          titleHi: event.titleHi,
          bodyHi: event.bodyHi,
        },
      });

      if (response.successCount > 0 || response.failureCount === 0) {
        attemptLogs.push({
          attempt: attemptNumber,
          status: 'SENT',
          attemptedAtMs: Date.now(),
        });
        await eventRef.update({
          deliveryStatus: 'SENT',
          retryCount: retriesUsed,
          attemptLogs: attemptLogs.slice(-MAX_RETRIES),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return;
      }

      const firstErr =
        response.responses.find((r) => !r.success)?.error?.message ??
        'FCM multicast delivery returned zero successes';
      throw new Error(firstErr);
    } catch (err) {
      retriesUsed = attemptNumber;
      const errMsg =
        err instanceof Error ? err.message.slice(0, 220) : 'Push send failed';
      attemptLogs.push({
        attempt: attemptNumber,
        status: 'FAILED',
        error: errMsg,
        attemptedAtMs: Date.now(),
      });

      const exhausted = retriesUsed >= MAX_RETRIES;
      await eventRef.update({
        deliveryStatus: exhausted ? 'FAILED' : 'RETRYING',
        retryCount: retriesUsed,
        attemptLogs: attemptLogs.slice(-MAX_RETRIES),
        lastError: errMsg,
        nextRetryAt: Timestamp.fromMillis(Date.now() + retryBackoffMs(retriesUsed)),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (exhausted) {
        return;
      }
      await sleep(retryBackoffMs(retriesUsed));
    }
  }
}

export const dispatchNotificationEvent = onDocumentCreated(
  {
    document: 'notification_events/{eventId}',
    database: FIRESTORE_DB_ID,
    region: 'asia-south1',
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const data = snap.data() as NotificationEventPayload;
    await processSingleNotificationEvent(snap.ref, data);
  }
);

export const retryFailedNotificationEvents = onSchedule(
  {
    schedule: 'every 1 minutes',
    region: 'asia-south1',
  },
  async () => {
    const snap = await db
      .collection('notification_events')
      .where('deliveryStatus', '==', 'RETRYING')
      .where('nextRetryAt', '<=', Timestamp.now())
      .limit(25)
      .get();

    for (const docSnap of snap.docs) {
      const data = docSnap.data() as NotificationEventPayload;
      if ((data.retryCount ?? 0) < MAX_RETRIES) {
        await processSingleNotificationEvent(docSnap.ref, data);
      }
    }
  }
);

export const sendPickupReminders10m = onSchedule(
  {
    schedule: 'every 1 minutes',
    region: 'asia-south1',
  },
  async () => {
    const nowMs = Date.now();
    const tenMinFromNow = Timestamp.fromMillis(nowMs + 10.5 * 60_000);
    const nowTs = Timestamp.fromMillis(nowMs);

    const snap = await db
      .collection('orders')
      .where('mode', '==', 'PRE_ORDER')
      .where('status', 'in', ['PLACED', 'ACCEPTED', 'PREPARING'])
      .limit(100)
      .get();

    for (const orderDoc of snap.docs) {
      const ord = orderDoc.data() as {
        id: string;
        userId: string;
        tokenNumber: string;
        slotStartTime?: Timestamp;
        slotEndTime?: Timestamp;
      };
      if (!ord.slotStartTime) continue;
      if (
        ord.slotStartTime.toMillis() > nowTs.toMillis() &&
        ord.slotStartTime.toMillis() <= tenMinFromNow.toMillis()
      ) {
        const eventId = `evt-rem10-${ord.id}`;
        const evtRef = db.collection('notification_events').doc(eventId);
        const existing = await evtRef.get();
        if (existing.exists) continue;

        const slotLabel = ord.slotStartTime
          .toDate()
          .toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

        await evtRef.set({
          id: eventId,
          dedupeKey: `rem10-${ord.id}`,
          eventType: 'PICKUP_REMINDER_10M',
          targetRole: 'user',
          recipientUid: ord.userId,
          orderId: ord.id,
          tokenNumber: ord.tokenNumber,
          linkPath: `/student/orders?orderId=${ord.id}`,
          titleEn: `10-Min Pickup Reminder · ${ord.tokenNumber}`,
          titleHi: `10-मिनट पिकअप रिमाइंडर · ${ord.tokenNumber}`,
          bodyEn: `Your pre-order slot (${slotLabel}) starts in ~10 minutes. Head near the canteen counter.`,
          bodyHi: `आपका प्री-ऑर्डर स्लॉट (${slotLabel}) लगभग 10 मिनट में शुरू होगा। कैंटीन काउंटर के पास पहुँचें।`,
          deliveryStatus: 'PENDING',
          retryCount: 0,
          maxRetries: MAX_RETRIES,
          createdBy: 'system',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
  }
);
