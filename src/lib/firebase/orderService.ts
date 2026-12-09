'use client';

import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import {
  calculateCartInstantEta,
  calculateOrderKitchenStartTimeMs,
} from '@/lib/domain/scheduling';
import {
  calculateSlotAllocation,
  getCapacityAlertLevel,
  parseSlotDateTimeMs,
  type CampusShiftNum,
  type MaterializedSlot,
} from '@/lib/domain/slots';
import { roundCurrency } from '@/lib/domain/cancellation';
import { emitNotificationEvent } from '@/lib/firebase/notificationService';
import type {
  OrderDoc,
  OrderItemSnapshot,
  OrderMode,
  PaymentHoldDoc,
  PaymentMethod,
  QueueStateDoc,
  TimeSlotDoc,
  WalletDoc,
} from '@/types/firestore';

export const PAYMENT_HOLD_MINUTES = 15;

function createRandomId(prefix: string): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

export function createIdempotencyKey(): string {
  return createRandomId('idem');
}

export function subscribeQueueState(
  onData: (state: QueueStateDoc) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ref = doc(db, 'queue_state', 'live');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as QueueStateDoc);
      } else {
        onData({
          id: 'live',
          activeOrderCount: 0,
          totalPendingPrepMinutes: 0,
          updatedAt: Timestamp.now(),
        });
      }
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.GET, 'queue_state/live');
      }
    }
  );
}

export function subscribeStudentOrders(
  uid: string,
  onData: (orders: OrderDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ordersQuery = query(
    collection(db, 'orders'),
    where('userId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(25)
  );

  return onSnapshot(
    ordersQuery,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as OrderDoc));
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

export function subscribeStudentPaymentHolds(
  uid: string,
  onData: (holds: PaymentHoldDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const holdsQuery = query(
    collection(db, 'payment_holds'),
    where('userId', '==', uid),
    limit(10)
  );

  return onSnapshot(
    holdsQuery,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => d.data() as PaymentHoldDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'payment_holds');
      }
    }
  );
}

