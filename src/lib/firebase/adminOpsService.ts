'use client';

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import { calculateRefundAmount, roundCurrency } from '@/lib/domain/cancellation';
import { getCapacityAlertLevel } from '@/lib/domain/slots';
import {
  emitNotificationEvent,
  syncCounterDisplayToken,
} from '@/lib/firebase/notificationService';
import {
  buildQueueCounterMutation,
  estimateOrderOwnPrepMinutes,
  isOrderCountedInQueue,
} from '@/lib/firebase/queueHelpers';
import { computeReadyDurationMinutes } from '@/lib/firebase/publicMetricsService';
import type {
  AnnouncementDoc,
  AnnouncementSeverity,
  AnnouncementTargetRole,
  AuditLogDoc,
  OrderDoc,
  PaymentDoc,
  PublicMetricsDoc,
  QueueStateDoc,
  TimeSlotDoc,
  UserRole,
  WalletDoc,
} from '@/types/firestore';

function createId(prefix: string): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

function normalizeName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').trim().slice(0, 80);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export function subscribeAllOrdersAdmin(
  onData: (orders: OrderDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'orders'),
    orderBy('createdAt', 'desc'),
    limit(200)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as OrderDoc));
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'orders');
    }
  );
}

export function subscribeAuditLogsAdmin(
  limitCount: number = 200,
  onData: (logs: AuditLogDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'audit_logs'),
    orderBy('createdAt', 'desc'),
    limit(limitCount)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as AuditLogDoc));
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'audit_logs');
    }
  );
}

export async function fetchAuditLogsAdmin(
  limitCount: number = 200
): Promise<AuditLogDoc[]> {
  const snap = await getDocs(
    query(
      collection(db, 'audit_logs'),
      orderBy('createdAt', 'desc'),
      limit(limitCount)
    )
  );
  return snap.docs.map((d) => d.data() as AuditLogDoc);
}

export function subscribeAnnouncementsAdmin(
  onData: (items: AnnouncementDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'announcements'),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as AnnouncementDoc));
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'announcements');
    }
  );
}

