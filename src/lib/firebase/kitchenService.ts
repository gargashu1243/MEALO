'use client';

import {
  collection,
  deleteField,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import { sortOrdersFcfs } from '@/lib/domain/kitchen';
import { calculateCartQueueEta } from '@/lib/domain/scheduling';
import { roundCurrency } from '@/lib/domain/cancellation';
import { getLocalDateKey, type CampusShiftNum } from '@/lib/domain/slots';
import { mergeDailyEcoSummaryData } from '@/lib/firebase/wasteService';
import {
  emitNotificationEvent,
  syncCounterDisplayToken,
} from '@/lib/firebase/notificationService';
import {
  buildQueueCounterMutation,
  DEFAULT_MANUAL_ACTIVE_LIMIT,
  estimateOrderOwnPrepMinutes,
  isOrderCountedInQueue,
  resolveEffectiveQueueState,
} from '@/lib/firebase/queueHelpers';
import { computeReadyDurationMinutes } from '@/lib/firebase/publicMetricsService';
import type {
  DailyEcoSummaryDoc,
  OrderDoc,
  OrderItemSnapshot,
  OrderStatus,
  PaymentDoc,
  PublicMetricsDoc,
  QueueStateDoc,
  QueueStatus,
  StudentDoc,
  UserRole,
  WalletDoc,
} from '@/types/firestore';

export interface StaffActor {
  uid: string;
  name: string;
  role: UserRole;
}

function createId(prefix: string): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

function normalizeDisplayName(
  raw: string | undefined,
  fallback: string
): string {
  const cleaned = (raw ?? '').trim().slice(0, 80);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function formatOrderEtaSummary(ord: OrderDoc): string {
  if (ord.neededByTime?.toDate) {
    return `Needed by ${ord.neededByTime.toDate().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  }
  if (ord.slotStartTime?.toDate) {
    return ord.slotStartTime.toDate().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return `${ord.etaMinMinutes ?? 6}–${ord.etaMaxMinutes ?? 10} min`;
}

export function subscribeKitchenOrders(
  onData: (orders: OrderDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ordersQuery = query(
    collection(db, 'orders'),
    orderBy('createdAt', 'desc'),
    limit(150)
  );

  return onSnapshot(
    ordersQuery,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => d.data() as OrderDoc);
      onData(sortOrdersFcfs(rows));
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'orders');
      }
    }
  );
}

const VALID_NEXT_MAP: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: 'ACCEPTED',
  ACCEPTED: 'PREPARING',
  PREPARING: 'READY',
  READY: 'PICKED_UP',
};

export async function staffTransitionOrder(params: {
  orderId: string;
  nextStatus: 'ACCEPTED' | 'PREPARING' | 'READY' | 'PICKED_UP';
  actor: StaffActor;
}): Promise<void> {
  const { orderId, nextStatus, actor } = params;
  const orderRef = doc(db, 'orders', orderId);
  const queueRef = doc(db, 'queue_state', 'live');
  const metricsRef = doc(db, 'public_metrics', 'canteen');
  const auditId = createId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);

  try {
    let transitionedOrder: OrderDoc | null = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists()) {
        throw new Error('Order no longer exists.');
      }
      const live = snap.data() as OrderDoc;
      if (
        live.mode === 'ADVANCE' &&
        live.advanceApprovalStatus === 'PENDING_APPROVAL'
      ) {
        throw new Error(
          `Advance order ${live.tokenNumber} must be Approved before entering kitchen prep.`
        );
      }

      const expectedNext = VALID_NEXT_MAP[live.status];
      if (expectedNext !== nextStatus) {
        throw new Error(
          `Cannot move order ${live.tokenNumber} from ${live.status} to ${nextStatus}.`
        );
      }

      const countsInQueue = isOrderCountedInQueue(live);
      const needsQueueUpdate =
        countsInQueue && (nextStatus === 'READY' || nextStatus === 'PICKED_UP');
      const todayKey = getLocalDateKey();
      const summaryRef = doc(db, 'daily_eco_summaries', todayKey);
      const studentRef =
        nextStatus === 'PICKED_UP' && live.orderChannel !== 'WALK_IN'
          ? doc(db, 'students', live.userId)
          : null;

      const [queueSnap, metricsSnap, summarySnap, studentSnap] = await Promise.all([
        needsQueueUpdate ? tx.get(queueRef) : Promise.resolve(null),
        nextStatus === 'READY' ? tx.get(metricsRef) : Promise.resolve(null),
        nextStatus === 'PICKED_UP' ? tx.get(summaryRef) : Promise.resolve(null),
        nextStatus === 'PICKED_UP' && studentRef
          ? tx.get(studentRef)
          : Promise.resolve(null),
      ]);

      // 29s client target ensures request.time + 35s rule margin absorbs minor clock skew
      const undoDeadline = Timestamp.fromMillis(Date.now() + 29_000);
      const patch: Record<string, unknown> = {
        status: nextStatus,
        previousStatus: live.status,
        undoDeadlineAt: undoDeadline,
        lastStatusChangedBy: actor.uid,
        updatedAt: serverTimestamp(),
      };

      if (nextStatus === 'ACCEPTED') {
        patch.acceptedAt = serverTimestamp();
      } else if (nextStatus === 'PREPARING') {
        patch.preparingAt = serverTimestamp();
      } else if (nextStatus === 'READY') {
        patch.readyAt = serverTimestamp();
        patch.expiresAt = Timestamp.fromMillis(Date.now() + 20 * 60_000);
      } else if (nextStatus === 'PICKED_UP') {
        patch.pickedUpAt = serverTimestamp();
      }

      tx.update(orderRef, patch);

      if (needsQueueUpdate && queueSnap && queueSnap.exists()) {
        const currentQueue = queueSnap.data() as QueueStateDoc;
        if (nextStatus === 'READY') {
          const ownPrep = estimateOrderOwnPrepMinutes(live.items);
          const mutation = buildQueueCounterMutation({
            current: currentQueue,
            deltaActiveOrders: 0,
            deltaPrepMinutes: -ownPrep,
            deltaItems: { items: live.items, direction: -1 },
          });
          tx.update(queueRef, mutation.payload);
        } else if (nextStatus === 'PICKED_UP') {
          const mutation = buildQueueCounterMutation({
            current: currentQueue,
            deltaActiveOrders: -1,
            deltaPrepMinutes: 0,
          });
          tx.update(queueRef, mutation.payload);
        }
      }

      if (nextStatus === 'PICKED_UP') {
        const isPlannedAdvance =
          live.mode === 'ADVANCE' || live.mode === 'PRE_ORDER';
        if (studentRef && studentSnap && studentSnap.exists()) {
          const stData = studentSnap.data() as StudentDoc;
          const bonusPoints = isPlannedAdvance ? 10 : 5;
          tx.update(studentRef, {
            ecoPoints: (stData.ecoPoints ?? 0) + bonusPoints,
            updatedAt: serverTimestamp(),
          });
        }

        const existingSummary =
          summarySnap && summarySnap.exists()
            ? (summarySnap.data() as DailyEcoSummaryDoc)
            : undefined;
        tx.set(
          summaryRef,
          mergeDailyEcoSummaryData(todayKey, existingSummary, {
            totalOrdersCompleted: 1,
            zeroWasteBonusCount: isPlannedAdvance ? 1 : 0,
            co2SavedKg: isPlannedAdvance ? 0.3 : 0,
          })
        );
      }

      if (nextStatus === 'READY') {
        const readyMins =
          computeReadyDurationMinutes(live.createdAt?.toMillis?.(), Date.now()) ??
          (live.etaMinMinutes && live.etaMinMinutes > 0
            ? live.etaMinMinutes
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
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: normalizeDisplayName(actor.name, 'Kitchen Staff'),
        actorRole: actor.role,
        action: 'ORDER_STATUS_CHANGED',
        targetCollection: 'orders',
        targetId: live.id,
        summary: `Token ${live.tokenNumber}: ${live.status} -> ${nextStatus}`,
        beforeStatus: live.status,
        afterStatus: nextStatus,
        createdAt: serverTimestamp(),
      });
      transitionedOrder = live;
    });

    if (transitionedOrder) {
      const ord = transitionedOrder as OrderDoc;
      if (nextStatus === 'READY') {
        void syncCounterDisplayToken({
          orderId: ord.id,
          tokenNumber: ord.tokenNumber,
          mode: ord.mode,
          status: 'READY',
          readyAtMs: Date.now(),
          expiresAtMs: Date.now() + 20 * 60_000,
        });
      } else if (nextStatus === 'PICKED_UP') {
        void syncCounterDisplayToken({
          orderId: ord.id,
          tokenNumber: ord.tokenNumber,
          mode: ord.mode,
          status: 'PICKED_UP',
        });
      }

      if (ord.orderChannel !== 'WALK_IN') {
        const itemSummary = ord.items.map((i) => `${i.qty}× ${i.name}`).join(', ');
        const etaText = formatOrderEtaSummary(ord);

        void emitNotificationEvent({
          eventType: nextStatus,
          actorUid: actor.uid,
          recipientUid: ord.userId,
          orderId: ord.id,
          tokenNumber: ord.tokenNumber,
          orderStatus: nextStatus,
          linkPath: `/student/orders?orderId=${ord.id}`,
          variables: {
            tokenNumber: ord.tokenNumber,
            itemName: itemSummary,
            slotTime: etaText,
            etaText,
          },
        });
      }
    }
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

export async function staffUndoOrderTransition(params: {
  orderId: string;
  actor: StaffActor;
}): Promise<void> {
  const { orderId, actor } = params;
  const orderRef = doc(db, 'orders', orderId);
  const queueRef = doc(db, 'queue_state', 'live');
  const auditId = createId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);

  try {
    let undoMeta: { order: OrderDoc; revertTo: OrderStatus } | null = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists()) {
        throw new Error('Order not found.');
      }
      const live = snap.data() as OrderDoc;
      if (!live.previousStatus || !live.undoDeadlineAt) {
        throw new Error('No undo action available for this order.');
      }
      if (live.undoDeadlineAt.toMillis() < Date.now()) {
        throw new Error('The 30-second undo window has expired.');
      }

      const revertTo = live.previousStatus;
      const countsInQueue = isOrderCountedInQueue(live);
      const needsQueueRestore =
        countsInQueue &&
        ((live.status === 'READY' && revertTo === 'PREPARING') ||
          (live.status === 'PICKED_UP' && revertTo === 'READY'));
      const queueSnap = needsQueueRestore ? await tx.get(queueRef) : null;

      tx.update(orderRef, {
        status: revertTo,
        previousStatus: deleteField(),
        undoDeadlineAt: deleteField(),
        lastStatusChangedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });

      if (needsQueueRestore && queueSnap && queueSnap.exists()) {
        const currentQueue = queueSnap.data() as QueueStateDoc;
        if (live.status === 'READY' && revertTo === 'PREPARING') {
          const ownPrep = estimateOrderOwnPrepMinutes(live.items);
          const mutation = buildQueueCounterMutation({
            current: currentQueue,
            deltaActiveOrders: 0,
            deltaPrepMinutes: ownPrep,
            deltaItems: { items: live.items, direction: 1 },
          });
          tx.update(queueRef, mutation.payload);
        } else if (live.status === 'PICKED_UP' && revertTo === 'READY') {
          const mutation = buildQueueCounterMutation({
            current: currentQueue,
            deltaActiveOrders: 1,
            deltaPrepMinutes: 0,
          });
          tx.update(queueRef, mutation.payload);
        }
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: normalizeDisplayName(actor.name, 'Kitchen Staff'),
        actorRole: actor.role,
        action: 'ORDER_STATUS_UNDONE',
        targetCollection: 'orders',
        targetId: live.id,
        summary: `Undid Token ${live.tokenNumber}: ${live.status} -> ${revertTo}`,
        beforeStatus: live.status,
        afterStatus: revertTo,
        createdAt: serverTimestamp(),
      });
      undoMeta = { order: live, revertTo };
    });

    if (undoMeta) {
      const meta = undoMeta as { order: OrderDoc; revertTo: OrderStatus };
      if (meta.order.status === 'READY' && meta.revertTo !== 'READY') {
        void syncCounterDisplayToken({
          orderId: meta.order.id,
          tokenNumber: meta.order.tokenNumber,
          mode: meta.order.mode,
          status: 'CANCELLED',
        });
      } else if (meta.revertTo === 'READY') {
        void syncCounterDisplayToken({
          orderId: meta.order.id,
          tokenNumber: meta.order.tokenNumber,
          mode: meta.order.mode,
          status: 'READY',
          readyAtMs: Date.now(),
          expiresAtMs: Date.now() + 20 * 60_000,
        });
      }
    }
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

export async function staffBatchAdvanceOrders(params: {
  orders: OrderDoc[];
  nextStatus: 'ACCEPTED' | 'PREPARING';
  actor: StaffActor;
  batchSummary: string;
}): Promise<string[]> {
  const { orders, nextStatus, actor, batchSummary } = params;
  const expectedCurrent: OrderStatus =
    nextStatus === 'ACCEPTED' ? 'PLACED' : 'ACCEPTED';
  const eligible = orders
    .filter(
      (o) =>
        o.status === expectedCurrent &&
        !(o.mode === 'ADVANCE' && o.advanceApprovalStatus !== 'APPROVED')
    )
    .slice(0, 50);

  if (eligible.length === 0) {
    return [];
  }

  const batch = writeBatch(db);
  const undoDeadline = Timestamp.fromMillis(Date.now() + 29_000);
  const updatedIds: string[] = [];

  for (const ord of eligible) {
    const orderRef = doc(db, 'orders', ord.id);
    const patch: Record<string, unknown> = {
      status: nextStatus,
      previousStatus: ord.status,
      undoDeadlineAt: undoDeadline,
      lastStatusChangedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };
    if (nextStatus === 'ACCEPTED') {
      patch.acceptedAt = serverTimestamp();
    } else {
      patch.preparingAt = serverTimestamp();
    }
    batch.update(orderRef, patch);

    const auditId = createId('aud');
    batch.set(doc(db, 'audit_logs', auditId), {
      id: auditId,
      actorId: actor.uid,
      actorName: normalizeDisplayName(actor.name, 'Kitchen Staff'),
      actorRole: actor.role,
      action: 'ORDER_STATUS_CHANGED',
      targetCollection: 'orders',
      targetId: ord.id,
      summary: `Batch (${batchSummary}): ${ord.tokenNumber} -> ${nextStatus}`,
      beforeStatus: ord.status,
      afterStatus: nextStatus,
      createdAt: serverTimestamp(),
    });
    updatedIds.push(ord.id);
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'orders');
  }

  for (const ord of eligible) {
    if (ord.orderChannel === 'WALK_IN') continue;
    const itemSummary = ord.items.map((i) => `${i.qty}× ${i.name}`).join(', ');
    void emitNotificationEvent({
      eventType: nextStatus,
      actorUid: actor.uid,
      recipientUid: ord.userId,
      orderId: ord.id,
      tokenNumber: ord.tokenNumber,
      orderStatus: nextStatus,
      linkPath: `/student/orders?orderId=${ord.id}`,
      variables: {
        tokenNumber: ord.tokenNumber,
        itemName: itemSummary,
        etaText: formatOrderEtaSummary(ord),
      },
    });
  }

  return updatedIds;
}

export async function staffBatchUndoOrders(params: {
  orderIds: string[];
  actor: StaffActor;
}): Promise<void> {
  const { orderIds, actor } = params;
  for (const orderId of orderIds) {
    await staffUndoOrderTransition({ orderId, actor });
  }
}

export async function staffApproveAdvanceOrder(params: {
  orderId: string;
  actor: StaffActor;
}): Promise<void> {
  const { orderId, actor } = params;
  const orderRef = doc(db, 'orders', orderId);
  const queueRef = doc(db, 'queue_state', 'live');
  const auditId = createId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);

  try {
    let approvedOrder: OrderDoc | null = null;
    await runTransaction(db, async (tx) => {
      const [orderSnap, queueSnap] = await Promise.all([
        tx.get(orderRef),
        tx.get(queueRef),
      ]);
      if (!orderSnap.exists()) {
        throw new Error('Order not found.');
      }
      const live = orderSnap.data() as OrderDoc;
      if (
        live.mode !== 'ADVANCE' ||
        live.status !== 'PLACED' ||
        live.advanceApprovalStatus !== 'PENDING_APPROVAL'
      ) {
        throw new Error(
          `Order ${live.tokenNumber} is not awaiting advance approval.`
        );
      }

      tx.update(orderRef, {
        status: 'ACCEPTED',
        acceptedAt: serverTimestamp(),
        advanceApprovalStatus: 'APPROVED',
        advanceApprovedBy: actor.uid,
        advanceApprovedAt: serverTimestamp(),
        lastStatusChangedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });

      const currentQueue = queueSnap.exists()
        ? (queueSnap.data() as QueueStateDoc)
        : null;
      const ownPrep = estimateOrderOwnPrepMinutes(live.items);
      const mutation = buildQueueCounterMutation({
        current: currentQueue,
        deltaActiveOrders: 1,
        deltaPrepMinutes: ownPrep,
        deltaItems: { items: live.items, direction: 1 },
      });
      if (mutation.mode === 'create') {
        tx.set(queueRef, mutation.payload);
      } else {
        tx.update(queueRef, mutation.payload);
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: normalizeDisplayName(actor.name, 'Canteen Staff'),
        actorRole: actor.role,
        action: 'ADVANCE_ORDER_APPROVED',
        targetCollection: 'orders',
        targetId: live.id,
        summary: `Approved advance order ${live.tokenNumber} (${formatOrderEtaSummary(live)})`,
        beforeStatus: 'PLACED',
        afterStatus: 'ACCEPTED',
        createdAt: serverTimestamp(),
      });

      approvedOrder = live;
    });

    if (approvedOrder) {
      const ord = approvedOrder as OrderDoc;
      if (ord.orderChannel !== 'WALK_IN') {
        const itemSummary = ord.items.map((i) => `${i.qty}× ${i.name}`).join(', ');
        const etaText = formatOrderEtaSummary(ord);
        void emitNotificationEvent({
          eventType: 'ACCEPTED',
          actorUid: actor.uid,
          recipientUid: ord.userId,
          orderId: ord.id,
          tokenNumber: ord.tokenNumber,
          orderStatus: 'ACCEPTED',
          linkPath: `/student/orders?orderId=${ord.id}`,
          variables: {
            tokenNumber: ord.tokenNumber,
            itemName: itemSummary,
            slotTime: etaText,
            etaText,
          },
        });
      }
    }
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

export async function staffRejectAdvanceOrder(params: {
  orderId: string;
  reason: string;
  actor: StaffActor;
}): Promise<{ refundedAmount: number }> {
  const { orderId, reason, actor } = params;
  const trimmedReason = reason.trim().slice(0, 240);
  if (trimmedReason.length < 3) {
    throw new Error('Provide a rejection reason (at least 3 characters).');
  }

  const orderRef = doc(db, 'orders', orderId);
  const refundId = createId('ref');
  const refundRef = doc(db, 'refunds', refundId);
  const wtxId = createId('wtx');
  const wtxRef = doc(db, 'wallet_transactions', wtxId);
  const auditId = createId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);

  try {
    let rejectedMeta: {
      order: OrderDoc;
      refundedAmount: number;
    } | null = null;

    const result = await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('Order not found.');
      }
      const live = orderSnap.data() as OrderDoc;
      if (
        live.mode !== 'ADVANCE' ||
        live.status !== 'PLACED' ||
        live.advanceApprovalStatus !== 'PENDING_APPROVAL'
      ) {
        throw new Error(
          `Order ${live.tokenNumber} is not awaiting advance approval.`
        );
      }

      const paymentRef = live.paymentId
        ? doc(db, 'payments', live.paymentId)
        : null;
      const walletRef = doc(db, 'wallets', live.userId);
      const [paymentSnap, walletSnap] = await Promise.all([
        paymentRef ? tx.get(paymentRef) : Promise.resolve(null),
        tx.get(walletRef),
      ]);

      const wasPaid = live.paymentStatus === 'PAID';
      const refundAmount = wasPaid ? roundCurrency(live.totalAmount) : 0;

      const orderPatch: Record<string, unknown> = {
        status: 'CANCELLED',
        cancelledAt: serverTimestamp(),
        cancelledBy: actor.uid,
        cancelReason: trimmedReason,
        advanceApprovalStatus: 'REJECTED',
        advanceApprovedBy: actor.uid,
        advanceApprovedAt: serverTimestamp(),
        advanceRejectionNote: trimmedReason,
        lastStatusChangedBy: actor.uid,
        refundStatus:
          wasPaid && refundAmount > 0 ? 'REFUNDED' : 'NOT_APPLICABLE',
        updatedAt: serverTimestamp(),
      };
      if (wasPaid && refundAmount > 0) {
        orderPatch.refundId = refundId;
      }
      tx.update(orderRef, orderPatch);

      if (paymentRef && paymentSnap && paymentSnap.exists()) {
        const payDoc = paymentSnap.data() as PaymentDoc;
        if (payDoc.status === 'PAID' || payDoc.status === 'PENDING_COUNTER') {
          tx.update(paymentRef, {
            status: wasPaid && refundAmount > 0 ? 'REFUNDED' : 'CANCELLED',
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (wasPaid && refundAmount > 0) {
        const refundPayload: Record<string, unknown> = {
          id: refundId,
          orderId: live.id,
          tokenNumber: live.tokenNumber,
          userId: live.userId,
          studentName: normalizeDisplayName(live.studentName, 'Campus Student'),
          originalMethod: live.paymentMethod ?? 'CAMPUS_WALLET',
          refundMethod: 'CAMPUS_WALLET',
          amount: refundAmount,
          reason: trimmedReason,
          status: 'COMPLETED',
          processedBy: actor.uid,
          processedByRole: actor.role,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (live.paymentId) {
          refundPayload.paymentId = live.paymentId;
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
            uid: live.userId,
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
          userId: live.userId,
          type: 'REFUND',
          amount: refundAmount,
          balanceAfter: nextBalance,
          referenceId: refundId,
          description: `Refund for rejected advance Token ${live.tokenNumber}`,
          createdAt: serverTimestamp(),
        });
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: normalizeDisplayName(actor.name, 'Canteen Staff'),
        actorRole: actor.role,
        action: 'ADVANCE_ORDER_REJECTED',
        targetCollection: 'orders',
        targetId: live.id,
        summary:
          wasPaid && refundAmount > 0
            ? `Rejected advance order ${live.tokenNumber} & refunded ₹${refundAmount} (${trimmedReason})`
            : `Rejected advance order ${live.tokenNumber} (${trimmedReason})`,
        beforeStatus: 'PLACED',
        afterStatus: 'CANCELLED',
        newValue: trimmedReason,
        createdAt: serverTimestamp(),
      });

      rejectedMeta = { order: live, refundedAmount: refundAmount };
      return { refundedAmount: refundAmount };
    });

    if (rejectedMeta) {
      const meta = rejectedMeta as { order: OrderDoc; refundedAmount: number };
      if (meta.order.orderChannel !== 'WALK_IN') {
        void emitNotificationEvent({
          eventType: 'CANCELLED_REFUND',
          actorUid: actor.uid,
          recipientUid: meta.order.userId,
          orderId: meta.order.id,
          tokenNumber: meta.order.tokenNumber,
          orderStatus: 'CANCELLED',
          linkPath: `/student/orders?orderId=${meta.order.id}`,
          deterministicEventId: `evt-cancel-${meta.order.id}`,
          variables: {
            tokenNumber: meta.order.tokenNumber,
            refundAmount: meta.refundedAmount,
            reason: trimmedReason,
          },
        });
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

export async function staffUpdateQueueControls(params: {
  queueStatus: QueueStatus;
  busyReason?: string;
  manualActiveLimit: number;
  kitchenDelayMinutes?: number;
  delayNote?: string;
  actor: StaffActor;
}): Promise<void> {
  const {
    queueStatus,
    busyReason,
    manualActiveLimit,
    kitchenDelayMinutes,
    delayNote,
    actor,
  } = params;
  const safeLimit = Math.max(
    1,
    Math.min(5000, Math.floor(manualActiveLimit || DEFAULT_MANUAL_ACTIVE_LIMIT))
  );
  const cleanReason = (busyReason ?? '').trim().slice(0, 160);
  const cleanDelayNote = (delayNote ?? '').trim().slice(0, 160);
  const queueRef = doc(db, 'queue_state', 'live');
  const auditId = createId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);

  try {
    await runTransaction(db, async (tx) => {
      const queueSnap = await tx.get(queueRef);
      const existing = queueSnap.exists()
        ? (queueSnap.data() as QueueStateDoc)
        : null;
      const resolved = resolveEffectiveQueueState(existing, safeLimit);

      const nextDelay =
        typeof kitchenDelayMinutes === 'number' && Number.isFinite(kitchenDelayMinutes)
          ? Math.max(0, Math.min(180, Math.round(kitchenDelayMinutes)))
          : resolved.kitchenDelayMinutes;

      if (existing) {
        const patch: Record<string, unknown> = {
          queueStatus,
          manualActiveLimit: safeLimit,
          kitchenDelayMinutes: nextDelay,
          statusUpdatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        };
        if (queueStatus === 'BUSY' && cleanReason.length > 0) {
          patch.busyReason = cleanReason;
        } else {
          patch.busyReason = deleteField();
        }
        if (nextDelay > 0 && cleanDelayNote.length > 0) {
          patch.delayNote = cleanDelayNote;
        } else if (nextDelay === 0 || delayNote !== undefined) {
          patch.delayNote = deleteField();
        }
        tx.update(queueRef, patch);
      } else {
        const payload: Record<string, unknown> = {
          id: 'live',
          activeOrderCount: resolved.activeOrderCount,
          totalPendingPrepMinutes: resolved.totalPendingPrepMinutes,
          pendingQtyByItem: resolved.pendingQtyByItem,
          queueStatus,
          manualActiveLimit: safeLimit,
          kitchenDelayMinutes: nextDelay,
          statusUpdatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        };
        if (queueStatus === 'BUSY' && cleanReason.length > 0) {
          payload.busyReason = cleanReason;
        }
        if (nextDelay > 0 && cleanDelayNote.length > 0) {
          payload.delayNote = cleanDelayNote;
        }
        tx.set(queueRef, payload);
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: normalizeDisplayName(actor.name, 'Kitchen Staff'),
        actorRole: actor.role,
        action: 'QUEUE_STATUS_UPDATED',
        targetCollection: 'queue_state',
        targetId: 'live',
        summary: `Set queue to ${queueStatus} (limit ${safeLimit}${nextDelay > 0 ? `, +${nextDelay}m delay` : ''}${cleanReason ? ` · ${cleanReason}` : ''})`,
        beforeStatus: existing?.queueStatus ?? 'ACCEPTING',
        afterStatus: queueStatus,
        newValue: `limit=${safeLimit},delay=${nextDelay}m`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'queue_state/live');
  }
}

export async function staffDelayOrder(params: {
  orderId: string;
  addMinutes: 5 | 10;
  actor: StaffActor;
}): Promise<void> {
  const { orderId, addMinutes, actor } = params;
  const orderRef = doc(db, 'orders', orderId);
  const auditId = createId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);

  try {
    let delayedOrder: {
      order: OrderDoc;
      nextEtaMin: number;
      nextEtaMax: number;
      nextReadyByMs: number;
    } | null = null;

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists()) {
        throw new Error('Order not found.');
      }
      const live = snap.data() as OrderDoc;
      if (!['PLACED', 'ACCEPTED', 'PREPARING'].includes(live.status)) {
        throw new Error('Only active orders can be delayed.');
      }

      const prevDelay = live.delayMinutes ?? 0;
      const nextDelay = Math.min(180, prevDelay + addMinutes);
      const baseReadyMs = live.readyByTime?.toMillis
        ? live.readyByTime.toMillis()
        : live.neededByTime?.toMillis
          ? live.neededByTime.toMillis() + prevDelay * 60_000
          : live.slotStartTime?.toMillis
            ? live.slotStartTime.toMillis() + prevDelay * 60_000
            : (live.createdAt?.toMillis?.() ?? Date.now()) +
              (live.etaMaxMinutes ?? 10) * 60_000;

      const nextReadyByMs = baseReadyMs + addMinutes * 60_000;
      const nextReadyBy = Timestamp.fromMillis(nextReadyByMs);
      const prevMin = live.etaMinMinutes ?? 6;
      const prevMax = live.etaMaxMinutes ?? 10;
      const nextEtaMin = Math.min(1440, prevMin + addMinutes);
      const nextEtaMax = Math.min(1440, prevMax + addMinutes);

      tx.update(orderRef, {
        delayMinutes: nextDelay,
        etaMinMinutes: nextEtaMin,
        etaMaxMinutes: nextEtaMax,
        readyByTime: nextReadyBy,
        lastStatusChangedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: normalizeDisplayName(actor.name, 'Kitchen Staff'),
        actorRole: actor.role,
        action: 'ORDER_DELAYED',
        targetCollection: 'orders',
        targetId: live.id,
        summary: `Delayed Token ${live.tokenNumber} by +${addMinutes} min (total +${nextDelay}m)`,
        oldValue: `${prevDelay}m`,
        newValue: `${nextDelay}m`,
        createdAt: serverTimestamp(),
      });

      delayedOrder = {
        order: live,
        nextEtaMin,
        nextEtaMax,
        nextReadyByMs,
      };
    });

    if (delayedOrder) {
      const info = delayedOrder as {
        order: OrderDoc;
        nextEtaMin: number;
        nextEtaMax: number;
        nextReadyByMs: number;
      };
      if (info.order.orderChannel !== 'WALK_IN') {
        const etaClock = new Date(info.nextReadyByMs).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        void emitNotificationEvent({
          eventType: 'DELAY',
          actorUid: actor.uid,
          recipientUid: info.order.userId,
          orderId: info.order.id,
          tokenNumber: info.order.tokenNumber,
          orderStatus: info.order.status,
          linkPath: `/student/orders?orderId=${info.order.id}`,
          variables: {
            tokenNumber: info.order.tokenNumber,
            delayMinutes: addMinutes,
            etaText:
              info.order.mode === 'ADVANCE' || info.order.mode === 'PRE_ORDER'
                ? `~${etaClock}`
                : `${info.nextEtaMin}–${info.nextEtaMax} min (${etaClock})`,
          },
        });
      }
    }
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

export async function staffVerifyQrAndHandover(params: {
  firebaseUser: FirebaseUser;
  rawInput: string;
  orders: OrderDoc[];
  actor: StaffActor;
}): Promise<{ order: OrderDoc }> {
  const { firebaseUser, rawInput, orders, actor } = params;
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Scan a QR pass or enter a Token Number (e.g., ML-1209-XXXXXX).');
  }

  let matchedOrder: OrderDoc | undefined;

  if (trimmed.includes('.')) {
    const idToken = await firebaseUser.getIdToken();
    const res = await fetch('/api/orders/verify-qr', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ qrToken: trimmed }),
    });
    const data = (await res.json()) as {
      valid?: boolean;
      error?: string;
      payload?: { orderId: string; tokenNumber: string };
    };
    if (!res.ok || !data.valid || !data.payload) {
      throw new Error(data.error || 'QR signature verification failed.');
    }
    matchedOrder = orders.find((o) => o.id === data.payload?.orderId);
  } else {
    const normalized = trimmed.toUpperCase();
    matchedOrder = orders.find(
      (o) =>
        o.tokenNumber.toUpperCase() === normalized ||
        o.id.toUpperCase() === normalized
    );
  }

  if (!matchedOrder) {
    throw new Error('No matching order found in active canteen records.');
  }
  if (matchedOrder.status === 'PICKED_UP') {
    throw new Error(
      `Token ${matchedOrder.tokenNumber} was already handed over.`
    );
  }
  if (matchedOrder.status === 'CANCELLED' || matchedOrder.status === 'EXPIRED') {
    throw new Error(
      `Token ${matchedOrder.tokenNumber} is ${matchedOrder.status} and cannot be handed over.`
    );
  }
  if (matchedOrder.status !== 'READY') {
    throw new Error(
      `Token ${matchedOrder.tokenNumber} is currently ${matchedOrder.status}. Mark it READY before QR handover.`
    );
  }

  await staffTransitionOrder({
    orderId: matchedOrder.id,
    nextStatus: 'PICKED_UP',
    actor,
  });

  return { order: matchedOrder };
}

export async function staffCreateWalkInOrder(params: {
  firebaseUser: FirebaseUser;
  customerName: string;
  shift: CampusShiftNum;
  items: OrderItemSnapshot[];
  paymentMethod: 'CASH' | 'UPI';
  actor: StaffActor;
}): Promise<{ orderId: string; tokenNumber: string }> {
  const { firebaseUser, customerName, shift, items, paymentMethod, actor } =
    params;

  if (items.length === 0 || items.length > 20) {
    throw new Error('Walk-in order must have 1 to 20 items.');
  }

  const idempotencyKey = createId('walkin');
  const mode = 'INSTANT' as const;
  const idToken = await firebaseUser.getIdToken();

  const signRes = await fetch('/api/orders/sign-qr', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      idempotencyKey,
      mode,
    }),
  });

  if (!signRes.ok) {
    const body = (await signRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Unable to issue walk-in token.');
  }

  const signed = (await signRes.json()) as {
    orderId: string;
    tokenNumber: string;
    qrToken: string;
  };

  const totalAmount = items.reduce(
    (sum, entry) => sum + entry.unitPrice * entry.qty,
    0
  );

  const orderRef = doc(db, 'orders', signed.orderId);
  const paymentId = createId('pay');
  const paymentRef = doc(db, 'payments', paymentId);
  const queueRef = doc(db, 'queue_state', 'live');
  const metricsRef = doc(db, 'public_metrics', 'canteen');
  const orderAuditId = createId('aud');
  const safeGuestName = normalizeDisplayName(customerName, 'Walk-in Guest');

  try {
    await runTransaction(db, async (tx) => {
      const [queueSnap, metricsSnap] = await Promise.all([
        tx.get(queueRef),
        tx.get(metricsRef),
      ]);
      const existingQueue = queueSnap.exists()
        ? (queueSnap.data() as QueueStateDoc)
        : null;
      const resolvedQueue = resolveEffectiveQueueState(existingQueue);

      const eta = calculateCartQueueEta(resolvedQueue.pendingQtyByItem, items);

      const orderPayload: Record<string, unknown> = {
        id: signed.orderId,
        userId: actor.uid,
        studentName: safeGuestName,
        tokenNumber: signed.tokenNumber,
        qrToken: signed.qrToken,
        mode,
        orderChannel: 'WALK_IN',
        items,
        totalAmount,
        status: 'ACCEPTED',
        shift,
        idempotencyKey,
        paymentId,
        paymentMethod,
        paymentStatus: 'PAID',
        refundStatus: 'NONE',
        etaMinMinutes: eta.minMinutes,
        etaMaxMinutes: eta.maxMinutes,
        readyByTime: Timestamp.fromMillis(Date.now() + eta.maxMinutes * 60_000),
        acceptedAt: serverTimestamp(),
        lastStatusChangedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const mutation = buildQueueCounterMutation({
        current: existingQueue,
        deltaActiveOrders: 1,
        deltaPrepMinutes: eta.ownPrepMinutes,
        deltaItems: { items, direction: 1 },
      });
      if (mutation.mode === 'create') {
        tx.set(queueRef, mutation.payload);
      } else {
        tx.update(queueRef, mutation.payload);
      }

      tx.set(paymentRef, {
        id: paymentId,
        userId: actor.uid,
        userName: safeGuestName,
        purpose: 'ORDER_PAYMENT',
        method: paymentMethod,
        status: 'PAID',
        amount: totalAmount,
        orderId: signed.orderId,
        tokenNumber: signed.tokenNumber,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(orderRef, orderPayload);

      const currentMetrics =
        metricsSnap && metricsSnap.exists()
          ? (metricsSnap.data() as PublicMetricsDoc)
          : null;
      if (currentMetrics) {
        tx.update(metricsRef, {
          totalOrders: (currentMetrics.totalOrders ?? 0) + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(metricsRef, {
          id: 'canteen',
          totalOrders: 1,
          readyOrdersCount: 0,
          totalReadyMinutes: 0,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'audit_logs', orderAuditId), {
        id: orderAuditId,
        actorId: actor.uid,
        actorName: normalizeDisplayName(actor.name, 'Kitchen Staff'),
        actorRole: actor.role,
        action: 'ORDER_PLACED',
        targetCollection: 'orders',
        targetId: signed.orderId,
        summary: `Walk-in ${paymentMethod} order ${signed.tokenNumber} (₹${totalAmount}) entered FCFS queue`,
        afterStatus: 'ACCEPTED',
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('Missing or insufficient permissions')
    ) {
      throw err;
    }
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `orders/${signed.orderId}`
    );
  }

  return { orderId: signed.orderId, tokenNumber: signed.tokenNumber };
}
