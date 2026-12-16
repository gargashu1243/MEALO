'use client';

import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import {
  evaluateOrderCancellation,
  getOrderExpiryStatus,
  roundCurrency,
} from '@/lib/domain/cancellation';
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
import type {
  CancellationRequestDoc,
  OrderDoc,
  PaymentDoc,
  PaymentMethod,
  QueueStateDoc,
  RefundDoc,
  TimeSlotDoc,
  UserRole,
  WalletDoc,
  WalletTransactionDoc,
} from '@/types/firestore';

function createRandomId(prefix: string): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

function normalizeDisplayName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '').trim().slice(0, 80);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export function subscribeStudentWallet(
  uid: string,
  onData: (wallet: WalletDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!uid) {
    onData(null);
    return () => {};
  }
  const walletRef = doc(db, 'wallets', uid);
  return onSnapshot(
    walletRef,
    (snap) => {
      onData(snap.exists() ? (snap.data() as WalletDoc) : null);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.GET, `wallets/${uid}`);
    }
  );
}

export function subscribeWalletTransactions(
  uid: string,
  onData: (txs: WalletTransactionDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'wallet_transactions'),
    where('userId', '==', uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as WalletTransactionDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'wallet_transactions');
    }
  );
}

export function subscribeStudentPayments(
  uid: string,
  onData: (payments: PaymentDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'payments'),
    where('userId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as PaymentDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'payments');
    }
  );
}

export function subscribeAllPayments(
  onData: (payments: PaymentDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'payments'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as PaymentDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'payments');
    }
  );
}

export async function fetchAllPayments(
  limitCount = 120
): Promise<PaymentDoc[]> {
  const snap = await getDocs(query(collection(db, 'payments'), limit(limitCount)));
  const rows = snap.docs.map((d) => d.data() as PaymentDoc);
  rows.sort(
    (a, b) =>
      (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
  );
  return rows;
}

export function subscribeStudentRefunds(
  uid: string,
  onData: (refunds: RefundDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'refunds'),
    where('userId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as RefundDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'refunds');
    }
  );
}

export function subscribeAllRefunds(
  onData: (refunds: RefundDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'refunds'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as RefundDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, 'refunds');
    }
  );
}

export async function fetchAllRefunds(
  limitCount = 120
): Promise<RefundDoc[]> {
  const snap = await getDocs(query(collection(db, 'refunds'), limit(limitCount)));
  const rows = snap.docs.map((d) => d.data() as RefundDoc);
  rows.sort(
    (a, b) =>
      (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
  );
  return rows;
}

export function subscribeStudentCancellationRequests(
  uid: string,
  onData: (reqs: CancellationRequestDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, 'cancellation_requests'),
    where('userId', '==', uid),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as CancellationRequestDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else
        handleFirestoreError(err, OperationType.LIST, 'cancellation_requests');
    }
  );
}

export function subscribeAllCancellationRequests(
  onData: (reqs: CancellationRequestDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'cancellation_requests'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => d.data() as CancellationRequestDoc);
      rows.sort(
        (a, b) =>
          (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
      );
      onData(rows);
    },
    (err) => {
      if (onError) onError(err);
      else
        handleFirestoreError(err, OperationType.LIST, 'cancellation_requests');
    }
  );
}