export function subscribeActiveAnnouncementsForRole(
  role: UserRole,
  onData: (items: AnnouncementDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const allowedTargets = role === 'admin' ? ['ALL', 'student', 'staff', 'collector'] : ['ALL', role];
  const q = query(
    collection(db, 'announcements'),
    where('active', '==', true),
    where('targetRole', 'in', allowedTargets),
    limit(20)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => d.data() as AnnouncementDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function adminCreateAnnouncement(params: {
  title: string;
  message: string;
  severity: AnnouncementSeverity;
  targetRole: AnnouncementTargetRole;
  adminUid: string;
  adminName: string;
}): Promise<string> {
  const cleanTitle = params.title.trim().slice(0, 100);
  const cleanMessage = params.message.trim().slice(0, 500);
  if (cleanTitle.length < 2 || cleanMessage.length < 2) {
    throw new Error('Announcement title and message must each be at least 2 characters.');
  }

  const id = createId('ann');
  const auditId = createId('aud');
  const safeAdmin = normalizeName(params.adminName, 'Canteen Admin');
  const batch = writeBatch(db);

  batch.set(doc(db, 'announcements', id), {
    id,
    title: cleanTitle,
    message: cleanMessage,
    severity: params.severity,
    targetRole: params.targetRole,
    active: true,
    createdBy: params.adminUid,
    createdByName: safeAdmin,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'audit_logs', auditId), {
    id: auditId,
    actorId: params.adminUid,
    actorName: safeAdmin,
    actorRole: 'admin',
    action: 'ANNOUNCEMENT_PUBLISHED',
    targetCollection: 'announcements',
    targetId: id,
    summary: `Published [${params.severity}] notice for ${params.targetRole}: ${cleanTitle}`,
    newValue: cleanMessage.slice(0, 240),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`);
  }
}

export async function adminToggleAnnouncement(params: {
  announcement: AnnouncementDoc;
  active: boolean;
  adminUid: string;
  adminName: string;
}): Promise<void> {
  const { announcement, active, adminUid, adminName } = params;
  const safeAdmin = normalizeName(adminName, 'Canteen Admin');
  const batch = writeBatch(db);
  const auditId = createId('aud');

  batch.update(doc(db, 'announcements', announcement.id), {
    active,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'audit_logs', auditId), {
    id: auditId,
    actorId: adminUid,
    actorName: safeAdmin,
    actorRole: 'admin',
    action: 'ANNOUNCEMENT_UPDATED',
    targetCollection: 'announcements',
    targetId: announcement.id,
    summary: `${active ? 'Activated' : 'Archived'} notice: ${announcement.title}`,
    beforeStatus: announcement.active ? 'ACTIVE' : 'INACTIVE',
    afterStatus: active ? 'ACTIVE' : 'INACTIVE',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `announcements/${announcement.id}`
    );
  }
}

export async function adminDeleteAnnouncement(announcementId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'announcements', announcementId));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `announcements/${announcementId}`
    );
  }
}

export async function adminManualOverrideOrder(params: {
  orderId: string;
  action: 'FORCE_READY' | 'FORCE_CANCEL_REFUND';
  reason: string;
  refundPercent?: number;
  readyExpiryMinutes?: number;
  adminUid: string;
  adminName: string;
  auditAction?: 'ORDER_ADMIN_OVERRIDE' | 'EMERGENCY_BULK_CANCEL';
}): Promise<{ refundedAmount: number; tokenNumber: string }> {
  const {
    orderId,
    action,
    reason,
    refundPercent = 100,
    readyExpiryMinutes = 20,
    adminUid,
    adminName,
    auditAction = 'ORDER_ADMIN_OVERRIDE',
  } = params;

  const trimmedReason = reason.trim().slice(0, 240);
  if (trimmedReason.length < 3) {
    throw new Error('Provide an override reason (at least 3 characters).');
  }

  const orderRef = doc(db, 'orders', orderId);
  const queueRef = doc(db, 'queue_state', 'live');
  const metricsRef = doc(db, 'public_metrics', 'canteen');
  const refundId = createId('ref');
  const refundRef = doc(db, 'refunds', refundId);
  const wtxId = createId('wtx');
  const wtxRef = doc(db, 'wallet_transactions', wtxId);
  const auditId = createId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);
  const safeAdmin = normalizeName(adminName, 'Canteen Admin');

  try {
    let postEffectMeta: {
      orderId: string;
      tokenNumber: string;
      mode: OrderDoc['mode'];
      userId: string;
      orderChannel?: OrderDoc['orderChannel'];
      wasReady: boolean;
      refundedAmount: number;
      slotText: string;
      itemSummary: string;
    } | null = null;

    const result = await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('Order not found.');
      }
      const liveOrder = orderSnap.data() as OrderDoc;

      if (['CANCELLED', 'EXPIRED', 'PICKED_UP'].includes(liveOrder.status)) {
        throw new Error(
          `Order ${liveOrder.tokenNumber} is already ${liveOrder.status}.`
        );
      }

      const itemSummary = liveOrder.items
        .map((i) => `${i.qty}x ${i.name}`)
        .join(', ');
      const slotText = liveOrder.neededByTime?.toDate
        ? `Needed by ${liveOrder.neededByTime.toDate().toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}`
        : liveOrder.slotStartTime?.toDate
          ? liveOrder.slotStartTime.toDate().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })
          : `${liveOrder.etaMinMinutes ?? 6}-${liveOrder.etaMaxMinutes ?? 10} min`;

      const countsInQueue = isOrderCountedInQueue(liveOrder);

      if (action === 'FORCE_READY') {
        if (liveOrder.status === 'READY') {
          throw new Error(`Order ${liveOrder.tokenNumber} is already READY.`);
        }
        const [forceReadyQueueSnap, metricsSnap] = await Promise.all([
          countsInQueue ? tx.get(queueRef) : Promise.resolve(null),
          tx.get(metricsRef),
        ]);
        const expiryMs =
          Date.now() + Math.max(5, Math.min(120, readyExpiryMinutes)) * 60_000;
        tx.update(orderRef, {
          status: 'READY',
          readyAt: serverTimestamp(),
          expiresAt: Timestamp.fromMillis(expiryMs),
          lastStatusChangedBy: adminUid,
          updatedAt: serverTimestamp(),
        });

        if (
          countsInQueue &&
          forceReadyQueueSnap &&
          forceReadyQueueSnap.exists()
        ) {
          const ownPrep = estimateOrderOwnPrepMinutes(liveOrder.items);
          const mutation = buildQueueCounterMutation({
            current: forceReadyQueueSnap.data() as QueueStateDoc,
            deltaActiveOrders: 0,
            deltaPrepMinutes: -ownPrep,
            deltaItems: { items: liveOrder.items, direction: -1 },
          });
          tx.update(queueRef, mutation.payload);
        }

        const readyMins =
          computeReadyDurationMinutes(
            liveOrder.createdAt?.toMillis?.(),
            Date.now()
          ) ??
          (liveOrder.etaMinMinutes && liveOrder.etaMinMinutes > 0
            ? liveOrder.etaMinMinutes
            : 1);
        const existingMetrics =
          metricsSnap && metricsSnap.exists()
            ? (metricsSnap.data() as PublicMetricsDoc)
            : null;
        if (existingMetrics) {
          tx.update(metricsRef, {
            readyOrdersCount: (existingMetrics.readyOrdersCount ?? 0) + 1,
            totalReadyMinutes:
              Math.round(((existingMetrics.totalReadyMinutes ?? 0) + readyMins) * 10) / 10,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(metricsRef, {
            id: 'canteen',
            totalOrders: 1,
            readyOrdersCount: 1,
            totalReadyMinutes: readyMins,
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(auditRef, {
          id: auditId,
          actorId: adminUid,
          actorName: safeAdmin,
          actorRole: 'admin',
          action: auditAction,
          targetCollection: 'orders',
          targetId: liveOrder.id,
          summary: `Admin override marked ${liveOrder.tokenNumber} READY (${trimmedReason})`,
          beforeStatus: liveOrder.status,
          afterStatus: 'READY',
          newValue: trimmedReason,
          createdAt: serverTimestamp(),
        });

        postEffectMeta = {
          orderId: liveOrder.id,
          tokenNumber: liveOrder.tokenNumber,
          mode: liveOrder.mode,
          userId: liveOrder.userId,
          orderChannel: liveOrder.orderChannel,
          wasReady: false,
          refundedAmount: 0,
          slotText,
          itemSummary,
        };
        return { refundedAmount: 0, tokenNumber: liveOrder.tokenNumber };
      }

      // FORCE_CANCEL_REFUND
      const slotRef =
        liveOrder.mode === 'PRE_ORDER' && liveOrder.slotId
          ? doc(db, 'time_slots', liveOrder.slotId)
          : null;
      const paymentRef = liveOrder.paymentId
        ? doc(db, 'payments', liveOrder.paymentId)
        : null;
      const walletRef = doc(db, 'wallets', liveOrder.userId);

      const [slotSnap, queueSnap, paymentSnap, walletSnap] = await Promise.all([
        slotRef ? tx.get(slotRef) : Promise.resolve(null),
        countsInQueue ? tx.get(queueRef) : Promise.resolve(null),
        paymentRef ? tx.get(paymentRef) : Promise.resolve(null),
        tx.get(walletRef),
      ]);

      const wasPaid = liveOrder.paymentStatus === 'PAID';
      const refundAmount = wasPaid
        ? calculateRefundAmount(liveOrder.totalAmount, refundPercent)
        : 0;

      const orderPatch: Record<string, unknown> = {
        status: 'CANCELLED',
        cancelledBy: adminUid,
        cancelledAt: serverTimestamp(),
        cancelReason: trimmedReason,
        refundStatus: wasPaid && refundAmount > 0 ? 'REFUNDED' : 'NOT_APPLICABLE',
        updatedAt: serverTimestamp(),
      };
      if (wasPaid && refundAmount > 0) {
        orderPatch.refundId = refundId;
      }
      tx.update(orderRef, orderPatch);

      if (slotRef && slotSnap && slotSnap.exists()) {
        const slot = slotSnap.data() as TimeSlotDoc;
        if (slot.bookedCount > 0) {
          const nextBooked = slot.bookedCount - 1;
          tx.update(slotRef, {
            bookedCount: nextBooked,
            alertLevel: getCapacityAlertLevel(nextBooked, slot.onlineCapacity),
            updatedAt: serverTimestamp(),
            updatedBy: adminUid,
          });
        }
      }

      if (countsInQueue && queueSnap && queueSnap.exists()) {
        const isStillPreparing = ['PLACED', 'ACCEPTED', 'PREPARING'].includes(
          liveOrder.status
        );
        const ownPrep = isStillPreparing
          ? estimateOrderOwnPrepMinutes(liveOrder.items)
          : 0;
        const mutation = buildQueueCounterMutation({
          current: queueSnap.data() as QueueStateDoc,
          deltaActiveOrders: -1,
          deltaPrepMinutes: -ownPrep,
          deltaItems: isStillPreparing
            ? { items: liveOrder.items, direction: -1 }
            : undefined,
        });
        tx.update(queueRef, mutation.payload);
      }

      if (paymentRef && paymentSnap && paymentSnap.exists()) {
        const payDoc = paymentSnap.data() as PaymentDoc;
        if (payDoc.status === 'PAID' || payDoc.status === 'PENDING_COUNTER') {
          tx.update(paymentRef, {
            status: wasPaid && refundAmount > 0 ? 'REFUNDED' : 'CANCELLED',
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (wasPaid && refundAmount > 0 && liveOrder.orderChannel !== 'WALK_IN') {
        const refundPayload: Record<string, unknown> = {
          id: refundId,
          orderId: liveOrder.id,
          tokenNumber: liveOrder.tokenNumber,
          userId: liveOrder.userId,
          studentName: normalizeName(liveOrder.studentName, 'Campus Student'),
          originalMethod: liveOrder.paymentMethod ?? 'CAMPUS_WALLET',
          refundMethod: 'CAMPUS_WALLET',
          amount: refundAmount,
          reason: trimmedReason,
          status: 'COMPLETED',
          processedBy: adminUid,
          processedByRole: 'admin',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (liveOrder.paymentId) {
          refundPayload.paymentId = liveOrder.paymentId;
        }
        tx.set(refundRef, refundPayload);

        const existingWallet = walletSnap.exists()
          ? (walletSnap.data() as WalletDoc)
          : null;
        const nextBalance = roundCurrency(
          (existingWallet?.balance ?? 0) + refundAmount
        );
        const nextRefunded = roundCurrency(
          (existingWallet?.totalRefunded ?? 0) + refundAmount
        );

        if (existingWallet) {
          tx.update(walletRef, {
            balance: nextBalance,
            totalRefunded: nextRefunded,
            lastRefundId: refundId,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(walletRef, {
            uid: liveOrder.userId,
            balance: refundAmount,
            totalRecharged: 0,
            totalSpent: 0,
            totalRefunded: refundAmount,
            lastRefundId: refundId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        tx.set(wtxRef, {
          id: wtxId,
          userId: liveOrder.userId,
          type: 'REFUND',
          amount: refundAmount,
          balanceAfter: nextBalance,
          referenceId: refundId,
          description: `Admin override refund (${refundPercent}%) for ${liveOrder.tokenNumber}`,
          createdAt: serverTimestamp(),
        });
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: adminUid,
        actorName: safeAdmin,
        actorRole: 'admin',
        action: auditAction,
        targetCollection: 'orders',
        targetId: liveOrder.id,
        summary:
          wasPaid && refundAmount > 0
            ? `Admin cancelled ${liveOrder.tokenNumber} & refunded ₹${refundAmount} (${trimmedReason})`
            : `Admin cancelled ${liveOrder.tokenNumber} (${trimmedReason})`,
        beforeStatus: liveOrder.status,
        afterStatus: 'CANCELLED',
        newValue: trimmedReason,
        createdAt: serverTimestamp(),
      });

      postEffectMeta = {
        orderId: liveOrder.id,
        tokenNumber: liveOrder.tokenNumber,
        mode: liveOrder.mode,
        userId: liveOrder.userId,
        orderChannel: liveOrder.orderChannel,
        wasReady: liveOrder.status === 'READY',
        refundedAmount: refundAmount,
        slotText,
        itemSummary,
      };

      return { refundedAmount: refundAmount, tokenNumber: liveOrder.tokenNumber };
    });

    if (postEffectMeta) {
      const meta = postEffectMeta as {
        orderId: string;
        tokenNumber: string;
        mode: OrderDoc['mode'];
        userId: string;
        orderChannel?: OrderDoc['orderChannel'];
        wasReady: boolean;
        refundedAmount: number;
        slotText: string;
        itemSummary: string;
      };

      if (action === 'FORCE_READY') {
        void syncCounterDisplayToken({
          orderId: meta.orderId,
          tokenNumber: meta.tokenNumber,
          mode: meta.mode,
          status: 'READY',
          readyAtMs: Date.now(),
          expiresAtMs:
            Date.now() + Math.max(5, Math.min(120, readyExpiryMinutes)) * 60_000,
        });
        if (meta.orderChannel !== 'WALK_IN') {
          void emitNotificationEvent({
            eventType: 'READY',
            actorUid: adminUid,
            recipientUid: meta.userId,
            orderId: meta.orderId,
            tokenNumber: meta.tokenNumber,
            orderStatus: 'READY',
            linkPath: `/student/orders?orderId=${meta.orderId}`,
            variables: {
              tokenNumber: meta.tokenNumber,
              itemName: meta.itemSummary,
              slotTime: meta.slotText,
              etaText: meta.slotText,
            },
          });
        }
      } else {
        if (meta.wasReady) {
          void syncCounterDisplayToken({
            orderId: meta.orderId,
            tokenNumber: meta.tokenNumber,
            mode: meta.mode,
            status: 'CANCELLED',
          });
        }
        if (meta.orderChannel !== 'WALK_IN') {
          void emitNotificationEvent({
            eventType: 'CANCELLED_REFUND',
            actorUid: adminUid,
            recipientUid: meta.userId,
            orderId: meta.orderId,
            tokenNumber: meta.tokenNumber,
            orderStatus: 'CANCELLED',
            linkPath: `/student/wallet`,
            deterministicEventId: `evt-cancel-${meta.orderId}`,
            variables: {
              tokenNumber: meta.tokenNumber,
              refundAmount: meta.refundedAmount,
              reason: trimmedReason,
            },
          });
        }
      }
    }

    return result;
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('Missing or insufficient permissions')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function adminEmergencyBulkCancelRefund(params: {
  orders: OrderDoc[];
  reason: string;
  refundPercent: number;
  pauseOrders: boolean;
  publishAnnouncement: boolean;
  adminUid: string;
  adminName: string;
}): Promise<{
  processedCount: number;
  failedCount: number;
  totalRefunded: number;
}> {
  const {
    orders,
    reason,
    refundPercent,
    pauseOrders,
    publishAnnouncement,
    adminUid,
    adminName,
  } = params;

  const trimmedReason = reason.trim().slice(0, 240);
  if (trimmedReason.length < 3) {
    throw new Error('Provide an emergency cancellation reason (min 3 characters).');
  }

  let processedCount = 0;
  let failedCount = 0;
  let totalRefunded = 0;

  for (const ord of orders) {
    if (!['PLACED', 'ACCEPTED', 'PREPARING', 'READY'].includes(ord.status)) {
      continue;
    }
    try {
      const res = await adminManualOverrideOrder({
        orderId: ord.id,
        action: 'FORCE_CANCEL_REFUND',
        reason: trimmedReason,
        refundPercent,
        adminUid,
        adminName,
        auditAction: 'EMERGENCY_BULK_CANCEL',
      });
      processedCount += 1;
      totalRefunded = roundCurrency(totalRefunded + res.refundedAmount);
    } catch {
      failedCount += 1;
    }
  }

  if (pauseOrders) {
    try {
      await updateDoc(doc(db, 'canteen_settings', 'default'), {
        emergencyOrdersPaused: true,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Settings doc may not have been initialized yet; ignore silently if uninitialized
    }
  }

  if (publishAnnouncement) {
    await adminCreateAnnouncement({
      title: 'Emergency Kitchen Notice & Refunds',
      message: `${trimmedReason}. Affected active orders (${processedCount}) have been cancelled with ${refundPercent}% Campus Wallet refund.`,
      severity: 'EMERGENCY',
      targetRole: 'ALL',
      adminUid,
      adminName,
    });
  }

  return { processedCount, failedCount, totalRefunded };
}