export async function createPaymentHoldTransaction(params: {
  uid: string;
  shift: CampusShiftNum;
  mode: OrderMode;
  slot?: MaterializedSlot | null;
  items: OrderItemSnapshot[];
  totalAmount: number;
  idempotencyKey: string;
}): Promise<{
  holdId?: string;
  alreadyCompletedOrderId?: string;
  holdExpiresAtMs?: number;
}> {
  const { uid, shift, mode, slot, items, totalAmount, idempotencyKey } = params;

  if (items.length === 0 || items.length > 20) {
    throw new Error('Order must include between 1 and 20 items.');
  }
  if (mode === 'PRE_ORDER' && !slot) {
    throw new Error('Select a 10-minute pickup slot for pre-order.');
  }

  const idemRef = doc(db, 'idempotency_keys', idempotencyKey);
  const newHoldId = createRandomId('hold');
  const newHoldRef = doc(db, 'payment_holds', newHoldId);

  try {
    return await runTransaction(db, async (tx) => {
      const idemSnap = await tx.get(idemRef);
      const existingHoldId = idemSnap.exists()
        ? (idemSnap.data() as { holdId?: string; orderId?: string; status?: string })
            .holdId
        : undefined;

      if (idemSnap.exists()) {
        const idemData = idemSnap.data() as {
          status?: string;
          orderId?: string;
          holdId?: string;
        };
        if (idemData.status === 'COMPLETED' && idemData.orderId) {
          return { alreadyCompletedOrderId: idemData.orderId };
        }
      }

      const existingHoldSnap = existingHoldId
        ? await tx.get(doc(db, 'payment_holds', existingHoldId))
        : null;

      const slotRef =
        mode === 'PRE_ORDER' && slot ? doc(db, 'time_slots', slot.id) : null;
      const slotSnap = slotRef ? await tx.get(slotRef) : null;

      if (existingHoldSnap && existingHoldSnap.exists()) {
        const holdData = existingHoldSnap.data() as PaymentHoldDoc;
        if (
          holdData.status === 'HELD' &&
          holdData.holdExpiresAt.toMillis() > Date.now()
        ) {
          return {
            holdId: holdData.id,
            holdExpiresAtMs: holdData.holdExpiresAt.toMillis(),
          };
        }
      }

      if (mode === 'PRE_ORDER' && slot && slotRef && slotSnap) {
        if (slotSnap.exists()) {
          const currentSlot = slotSnap.data() as TimeSlotDoc;
          if (currentSlot.status !== 'OPEN') {
            throw new Error(
              `Slot ${currentSlot.startTime}–${currentSlot.endTime} was closed manually by Kitchen Staff.`
            );
          }
          const nextBooked = currentSlot.bookedCount + 1;
          const nextAlert = getCapacityAlertLevel(
            nextBooked,
            currentSlot.onlineCapacity
          );
          tx.update(slotRef, {
            bookedCount: nextBooked,
            alertLevel: nextAlert,
            updatedAt: serverTimestamp(),
            updatedBy: uid,
          });
        } else {
          if (slot.status !== 'OPEN') {
            throw new Error(
              `Slot ${slot.startTime}–${slot.endTime} is closed.`
            );
          }
          const allocation = calculateSlotAllocation(slot.totalCapacity);
          tx.set(slotRef, {
            id: slot.id,
            date: slot.date,
            startTime: slot.startTime,
            endTime: slot.endTime,
            startTimestamp: Timestamp.fromMillis(
              parseSlotDateTimeMs(slot.date, slot.startTime)
            ),
            endTimestamp: Timestamp.fromMillis(
              parseSlotDateTimeMs(slot.date, slot.endTime)
            ),
            shift: slot.shift,
            totalCapacity: allocation.totalCapacity,
            walkInReserveCount: allocation.walkInReserveCount,
            onlineCapacity: allocation.onlineCapacity,
            bookedCount: 1,
            walkInCount: 0,
            status: 'OPEN',
            alertLevel: getCapacityAlertLevel(1, allocation.onlineCapacity),
            updatedAt: serverTimestamp(),
            updatedBy: uid,
          });
        }
      }

      const holdExpiresAtMs = Date.now() + PAYMENT_HOLD_MINUTES * 60_000;
      const holdPayload: Record<string, unknown> = {
        id: newHoldId,
        userId: uid,
        idempotencyKey,
        mode,
        shift,
        items,
        totalAmount: roundCurrency(totalAmount),
        status: 'HELD',
        holdExpiresAt: Timestamp.fromMillis(holdExpiresAtMs),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (mode === 'PRE_ORDER' && slot) {
        holdPayload.slotId = slot.id;
      }

      tx.set(newHoldRef, holdPayload);
      tx.set(idemRef, {
        key: idempotencyKey,
        userId: uid,
        holdId: newHoldId,
        status: 'PENDING',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return { holdId: newHoldId, holdExpiresAtMs };
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('Missing or insufficient permissions')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `payment_holds/${newHoldId}`);
  }
}

export async function releasePaymentHoldTransaction(params: {
  uid: string;
  holdId: string;
  reasonStatus?: 'RELEASED' | 'EXPIRED';
}): Promise<void> {
  const { uid, holdId, reasonStatus = 'RELEASED' } = params;
  const holdRef = doc(db, 'payment_holds', holdId);

  try {
    await runTransaction(db, async (tx) => {
      const holdSnap = await tx.get(holdRef);
      if (!holdSnap.exists()) return;
      const hold = holdSnap.data() as PaymentHoldDoc;
      if (hold.status !== 'HELD') return;

      const slotRef =
        hold.mode === 'PRE_ORDER' && hold.slotId
          ? doc(db, 'time_slots', hold.slotId)
          : null;
      const slotSnap = slotRef ? await tx.get(slotRef) : null;

      tx.update(holdRef, {
        status: reasonStatus,
        updatedAt: serverTimestamp(),
      });

      if (slotRef && slotSnap && slotSnap.exists()) {
        const slot = slotSnap.data() as TimeSlotDoc;
        if (slot.bookedCount > 0) {
          const nextBooked = slot.bookedCount - 1;
          tx.update(slotRef, {
            bookedCount: nextBooked,
            alertLevel: getCapacityAlertLevel(nextBooked, slot.onlineCapacity),
            updatedAt: serverTimestamp(),
            updatedBy: uid,
          });
        }
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payment_holds/${holdId}`);
  }
}

async function requestSignedOrderCredentials(params: {
  firebaseUser: FirebaseUser;
  idempotencyKey: string;
  mode: OrderMode;
  slotId?: string;
}): Promise<{ orderId: string; tokenNumber: string; qrToken: string }> {
  const idToken = await params.firebaseUser.getIdToken();
  const res = await fetch('/api/orders/sign-qr', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      idempotencyKey: params.idempotencyKey,
      mode: params.mode,
      slotId: params.slotId,
    }),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Unable to generate signed QR token.');
  }

  return (await res.json()) as {
    orderId: string;
    tokenNumber: string;
    qrToken: string;
  };
}

export async function confirmOrderWithHoldTransaction(params: {
  firebaseUser: FirebaseUser;
  studentName: string;
  shift: CampusShiftNum;
  holdId: string;
  idempotencyKey: string;
  mode: OrderMode;
  slotId?: string;
  paymentMethod: PaymentMethod;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
}): Promise<{ orderId: string; deduplicated: boolean }> {
  const {
    firebaseUser,
    studentName,
    shift,
    holdId,
    idempotencyKey,
    mode,
    slotId,
    paymentMethod,
    gatewayOrderId,
    gatewayPaymentId,
  } = params;

  if (mode === 'PRE_ORDER' && !slotId) {
    throw new Error('Selected slot ID is required to confirm pre-order.');
  }

  const holdRef = doc(db, 'payment_holds', holdId);
  const idemRef = doc(db, 'idempotency_keys', idempotencyKey);
  const queueRef = doc(db, 'queue_state', 'live');
  const walletRef = doc(db, 'wallets', firebaseUser.uid);

  const preSigned = await requestSignedOrderCredentials({
    firebaseUser,
    idempotencyKey,
    mode,
    slotId,
  });

  const orderRef = doc(db, 'orders', preSigned.orderId);
  const paymentId = createRandomId('pay');
  const paymentRef = doc(db, 'payments', paymentId);
  const wtxId = createRandomId('wtx');
  const wtxRef = doc(db, 'wallet_transactions', wtxId);
  const auditId = createRandomId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);

  const safeStudentName = (() => {
    const cleaned = studentName.trim().slice(0, 80);
    return cleaned.length >= 2 ? cleaned : 'Campus Student';
  })();

  try {
    let placedNotifMeta: {
      totalAmount: number;
      mode: OrderMode;
      etaText: string;
    } | null = null;

    const txResult = await runTransaction(db, async (tx) => {
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists()) {
        const idemData = idemSnap.data() as {
          status?: string;
          orderId?: string;
        };
        if (idemData.status === 'COMPLETED' && idemData.orderId) {
          return { orderId: idemData.orderId, deduplicated: true };
        }
      }

      const holdSnap = await tx.get(holdRef);
      if (!holdSnap.exists()) {
        throw new Error('Payment hold not found. Please start checkout again.');
      }
      const hold = holdSnap.data() as PaymentHoldDoc;

      if (hold.userId !== firebaseUser.uid) {
        throw new Error('Payment hold belongs to another account.');
      }
      if (hold.status === 'COMPLETED' && hold.orderId) {
        return { orderId: hold.orderId, deduplicated: true };
      }
      if (hold.status !== 'HELD') {
        throw new Error('Payment hold is no longer active. Please create a new hold.');
      }
      if (hold.holdExpiresAt.toMillis() <= Date.now()) {
        throw new Error('Your 15-minute payment hold expired. Release & reserve again.');
      }
      if (hold.mode !== mode || (mode === 'PRE_ORDER' && hold.slotId !== slotId)) {
        throw new Error('Checkout mode or slot changed since the hold was created. Release hold and try again.');
      }

      const slotRef =
        hold.mode === 'PRE_ORDER' && hold.slotId
          ? doc(db, 'time_slots', hold.slotId)
          : null;

      const [slotSnap, queueSnap, walletSnap] = await Promise.all([
        slotRef ? tx.get(slotRef) : Promise.resolve(null),
        hold.mode === 'INSTANT' ? tx.get(queueRef) : Promise.resolve(null),
        paymentMethod === 'CAMPUS_WALLET'
          ? tx.get(walletRef)
          : Promise.resolve(null),
      ]);

      const orderAmount = roundCurrency(hold.totalAmount);

      if (paymentMethod === 'CAMPUS_WALLET' && orderAmount > 0) {
        if (!walletSnap || !walletSnap.exists()) {
          throw new Error(
            'Campus Wallet balance is ₹0. Recharge via Razorpay Test or choose another payment method.'
          );
        }
        const wallet = walletSnap.data() as WalletDoc;
        if (wallet.balance < orderAmount) {
          throw new Error(
            `Insufficient Campus Wallet balance (₹${wallet.balance} available, ₹${orderAmount} needed). Recharge now or pay via Razorpay Test.`
          );
        }

        const nextBalance = roundCurrency(wallet.balance - orderAmount);
        const nextSpent = roundCurrency(wallet.totalSpent + orderAmount);

        tx.update(walletRef, {
          balance: nextBalance,
          totalSpent: nextSpent,
          lastOrderId: preSigned.orderId,
          updatedAt: serverTimestamp(),
        });

        tx.set(wtxRef, {
          id: wtxId,
          userId: firebaseUser.uid,
          type: 'ORDER_PAYMENT',
          amount: orderAmount,
          balanceAfter: nextBalance,
          referenceId: preSigned.orderId,
          description: `Paid for Token ${preSigned.tokenNumber} (${hold.mode})`,
          createdAt: serverTimestamp(),
        });
      }

      const isCounterHold = paymentMethod === 'COUNTER_HOLD';

      const paymentPayload: Record<string, unknown> = {
        id: paymentId,
        userId: firebaseUser.uid,
        userName: safeStudentName,
        purpose: 'ORDER_PAYMENT',
        method: paymentMethod,
        status: isCounterHold ? 'PENDING_COUNTER' : 'PAID',
        amount: orderAmount,
        orderId: preSigned.orderId,
        tokenNumber: preSigned.tokenNumber,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (gatewayOrderId) paymentPayload.gatewayOrderId = gatewayOrderId;
      if (gatewayPaymentId) paymentPayload.gatewayPaymentId = gatewayPaymentId;
      tx.set(paymentRef, paymentPayload);

      const orderPayload: Record<string, unknown> = {
        id: preSigned.orderId,
        userId: firebaseUser.uid,
        studentName: safeStudentName,
        tokenNumber: preSigned.tokenNumber,
        qrToken: preSigned.qrToken,
        mode: hold.mode,
        orderChannel: 'ONLINE',
        items: hold.items,
        totalAmount: orderAmount,
        status: 'PLACED',
        shift,
        idempotencyKey,
        paymentHoldId: holdId,
        paymentId,
        paymentMethod,
        paymentStatus: isCounterHold ? 'HOLD_CONFIRMED' : 'PAID',
        refundStatus: isCounterHold ? 'NOT_APPLICABLE' : 'NONE',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      let etaSummary = 'Instant Queue';

      if (hold.mode === 'PRE_ORDER') {
        if (!slotSnap || !slotSnap.exists()) {
          throw new Error('Selected pickup slot is unavailable.');
        }
        const liveSlot = slotSnap.data() as TimeSlotDoc;
        if (liveSlot.status !== 'OPEN') {
          throw new Error(
            `Slot ${liveSlot.startTime}–${liveSlot.endTime} was closed manually by Kitchen Staff.`
          );
        }

        const slotStartMs = parseSlotDateTimeMs(liveSlot.date, liveSlot.startTime);
        const slotEndMs = parseSlotDateTimeMs(liveSlot.date, liveSlot.endTime);
        const kitchenStartMs = calculateOrderKitchenStartTimeMs(
          slotStartMs,
          hold.items
        );

        orderPayload.slotId = liveSlot.id;
        orderPayload.slotStartTime = Timestamp.fromMillis(slotStartMs);
        orderPayload.slotEndTime = Timestamp.fromMillis(slotEndMs);
        orderPayload.kitchenStartTime = Timestamp.fromMillis(kitchenStartMs);
        orderPayload.readyByTime = Timestamp.fromMillis(slotStartMs);
        etaSummary = `Slot ${liveSlot.startTime}–${liveSlot.endTime}`;
      } else {
        const currentQueue = queueSnap?.exists()
          ? (queueSnap.data() as QueueStateDoc)
          : { activeOrderCount: 0, totalPendingPrepMinutes: 0 };
        const queueWaitMinutes = Math.min(
          60,
          Math.round(currentQueue.activeOrderCount * 3)
        );
        const eta = calculateCartInstantEta(queueWaitMinutes, hold.items);
        orderPayload.etaMinMinutes = eta.minMinutes;
        orderPayload.etaMaxMinutes = eta.maxMinutes;
        orderPayload.readyByTime = Timestamp.fromMillis(
          Date.now() + eta.maxMinutes * 60_000
        );
        etaSummary = `ETA ${eta.minMinutes}–${eta.maxMinutes} min`;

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

      placedNotifMeta = {
        totalAmount: orderAmount,
        mode: hold.mode,
        etaText: etaSummary,
      };

      tx.set(orderRef, orderPayload);
      tx.update(holdRef, {
        status: 'COMPLETED',
        orderId: preSigned.orderId,
        updatedAt: serverTimestamp(),
      });
      tx.update(idemRef, {
        status: 'COMPLETED',
        holdId,
        orderId: preSigned.orderId,
        updatedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        id: auditId,
        actorId: firebaseUser.uid,
        actorName: safeStudentName,
        actorRole: 'student',
        action: 'ORDER_PLACED',
        targetCollection: 'orders',
        targetId: preSigned.orderId,
        summary: `Placed ${hold.mode} order ${preSigned.tokenNumber} via ${paymentMethod} (₹${orderAmount})`,
        afterStatus: 'PLACED',
        createdAt: serverTimestamp(),
      });

      return { orderId: preSigned.orderId, deduplicated: false };
    });

    if (!txResult.deduplicated && placedNotifMeta) {
      const meta = placedNotifMeta as {
        totalAmount: number;
        mode: OrderMode;
        etaText: string;
      };
      void emitNotificationEvent({
        eventType: 'PLACED',
        actorUid: firebaseUser.uid,
        recipientUid: firebaseUser.uid,
        orderId: preSigned.orderId,
        tokenNumber: preSigned.tokenNumber,
        orderStatus: 'PLACED',
        linkPath: `/student/orders?orderId=${preSigned.orderId}`,
        deterministicEventId: `evt-placed-${preSigned.orderId}`,
        variables: {
          tokenNumber: preSigned.tokenNumber,
          mode: meta.mode === 'PRE_ORDER' ? 'Pre-Order' : 'Instant',
          totalAmount: meta.totalAmount,
          etaText: meta.etaText,
        },
      });
    }

    return txResult;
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
      `orders/${preSigned.orderId}`
    );
  }
}