export async function fetchAllCancellationRequests(
  limitCount = 120
): Promise<CancellationRequestDoc[]> {
  const snap = await getDocs(
    query(collection(db, 'cancellation_requests'), limit(limitCount))
  );
  const rows = snap.docs.map((d) => d.data() as CancellationRequestDoc);
  rows.sort(
    (a, b) =>
      (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
  );
  return rows;
}

export async function rechargeWalletWithRazorpayTest(params: {
  uid: string;
  studentName: string;
  amountInr: number;
  gatewayOrderId: string;
  gatewayPaymentId: string;
}): Promise<{ paymentId: string; newBalance: number }> {
  const { uid, studentName, gatewayOrderId, gatewayPaymentId } = params;
  const amount = roundCurrency(params.amountInr);
  if (amount <= 0 || amount > 50000) {
    throw new Error('Recharge amount must be between ₹1 and ₹50,000.');
  }

  const walletRef = doc(db, 'wallets', uid);
  const paymentId = createRandomId('pay');
  const paymentRef = doc(db, 'payments', paymentId);
  const wtxId = createRandomId('wtx');
  const wtxRef = doc(db, 'wallet_transactions', wtxId);
  const auditId = createRandomId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);
  const safeName = normalizeDisplayName(studentName, 'Campus Student');

  try {
    return await runTransaction(db, async (tx) => {
      const walletSnap = await tx.get(walletRef);
      const existingWallet = walletSnap.exists()
        ? (walletSnap.data() as WalletDoc)
        : null;

      const nextBalance = roundCurrency(
        (existingWallet?.balance ?? 0) + amount
      );
      const nextRecharged = roundCurrency(
        (existingWallet?.totalRecharged ?? 0) + amount
      );

      if (nextBalance > 100000) {
        throw new Error('Maximum Campus Wallet balance limit is ₹1,00,000.');
      }

      tx.set(paymentRef, {
        id: paymentId,
        userId: uid,
        userName: safeName,
        purpose: 'WALLET_RECHARGE',
        method: 'RAZORPAY_TEST',
        status: 'PAID',
        amount,
        gatewayOrderId,
        gatewayPaymentId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (existingWallet) {
        tx.update(walletRef, {
          balance: nextBalance,
          totalRecharged: nextRecharged,
          lastPaymentId: paymentId,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(walletRef, {
          uid,
          balance: nextBalance,
          totalRecharged: amount,
          totalSpent: 0,
          totalRefunded: 0,
          lastPaymentId: paymentId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(wtxRef, {
        id: wtxId,
        userId: uid,
        type: 'RECHARGE',
        amount,
        balanceAfter: nextBalance,
        referenceId: paymentId,
        description: `Razorpay Test recharge (${gatewayPaymentId})`,
        createdAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        id: auditId,
        actorId: uid,
        actorName: safeName,
        actorRole: 'student',
        action: 'WALLET_RECHARGED',
        targetCollection: 'wallets',
        targetId: uid,
        summary: `Recharged Campus Wallet by ₹${amount} via Razorpay Test`,
        newValue: `₹${nextBalance}`,
        createdAt: serverTimestamp(),
      });

      return { paymentId, newBalance: nextBalance };
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('Missing or insufficient permissions')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `wallets/${uid}`);
  }
}

export async function studentCancelOrderWithRefund(params: {
  orderId: string;
  actorUid: string;
  actorName: string;
  reason: string;
}): Promise<{ refundedAmount: number; refundId?: string }> {
  const { orderId, actorUid, actorName, reason } = params;
  const trimmedReason = reason.trim().slice(0, 240);
  if (trimmedReason.length < 3) {
    throw new Error('Please enter a cancellation reason (at least 3 characters).');
  }

  const orderRef = doc(db, 'orders', orderId);
  const queueRef = doc(db, 'queue_state', 'live');
  const refundId = createRandomId('ref');
  const refundRef = doc(db, 'refunds', refundId);
  const wtxId = createRandomId('wtx');
  const wtxRef = doc(db, 'wallet_transactions', wtxId);
  const auditId = createRandomId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);
  const safeActor = normalizeDisplayName(actorName, 'Campus Student');

  try {
    let cancelMeta: {
      tokenNumber: string;
      mode: OrderDoc['mode'];
      refundedAmount: number;
      refundId?: string;
    } | null = null;

    const txResult = await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) {
        throw new Error('Order not found.');
      }
      const liveOrder = orderSnap.data() as OrderDoc;
      if (liveOrder.userId !== actorUid) {
        throw new Error('You can only cancel your own orders.');
      }

      const evaluation = evaluateOrderCancellation(liveOrder, Date.now());
      if (!evaluation.canSelfCancel) {
        throw new Error(
          evaluation.blockingReason ||
            'Cancellation window closed. Please submit an Admin approval request.'
        );
      }

      const slotRef =
        liveOrder.mode === 'PRE_ORDER' && liveOrder.slotId
          ? doc(db, 'time_slots', liveOrder.slotId)
          : null;
      const countsInQueue = isOrderCountedInQueue(liveOrder);
      const paymentRef = liveOrder.paymentId
        ? doc(db, 'payments', liveOrder.paymentId)
        : null;
      const walletRef = doc(db, 'wallets', actorUid);

      const [slotSnap, queueSnap, paymentSnap, walletSnap] = await Promise.all([
        slotRef ? tx.get(slotRef) : Promise.resolve(null),
        countsInQueue ? tx.get(queueRef) : Promise.resolve(null),
        paymentRef ? tx.get(paymentRef) : Promise.resolve(null),
        tx.get(walletRef),
      ]);

      const wasPaid = liveOrder.paymentStatus === 'PAID';
      const refundAmount = wasPaid ? roundCurrency(liveOrder.totalAmount) : 0;

      const orderPatch: Record<string, unknown> = {
        status: 'CANCELLED',
        cancelledBy: actorUid,
        cancelledAt: serverTimestamp(),
        cancelReason: trimmedReason,
        refundStatus: wasPaid ? 'REFUNDED' : 'NOT_APPLICABLE',
        updatedAt: serverTimestamp(),
      };
      if (wasPaid) {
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
            updatedBy: actorUid,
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
            status: wasPaid ? 'REFUNDED' : 'CANCELLED',
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (wasPaid) {
        const refundPayload: Record<string, unknown> = {
          id: refundId,
          orderId: liveOrder.id,
          tokenNumber: liveOrder.tokenNumber,
          userId: actorUid,
          studentName: normalizeDisplayName(liveOrder.studentName, safeActor),
          originalMethod: liveOrder.paymentMethod ?? 'CAMPUS_WALLET',
          refundMethod: 'CAMPUS_WALLET',
          amount: refundAmount,
          reason: trimmedReason,
          status: 'COMPLETED',
          processedBy: actorUid,
          processedByRole: 'student',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (liveOrder.paymentId) {
          refundPayload.paymentId = liveOrder.paymentId;
        }
        tx.set(refundRef, refundPayload);

        if (refundAmount > 0) {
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
              uid: actorUid,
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
            userId: actorUid,
            type: 'REFUND',
            amount: refundAmount,
            balanceAfter: nextBalance,
            referenceId: refundId,
            description: `Instant refund for cancelled Token ${liveOrder.tokenNumber}`,
            createdAt: serverTimestamp(),
          });
        }
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actorUid,
        actorName: safeActor,
        actorRole: 'student',
        action: 'ORDER_CANCELLED',
        targetCollection: 'orders',
        targetId: liveOrder.id,
        summary: wasPaid
          ? `Student cancelled ${liveOrder.tokenNumber}; ₹${refundAmount} refunded to wallet`
          : `Student cancelled pay-at-counter ${liveOrder.tokenNumber}`,
        beforeStatus: liveOrder.status,
        afterStatus: 'CANCELLED',
        newValue: trimmedReason,
        createdAt: serverTimestamp(),
      });

      cancelMeta = {
        tokenNumber: liveOrder.tokenNumber,
        mode: liveOrder.mode,
        refundedAmount: refundAmount,
        refundId: wasPaid ? refundId : undefined,
      };

      return {
        refundedAmount: refundAmount,
        refundId: wasPaid ? refundId : undefined,
      };
    });

    if (cancelMeta) {
      const meta = cancelMeta as {
        tokenNumber: string;
        mode: OrderDoc['mode'];
        refundedAmount: number;
      };
      void emitNotificationEvent({
        eventType: 'CANCELLED_REFUND',
        actorUid,
        recipientUid: actorUid,
        orderId,
        tokenNumber: meta.tokenNumber,
        orderStatus: 'CANCELLED',
        linkPath: `/student/wallet`,
        deterministicEventId: `evt-cancel-${orderId}`,
        variables: {
          tokenNumber: meta.tokenNumber,
          refundAmount: meta.refundedAmount,
          reason: trimmedReason,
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
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function studentRequestOrderCancellation(params: {
  order: OrderDoc;
  actorUid: string;
  actorName: string;
  reason: string;
}): Promise<{ requestId: string }> {
  const { order, actorUid, actorName, reason } = params;
  const trimmedReason = reason.trim().slice(0, 240);
  if (trimmedReason.length < 3) {
    throw new Error('Please provide a reason (at least 3 characters) for Admin review.');
  }
  if (!['PLACED', 'ACCEPTED', 'PREPARING', 'READY'].includes(order.status)) {
    throw new Error('Only active orders can be requested for cancellation.');
  }

  const requestId = createRandomId('creq');
  const reqRef = doc(db, 'cancellation_requests', requestId);
  const auditId = createRandomId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);
  const safeActor = normalizeDisplayName(actorName, 'Campus Student');

  try {
    await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(doc(db, 'orders', order.id));
      if (!orderSnap.exists()) {
        throw new Error('Order not found.');
      }
      const live = orderSnap.data() as OrderDoc;
      if (live.userId !== actorUid) {
        throw new Error('Order belongs to another account.');
      }
      if (!['PLACED', 'ACCEPTED', 'PREPARING', 'READY'].includes(live.status)) {
        throw new Error(`Order is already ${live.status}.`);
      }

      const payload: Record<string, unknown> = {
        id: requestId,
        orderId: live.id,
        tokenNumber: live.tokenNumber,
        userId: actorUid,
        studentName: normalizeDisplayName(live.studentName, safeActor),
        orderStatus: live.status,
        orderMode: live.mode,
        totalAmount: live.totalAmount,
        reason: trimmedReason,
        status: 'PENDING',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (live.paymentMethod) payload.paymentMethod = live.paymentMethod;
      if (live.paymentStatus) payload.paymentStatus = live.paymentStatus;

      tx.set(reqRef, payload);
      tx.set(auditRef, {
        id: auditId,
        actorId: actorUid,
        actorName: safeActor,
        actorRole: 'student',
        action: 'CANCELLATION_REQUESTED',
        targetCollection: 'cancellation_requests',
        targetId: requestId,
        summary: `Requested Admin cancellation for ${live.tokenNumber} (${live.status})`,
        beforeStatus: live.status,
        newValue: trimmedReason,
        createdAt: serverTimestamp(),
      });
    });

    return { requestId };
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
      `cancellation_requests/${requestId}`
    );
  }
}

export async function adminReviewCancellationRequest(params: {
  request: CancellationRequestDoc;
  decision: 'APPROVED' | 'REJECTED';
  adminUid: string;
  adminName: string;
  adminNote?: string;
}): Promise<{ refundedAmount: number }> {
  const { request, decision, adminUid, adminName, adminNote } = params;
  const reqRef = doc(db, 'cancellation_requests', request.id);
  const orderRef = doc(db, 'orders', request.orderId);
  const queueRef = doc(db, 'queue_state', 'live');
  const refundId = createRandomId('ref');
  const refundRef = doc(db, 'refunds', refundId);
  const wtxId = createRandomId('wtx');
  const wtxRef = doc(db, 'wallet_transactions', wtxId);
  const auditId = createRandomId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);
  const safeAdmin = normalizeDisplayName(adminName, 'Canteen Admin');
  const trimmedNote = (adminNote ?? '').trim().slice(0, 240);

  try {
    let approvedOrderMeta: {
      orderId: string;
      tokenNumber: string;
      mode: OrderDoc['mode'];
      userId: string;
      wasReady: boolean;
      refundedAmount: number;
      reason: string;
    } | null = null;

    const txResult = await runTransaction(db, async (tx) => {
      const [reqSnap, orderSnap] = await Promise.all([
        tx.get(reqRef),
        tx.get(orderRef),
      ]);

      if (!reqSnap.exists()) {
        throw new Error('Cancellation request not found.');
      }
      const liveReq = reqSnap.data() as CancellationRequestDoc;
      if (liveReq.status !== 'PENDING') {
        throw new Error(`Request is already ${liveReq.status}.`);
      }
      if (!orderSnap.exists()) {
        throw new Error('Linked order not found.');
      }
      const liveOrder = orderSnap.data() as OrderDoc;

      if (decision === 'REJECTED') {
        tx.update(reqRef, {
          status: 'REJECTED',
          reviewedBy: adminUid,
          reviewedByName: safeAdmin,
          reviewedAt: serverTimestamp(),
          adminNote: trimmedNote || 'Rejected by Canteen Admin',
          updatedAt: serverTimestamp(),
        });

        tx.set(auditRef, {
          id: auditId,
          actorId: adminUid,
          actorName: safeAdmin,
          actorRole: 'admin',
          action: 'CANCELLATION_REJECTED',
          targetCollection: 'cancellation_requests',
          targetId: liveReq.id,
          summary: `Rejected cancellation request for Token ${liveOrder.tokenNumber}`,
          beforeStatus: 'PENDING',
          afterStatus: 'REJECTED',
          newValue: trimmedNote || undefined,
          createdAt: serverTimestamp(),
        });

        return { refundedAmount: 0 };
      }

      if (['CANCELLED', 'EXPIRED', 'PICKED_UP'].includes(liveOrder.status)) {
        throw new Error(
          `Order ${liveOrder.tokenNumber} is already ${liveOrder.status} and cannot be cancelled.`
        );
      }

      const slotRef =
        liveOrder.mode === 'PRE_ORDER' && liveOrder.slotId
          ? doc(db, 'time_slots', liveOrder.slotId)
          : null;
      const countsInQueue = isOrderCountedInQueue(liveOrder);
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
      const refundAmount = wasPaid ? roundCurrency(liveOrder.totalAmount) : 0;

      tx.update(reqRef, {
        status: 'APPROVED',
        reviewedBy: adminUid,
        reviewedByName: safeAdmin,
        reviewedAt: serverTimestamp(),
        adminNote: trimmedNote || 'Approved & processed by Admin',
        updatedAt: serverTimestamp(),
      });

      const orderPatch: Record<string, unknown> = {
        status: 'CANCELLED',
        cancelledBy: adminUid,
        cancelledAt: serverTimestamp(),
        cancelReason: liveReq.reason,
        cancellationRequestId: liveReq.id,
        refundStatus: wasPaid ? 'REFUNDED' : 'NOT_APPLICABLE',
        updatedAt: serverTimestamp(),
      };
      if (wasPaid) {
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
            status: wasPaid ? 'REFUNDED' : 'CANCELLED',
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (wasPaid) {
        const refundPayload: Record<string, unknown> = {
          id: refundId,
          orderId: liveOrder.id,
          tokenNumber: liveOrder.tokenNumber,
          userId: liveOrder.userId,
          studentName: normalizeDisplayName(
            liveOrder.studentName,
            liveReq.studentName
          ),
          originalMethod: liveOrder.paymentMethod ?? 'CAMPUS_WALLET',
          refundMethod: 'CAMPUS_WALLET',
          amount: refundAmount,
          reason: liveReq.reason,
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

        if (refundAmount > 0) {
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
            description: `Admin-approved refund for Token ${liveOrder.tokenNumber}`,
            createdAt: serverTimestamp(),
          });
        }
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: adminUid,
        actorName: safeAdmin,
        actorRole: 'admin',
        action: 'CANCELLATION_APPROVED',
        targetCollection: 'cancellation_requests',
        targetId: liveReq.id,
        summary: wasPaid
          ? `Approved cancellation for ${liveOrder.tokenNumber}; ₹${refundAmount} refunded to wallet`
          : `Approved cancellation for ${liveOrder.tokenNumber}`,
        beforeStatus: liveOrder.status,
        afterStatus: 'CANCELLED',
        newValue: trimmedNote || liveReq.reason,
        createdAt: serverTimestamp(),
      });

      approvedOrderMeta = {
        orderId: liveOrder.id,
        tokenNumber: liveOrder.tokenNumber,
        mode: liveOrder.mode,
        userId: liveOrder.userId,
        wasReady: liveOrder.status === 'READY',
        refundedAmount: refundAmount,
        reason: liveReq.reason,
      };

      return { refundedAmount: refundAmount };
    });

    if (approvedOrderMeta) {
      const meta = approvedOrderMeta as {
        orderId: string;
        tokenNumber: string;
        mode: OrderDoc['mode'];
        userId: string;
        wasReady: boolean;
        refundedAmount: number;
        reason: string;
      };
      if (meta.wasReady) {
        void syncCounterDisplayToken({
          orderId: meta.orderId,
          tokenNumber: meta.tokenNumber,
          mode: meta.mode,
          status: 'CANCELLED',
        });
      }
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
          reason: meta.reason,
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
      OperationType.UPDATE,
      `cancellation_requests/${request.id}`
    );
  }
}

export async function expireReadyOrderTransaction(params: {
  orderId: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
}): Promise<boolean> {
  const { orderId, actorUid, actorName, actorRole } = params;
  const orderRef = doc(db, 'orders', orderId);
  const queueRef = doc(db, 'queue_state', 'live');
  const auditId = createRandomId('aud');
  const auditRef = doc(db, 'audit_logs', auditId);
  const safeActor = normalizeDisplayName(actorName, 'Campus User');

  try {
    let expiredDisplayMeta: { tokenNumber: string; mode: OrderDoc['mode'] } | null = null;
    const didExpire = await runTransaction(db, async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) return false;
      const live = orderSnap.data() as OrderDoc;
      if (live.status !== 'READY') return false;

      const expiry = getOrderExpiryStatus(live, Date.now());
      if (!expiry.isExpiredDue) return false;

      const countsInQueue = isOrderCountedInQueue(live);
      const queueSnap = countsInQueue ? await tx.get(queueRef) : null;

      tx.update(orderRef, {
        status: 'EXPIRED',
        expiredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (countsInQueue && queueSnap && queueSnap.exists()) {
        const mutation = buildQueueCounterMutation({
          current: queueSnap.data() as QueueStateDoc,
          deltaActiveOrders: -1,
          deltaPrepMinutes: 0,
        });
        tx.update(queueRef, mutation.payload);
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actorUid,
        actorName: safeActor,
        actorRole,
        action: 'ORDER_EXPIRED',
        targetCollection: 'orders',
        targetId: live.id,
        summary: `Token ${live.tokenNumber} expired 20 minutes after READY`,
        beforeStatus: 'READY',
        afterStatus: 'EXPIRED',
        createdAt: serverTimestamp(),
      });

      expiredDisplayMeta = { tokenNumber: live.tokenNumber, mode: live.mode };
      return true;
    });

    if (didExpire && expiredDisplayMeta) {
      const meta = expiredDisplayMeta as {
        tokenNumber: string;
        mode: OrderDoc['mode'];
      };
      void syncCounterDisplayToken({
        orderId,
        tokenNumber: meta.tokenNumber,
        mode: meta.mode,
        status: 'EXPIRED',
      });
    }

    return didExpire;
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes('Missing or insufficient permissions')
    ) {
      // Clock skew vs Firestore request.time near the 20m boundary: allow retry on next tick
      return false;
    }
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export function computeTimestampMs(ts?: Timestamp): number | null {
  return ts?.toMillis?.() ?? null;
}
