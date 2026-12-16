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
import { calculateCartQueueEta } from '@/lib/domain/scheduling';
import type { CampusShiftNum } from '@/lib/domain/slots';
import { roundCurrency } from '@/lib/domain/cancellation';
import { emitNotificationEvent } from '@/lib/firebase/notificationService';
import {
  buildQueueCounterMutation,
  normalizeQueueStateDoc,
  resolveEffectiveQueueState,
} from '@/lib/firebase/queueHelpers';
import type {
  CanteenSettingsDoc,
  OrderDoc,
  OrderItemSnapshot,
  OrderMode,
  PaymentHoldDoc,
  PaymentMethod,
  PublicMetricsDoc,
  QueueStateDoc,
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
      onData(
        normalizeQueueStateDoc(
          snap.exists() ? (snap.data() as QueueStateDoc) : null
        )
      );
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
  if (!uid) {
    onData([]);
    return () => {};
  }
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
  if (!uid) {
    onData([]);
    return () => {};
  }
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
  mode: 'INSTANT' | 'ADVANCE';
  neededByMs?: number | null;
  items: OrderItemSnapshot[];
  totalAmount: number;
  idempotencyKey: string;
}): Promise<{
  holdId?: string;
  alreadyCompletedOrderId?: string;
  holdExpiresAtMs?: number;
}> {
  const { uid, shift, mode, neededByMs, items, totalAmount, idempotencyKey } =
    params;

  if (items.length === 0 || items.length > 20) {
    throw new Error('Order must include between 1 and 20 items.');
  }

  if (mode === 'ADVANCE') {
    if (!neededByMs || !Number.isFinite(neededByMs)) {
      throw new Error(
        'Select a "Needed by" pickup date & time for advance-only items.'
      );
    }
    if (neededByMs < Date.now() + 5 * 60_000) {
      throw new Error(
        '"Needed by" time must be at least 5 minutes from now.'
      );
    }
    if (neededByMs > Date.now() + 7 * 86_400_000) {
      throw new Error(
        '"Needed by" time cannot be more than 7 days in the future.'
      );
    }
  }

  const idemRef = doc(db, 'idempotency_keys', idempotencyKey);
  const queueRef = doc(db, 'queue_state', 'live');
  const settingsRef = doc(db, 'canteen_settings', 'default');
  const newHoldId = createRandomId('hold');
  const newHoldRef = doc(db, 'payment_holds', newHoldId);

  try {
    return await runTransaction(db, async (tx) => {
      const [idemSnap, queueSnap, settingsSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(queueRef),
        tx.get(settingsRef),
      ]);

      const existingHoldId = idemSnap.exists()
        ? (idemSnap.data() as { holdId?: string; orderId?: string; status?: string })
            .holdId
        : undefined;

      if (idemSnap.exists()) {
        const idemData = idemSnap.data() as {
          status?: string;
          orderId?: string;
        };
        if (idemData.status === 'COMPLETED' && idemData.orderId) {
          return { alreadyCompletedOrderId: idemData.orderId };
        }
      }

      const existingHoldSnap = existingHoldId
        ? await tx.get(doc(db, 'payment_holds', existingHoldId))
        : null;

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

      const settingsData = settingsSnap.exists()
        ? (settingsSnap.data() as CanteenSettingsDoc)
        : null;
      if (settingsData?.emergencyOrdersPaused) {
        throw new Error(
          'Ordering is temporarily paused by Canteen Admin. Please check announcements.'
        );
      }

      const queueData = queueSnap.exists()
        ? (queueSnap.data() as QueueStateDoc)
        : null;
      const resolvedQueue = resolveEffectiveQueueState(queueData);
      if (resolvedQueue.queueStatus === 'BUSY') {
        const reasonSuffix = resolvedQueue.busyReason
          ? ` (${resolvedQueue.busyReason})`
          : '';
        throw new Error(
          `Kitchen is temporarily marked Busy by Staff${reasonSuffix}. Ordering will resume once Staff switches back to Accepting Orders.`
        );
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
      if (mode === 'ADVANCE' && neededByMs) {
        holdPayload.neededByTime = Timestamp.fromMillis(neededByMs);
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
  holdId: string;
  reasonStatus?: 'RELEASED' | 'EXPIRED';
}): Promise<void> {
  const { holdId, reasonStatus = 'RELEASED' } = params;
  const holdRef = doc(db, 'payment_holds', holdId);

  try {
    await runTransaction(db, async (tx) => {
      const holdSnap = await tx.get(holdRef);
      if (!holdSnap.exists()) return;
      const hold = holdSnap.data() as PaymentHoldDoc;
      if (hold.status !== 'HELD') return;

      tx.update(holdRef, {
        status: reasonStatus,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payment_holds/${holdId}`);
  }
}

async function requestSignedOrderCredentials(params: {
  firebaseUser: FirebaseUser;
  idempotencyKey: string;
  mode: OrderMode;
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
  mode: 'INSTANT' | 'ADVANCE';
  neededByMs?: number | null;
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
    neededByMs,
    paymentMethod,
    gatewayOrderId,
    gatewayPaymentId,
  } = params;

  const holdRef = doc(db, 'payment_holds', holdId);
  const idemRef = doc(db, 'idempotency_keys', idempotencyKey);
  const queueRef = doc(db, 'queue_state', 'live');
  const settingsRef = doc(db, 'canteen_settings', 'default');
  const walletRef = doc(db, 'wallets', firebaseUser.uid);
  const metricsRef = doc(db, 'public_metrics', 'canteen');

  const preSigned = await requestSignedOrderCredentials({
    firebaseUser,
    idempotencyKey,
    mode,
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

      const [holdSnap, queueSnap, settingsSnap, walletSnap, metricsSnap] = await Promise.all([
        tx.get(holdRef),
        tx.get(queueRef),
        tx.get(settingsRef),
        paymentMethod === 'CAMPUS_WALLET'
          ? tx.get(walletRef)
          : Promise.resolve(null),
        tx.get(metricsRef),
      ]);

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
      if (hold.mode !== mode) {
        throw new Error(
          'Checkout order mode changed since the hold was created. Release hold and try again.'
        );
      }

      const settingsData = settingsSnap.exists()
        ? (settingsSnap.data() as CanteenSettingsDoc)
        : null;
      if (settingsData?.emergencyOrdersPaused) {
        throw new Error('Ordering is currently paused by Canteen Admin.');
      }

      const existingQueue = queueSnap.exists()
        ? (queueSnap.data() as QueueStateDoc)
        : null;
      const resolvedQueue = resolveEffectiveQueueState(existingQueue);
      if (resolvedQueue.queueStatus === 'BUSY') {
        const reasonSuffix = resolvedQueue.busyReason
          ? ` (${resolvedQueue.busyReason})`
          : '';
        throw new Error(
          `Kitchen is marked Busy by Staff${reasonSuffix}. Release hold or wait until Staff switches back to Accepting Orders.`
        );
      }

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

      if (hold.mode === 'ADVANCE') {
        const targetTs =
          hold.neededByTime ??
          (neededByMs ? Timestamp.fromMillis(neededByMs) : null);
        if (!targetTs) {
          throw new Error('Missing "Needed by" timestamp for advance order.');
        }
        orderPayload.neededByTime = targetTs;
        orderPayload.advanceApprovalStatus = 'PENDING_APPROVAL';
        orderPayload.readyByTime = targetTs;
        const neededLabel = targetTs.toDate().toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
        etaSummary = `Needed by ${neededLabel} (Awaiting Approval)`;
      } else {
        const eta = calculateCartQueueEta(
          resolvedQueue.pendingQtyByItem,
          hold.items,
          {
            kitchenDelayMinutes: resolvedQueue.kitchenDelayMinutes,
            queueStatus: resolvedQueue.queueStatus,
            busyReason: resolvedQueue.busyReason,
            delayNote: resolvedQueue.delayNote,
          }
        );
        orderPayload.etaMinMinutes = eta.minMinutes;
        orderPayload.etaMaxMinutes = eta.maxMinutes;
        if (resolvedQueue.kitchenDelayMinutes > 0) {
          orderPayload.delayMinutes = resolvedQueue.kitchenDelayMinutes;
        }
        orderPayload.readyByTime = Timestamp.fromMillis(
          Date.now() + eta.midpointMinutes * 60_000
        );
        etaSummary =
          eta.kind === 'INSTANT'
            ? eta.delayMinutes > 0
              ? `Instant (+${eta.delayMinutes}m delay · by ${eta.expectedClockText})`
              : 'Instant pickup'
            : `ETA ${eta.minMinutes}–${eta.maxMinutes} min (by ${eta.expectedClockText})`;

        const queueMutation = buildQueueCounterMutation({
          current: existingQueue,
          deltaActiveOrders: 1,
          deltaPrepMinutes: eta.ownPrepMinutes,
          deltaItems: { items: hold.items, direction: 1 },
        });
        if (queueMutation.mode === 'create') {
          tx.set(queueRef, queueMutation.payload);
        } else {
          tx.update(queueRef, queueMutation.payload);
        }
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

      const currentMetrics = metricsSnap.exists()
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
          mode:
            meta.mode === 'ADVANCE'
              ? 'Advance (Approval Pending)'
              : 'Instant',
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
