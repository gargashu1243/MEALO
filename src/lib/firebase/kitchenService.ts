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
import { sortOrdersEarliestFirst } from '@/lib/domain/kitchen';
import {
  calculateCartInstantEta,
  calculateOrderKitchenStartTimeMs,
} from '@/lib/domain/scheduling';
import {
  calculateSlotAllocation,
  getCapacityAlertLevel,
  getLocalDateKey,
  parseSlotDateTimeMs,
  type CampusShiftNum,
  type MaterializedSlot,
} from '@/lib/domain/slots';
import { mergeDailyEcoSummaryData } from '@/lib/firebase/wasteService';
import {
  emitNotificationEvent,
  syncCounterDisplayToken,
} from '@/lib/firebase/notificationService';
import type {
  DailyEcoSummaryDoc,
  OrderDoc,
  OrderItemSnapshot,
  OrderStatus,
  QueueStateDoc,
  StudentDoc,
  TimeSlotDoc,
  UserRole,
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
      onData(sortOrdersEarliestFirst(rows));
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
      const expectedNext = VALID_NEXT_MAP[live.status];
      if (expectedNext !== nextStatus) {
        throw new Error(
          `Cannot move order ${live.tokenNumber} from ${live.status} to ${nextStatus}.`
        );
      }

      const queueSnap =
        live.mode === 'INSTANT' && nextStatus === 'PICKED_UP'
          ? await tx.get(queueRef)
          : null;

      const todayKey = getLocalDateKey();
      const summaryRef = doc(db, 'daily_eco_summaries', todayKey);
      const studentRef =
        nextStatus === 'PICKED_UP' && live.orderChannel !== 'WALK_IN'
          ? doc(db, 'students', live.userId)
          : null;

      const [summarySnap, studentSnap] =
        nextStatus === 'PICKED_UP'
          ? await Promise.all([
              tx.get(summaryRef),
              studentRef ? tx.get(studentRef) : Promise.resolve(null),
            ])
          : [null, null];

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

      if (
        live.mode === 'INSTANT' &&
        nextStatus === 'PICKED_UP' &&
        queueSnap &&
        queueSnap.exists()
      ) {
        const q = queueSnap.data() as QueueStateDoc;
        if (q.activeOrderCount > 0) {
          tx.update(queueRef, {
            activeOrderCount: Math.max(0, q.activeOrderCount - 1),
            totalPendingPrepMinutes: Math.max(0, q.totalPendingPrepMinutes - 8),
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (nextStatus === 'PICKED_UP') {
        if (studentRef && studentSnap && studentSnap.exists()) {
          const stData = studentSnap.data() as StudentDoc;
          const bonusPoints = live.mode === 'PRE_ORDER' ? 10 : 5;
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
            zeroWasteBonusCount: live.mode === 'PRE_ORDER' ? 1 : 0,
            co2SavedKg: live.mode === 'PRE_ORDER' ? 0.3 : 0,
          })
        );
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: actor.name.slice(0, 80),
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
        const slotText = ord.slotStartTime
          ? ord.slotStartTime.toDate().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })
          : `${ord.etaMinMinutes ?? 6}–${ord.etaMaxMinutes ?? 10} min`;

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
            slotTime: slotText,
            etaText: slotText,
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
      tx.update(orderRef, {
        status: revertTo,
        previousStatus: deleteField(),
        undoDeadlineAt: deleteField(),
        lastStatusChangedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: actor.name.slice(0, 80),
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
    .filter((o) => o.status === expectedCurrent)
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
      actorName: actor.name.slice(0, 80),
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
        etaText: `${ord.etaMinMinutes ?? 6}–${ord.etaMaxMinutes ?? 10} min`,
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
        actorName: actor.name.slice(0, 80),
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
              info.order.mode === 'PRE_ORDER'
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
  slot?: MaterializedSlot | null;
  actor: StaffActor;
}): Promise<{ orderId: string; tokenNumber: string }> {
  const {
    firebaseUser,
    customerName,
    shift,
    items,
    paymentMethod,
    slot,
    actor,
  } = params;

  if (items.length === 0 || items.length > 20) {
    throw new Error('Walk-in order must have 1 to 20 items.');
  }

  const idempotencyKey = createId('walkin');
  const mode = slot ? 'PRE_ORDER' : 'INSTANT';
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
      slotId: slot?.id,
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
  const orderAuditId = createId('aud');
  const walkinAuditId = createId('aud');
  const safeGuestName = (() => {
    const cleaned = customerName.trim().slice(0, 80);
    return cleaned.length >= 2 ? cleaned : 'Walk-in Guest';
  })();

  try {
    await runTransaction(db, async (tx) => {
      const slotRef = slot ? doc(db, 'time_slots', slot.id) : null;
      const slotSnap = slotRef ? await tx.get(slotRef) : null;
      const queueSnap = !slot ? await tx.get(queueRef) : null;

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
        acceptedAt: serverTimestamp(),
        lastStatusChangedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (slot && slotRef) {
        const slotStartMs = parseSlotDateTimeMs(slot.date, slot.startTime);
        const slotEndMs = parseSlotDateTimeMs(slot.date, slot.endTime);
        const kitchenStartMs = calculateOrderKitchenStartTimeMs(
          slotStartMs,
          items
        );

        if (slotSnap && slotSnap.exists()) {
          const currentSlot = slotSnap.data() as TimeSlotDoc;
          tx.update(slotRef, {
            walkInCount: currentSlot.walkInCount + 1,
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        } else {
          const allocation = calculateSlotAllocation(slot.totalCapacity);
          tx.set(slotRef, {
            id: slot.id,
            date: slot.date,
            startTime: slot.startTime,
            endTime: slot.endTime,
            startTimestamp: Timestamp.fromMillis(slotStartMs),
            endTimestamp: Timestamp.fromMillis(slotEndMs),
            shift: slot.shift,
            totalCapacity: allocation.totalCapacity,
            walkInReserveCount: allocation.walkInReserveCount,
            onlineCapacity: allocation.onlineCapacity,
            bookedCount: 0,
            walkInCount: 1,
            status: slot.status,
            alertLevel: 'NORMAL',
            updatedAt: serverTimestamp(),
            updatedBy: actor.uid,
          });
        }

        orderPayload.slotId = slot.id;
        orderPayload.slotStartTime = Timestamp.fromMillis(slotStartMs);
        orderPayload.slotEndTime = Timestamp.fromMillis(slotEndMs);
        orderPayload.kitchenStartTime = Timestamp.fromMillis(kitchenStartMs);
        orderPayload.readyByTime = Timestamp.fromMillis(slotStartMs);
      } else {
        const currentQueue = queueSnap?.exists()
          ? (queueSnap.data() as QueueStateDoc)
          : { activeOrderCount: 0, totalPendingPrepMinutes: 0 };
        const queueWaitMinutes = Math.min(
          60,
          Math.round(currentQueue.activeOrderCount * 3)
        );
        const eta = calculateCartInstantEta(queueWaitMinutes, items);
        orderPayload.etaMinMinutes = eta.minMinutes;
        orderPayload.etaMaxMinutes = eta.maxMinutes;
        orderPayload.readyByTime = Timestamp.fromMillis(
          Date.now() + eta.maxMinutes * 60_000
        );

        tx.set(queueRef, {
          id: 'live',
          activeOrderCount: Math.min(5000, currentQueue.activeOrderCount + 1),
          totalPendingPrepMinutes: Math.min(
            20000,
            currentQueue.totalPendingPrepMinutes + eta.ownPrepMinutes
          ),
          updatedAt: serverTimestamp(),
        });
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
      tx.set(doc(db, 'audit_logs', orderAuditId), {
        id: orderAuditId,
        actorId: actor.uid,
        actorName: actor.name.slice(0, 80),
        actorRole: actor.role,
        action: 'ORDER_PLACED',
        targetCollection: 'orders',
        targetId: signed.orderId,
        summary: `Walk-in ${paymentMethod} order ${signed.tokenNumber} (₹${totalAmount})`,
        afterStatus: 'ACCEPTED',
        createdAt: serverTimestamp(),
      });

      if (slot) {
        tx.set(doc(db, 'audit_logs', walkinAuditId), {
          id: walkinAuditId,
          actorId: actor.uid,
          actorName: actor.name.slice(0, 80),
          actorRole: actor.role,
          action: 'WALKIN_RECORDED',
          targetCollection: 'time_slots',
          targetId: slot.id,
          summary: `Walk-in token ${signed.tokenNumber} recorded in slot ${slot.startTime}-${slot.endTime}`,
          createdAt: serverTimestamp(),
        });
      }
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
