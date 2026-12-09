'use client';

import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  doc as fsDoc,
  runTransaction,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import { getLocalDateKey, type CampusShiftNum } from '@/lib/domain/slots';
import { evaluateWasteWeightMismatch } from '@/lib/domain/notifications';
import { emitNotificationEvent } from '@/lib/firebase/notificationService';
import type {
  UserRole,
  WasteCategory,
  WasteLogDoc,
  WasteMealPeriod,
  WastePickupRequestDoc,
} from '@/types/firestore';

export interface WasteActor {
  uid: string;
  name: string;
  role: UserRole;
}

function createId(prefix: string): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

export function subscribeDateWasteLogs(
  dateKey: string,
  onData: (logs: WasteLogDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const wasteQuery = query(
    collection(db, 'waste_logs'),
    where('date', '==', dateKey),
    limit(50)
  );

  return onSnapshot(
    wasteQuery,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => d.data() as WasteLogDoc);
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
        handleFirestoreError(err, OperationType.LIST, 'waste_logs');
      }
    }
  );
}

export function subscribeWastePickupRequests(
  onData: (requests: WastePickupRequestDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const reqQuery = query(
    collection(db, 'waste_pickup_requests'),
    orderBy('createdAt', 'desc'),
    limit(25)
  );

  return onSnapshot(
    reqQuery,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as WastePickupRequestDoc));
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'waste_pickup_requests');
      }
    }
  );
}

export async function logKitchenWasteAndWastewater(params: {
  actor: WasteActor;
  mealPeriod: WasteMealPeriod;
  category: WasteCategory;
  weightKg: number;
  wastewaterLitres: number;
  reason: string;
  notes?: string;
}): Promise<string> {
  const {
    actor,
    mealPeriod,
    category,
    weightKg,
    wastewaterLitres,
    reason,
    notes,
  } = params;

  const safeKg = Math.max(0, Math.min(10000, Number(weightKg) || 0));
  const safeLitres = Math.max(
    0,
    Math.min(50000, Number(wastewaterLitres) || 0)
  );
  if (safeKg === 0 && safeLitres === 0) {
    throw new Error('Enter food waste (kg) or wastewater (litres) greater than 0.');
  }

  const id = createId('wst');
  const auditId = createId('aud');
  const dateKey = getLocalDateKey();
  const co2SavedKg =
    category === 'SURPLUS_DONATED'
      ? Number((safeKg * 2.5).toFixed(2))
      : 0;

  const batch = writeBatch(db);
  const payload: Record<string, unknown> = {
    id,
    date: dateKey,
    mealPeriod,
    category,
    weightKg: safeKg,
    wastewaterLitres: safeLitres,
    co2SavedKg,
    loggedBy: actor.uid,
    loggedByName: actor.name.slice(0, 80),
    loggedByRole: actor.role,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (reason.trim()) {
    payload.reason = reason.trim().slice(0, 240);
  }
  if (notes?.trim()) {
    payload.notes = notes.trim().slice(0, 400);
  }

  batch.set(doc(db, 'waste_logs', id), payload);
  batch.set(doc(db, 'audit_logs', auditId), {
    id: auditId,
    actorId: actor.uid,
    actorName: actor.name.slice(0, 80),
    actorRole: actor.role,
    action: 'WASTE_LOGGED',
    targetCollection: 'waste_logs',
    targetId: id,
    summary: `Logged ${safeKg} kg (${category}) & ${safeLitres} L wastewater — ${reason.trim().slice(0, 120) || 'Kitchen entry'}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `waste_logs/${id}`);
  }

  return id;
}

export async function requestKitchenWastePickup(params: {
  actor: WasteActor;
  shift: CampusShiftNum;
  estimatedFoodWasteKg: number;
  estimatedWastewaterLitres: number;
  notes?: string;
}): Promise<string> {
  const {
    actor,
    shift,
    estimatedFoodWasteKg,
    estimatedWastewaterLitres,
    notes,
  } = params;

  const id = createId('wpr');
  const auditId = createId('aud');
  const dateKey = getLocalDateKey();
  const safeKg = Math.max(
    0,
    Math.min(10000, Number(estimatedFoodWasteKg) || 0)
  );
  const safeLitres = Math.max(
    0,
    Math.min(50000, Number(estimatedWastewaterLitres) || 0)
  );

  const batch = writeBatch(db);
  const payload: Record<string, unknown> = {
    id,
    date: dateKey,
    requestedBy: actor.uid,
    requestedByName: actor.name.slice(0, 80),
    requestedByRole: actor.role === 'admin' ? 'admin' : 'staff',
    shift,
    estimatedFoodWasteKg: safeKg,
    estimatedWastewaterLitres: safeLitres,
    status: 'PENDING',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (notes?.trim()) {
    payload.notes = notes.trim().slice(0, 400);
  }

  batch.set(doc(db, 'waste_pickup_requests', id), payload);
  batch.set(doc(db, 'audit_logs', auditId), {
    id: auditId,
    actorId: actor.uid,
    actorName: actor.name.slice(0, 80),
    actorRole: actor.role,
    action: 'WASTE_PICKUP_REQUESTED',
    targetCollection: 'waste_pickup_requests',
    targetId: id,
    summary: `Requested Eco Collector pickup (${safeKg} kg waste, ${safeLitres} L wastewater)`,
    afterStatus: 'PENDING',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    void emitNotificationEvent({
      eventType: 'WASTE_PICKUP',
      actorUid: actor.uid,
      recipientUid: 'ROLE_COLLECTOR',
      targetRole: 'collector',
      linkPath: '/collector',
      variables: {
        foodWasteKg: safeKg,
        wastewaterLitres: safeLitres,
        shift,
      },
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.CREATE,
      `waste_pickup_requests/${id}`
    );
  }

  return id;
}

export async function collectorAcceptWastePickup(params: {
  requestId: string;
  actor: WasteActor;
}): Promise<void> {
  const { requestId, actor } = params;
  const reqRef = fsDoc(db, 'waste_pickup_requests', requestId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(reqRef);
      if (!snap.exists()) {
        throw new Error('Pickup request not found.');
      }
      const live = snap.data() as WastePickupRequestDoc;
      if (live.status !== 'PENDING') {
        throw new Error(`Pickup request is already ${live.status}.`);
      }
      tx.update(reqRef, {
        status: 'ASSIGNED',
        assignedCollectorId: actor.uid,
        assignedCollectorName: actor.name.slice(0, 80),
        updatedAt: serverTimestamp(),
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
      OperationType.UPDATE,
      `waste_pickup_requests/${requestId}`
    );
  }
}

export async function collectorCompleteWastePickup(params: {
  requestId: string;
  actor: WasteActor;
  collectedFoodWasteKg: number;
  collectedWastewaterLitres: number;
  notes?: string;
}): Promise<{ weightMismatch: boolean; varianceKg: number; variancePercent: number }> {
  const {
    requestId,
    actor,
    collectedFoodWasteKg,
    collectedWastewaterLitres,
    notes,
  } = params;

  const safeCollectedKg = Math.max(
    0,
    Math.min(10000, Number(collectedFoodWasteKg) || 0)
  );
  const safeCollectedLitres = Math.max(
    0,
    Math.min(50000, Number(collectedWastewaterLitres) || 0)
  );

  const reqRef = fsDoc(db, 'waste_pickup_requests', requestId);
  const logId = createId('wst');
  const logRef = fsDoc(db, 'waste_logs', logId);
  const receivedAuditId = createId('aud');
  const mismatchAuditId = createId('aud');

  try {
    let mismatchResult = evaluateWasteWeightMismatch({
      estimatedKg: 0,
      collectedKg: safeCollectedKg,
    });

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(reqRef);
      if (!snap.exists()) {
        throw new Error('Pickup request not found.');
      }
      const live = snap.data() as WastePickupRequestDoc;
      if (live.status === 'COLLECTED') {
        throw new Error('Pickup request was already marked COLLECTED.');
      }

      mismatchResult = evaluateWasteWeightMismatch({
        estimatedKg: live.estimatedFoodWasteKg,
        collectedKg: safeCollectedKg,
      });

      const patch: Record<string, unknown> = {
        status: 'COLLECTED',
        assignedCollectorId: actor.uid,
        assignedCollectorName: actor.name.slice(0, 80),
        collectedFoodWasteKg: safeCollectedKg,
        collectedWastewaterLitres: safeCollectedLitres,
        weightVarianceKg: mismatchResult.varianceKg,
        weightMismatchFlag: mismatchResult.isMismatch,
        collectedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (notes?.trim()) {
        patch.notes = notes.trim().slice(0, 400);
      }

      tx.update(reqRef, patch);

      tx.set(logRef, {
        id: logId,
        date: live.date,
        mealPeriod: live.shift === 2 ? 'DINNER' : 'LUNCH',
        category: 'PREP_WASTE',
        weightKg: safeCollectedKg,
        wastewaterLitres: safeCollectedLitres,
        co2SavedKg: Number((safeCollectedKg * 0.8).toFixed(2)),
        reason: `Collector weighed pickup ${live.id}`,
        ...(notes?.trim() ? { notes: notes.trim().slice(0, 400) } : {}),
        loggedBy: actor.uid,
        loggedByName: actor.name.slice(0, 80),
        loggedByRole: 'collector',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(fsDoc(db, 'audit_logs', receivedAuditId), {
        id: receivedAuditId,
        actorId: actor.uid,
        actorName: actor.name.slice(0, 80),
        actorRole: actor.role,
        action: 'WASTE_PICKUP_COLLECTED',
        targetCollection: 'waste_pickup_requests',
        targetId: live.id,
        summary: `Collector verified ${safeCollectedKg} kg food waste & ${safeCollectedLitres} L wastewater (Est: ${live.estimatedFoodWasteKg} kg)`,
        beforeStatus: live.status,
        afterStatus: 'COLLECTED',
        createdAt: serverTimestamp(),
      });

      if (mismatchResult.isMismatch) {
        tx.set(fsDoc(db, 'audit_logs', mismatchAuditId), {
          id: mismatchAuditId,
          actorId: actor.uid,
          actorName: actor.name.slice(0, 80),
          actorRole: actor.role,
          action: 'WEIGHT_MISMATCH_FLAGGED',
          targetCollection: 'waste_pickup_requests',
          targetId: live.id,
          summary: `Weight mismatch flagged: est ${mismatchResult.estimatedKg} kg vs collected ${mismatchResult.collectedKg} kg (${mismatchResult.variancePercent}% diff)`,
          oldValue: `${mismatchResult.estimatedKg} kg`,
          newValue: `${mismatchResult.collectedKg} kg`,
          createdAt: serverTimestamp(),
        });
      }
    });

    void emitNotificationEvent({
      eventType: 'WASTE_RECEIVED',
      actorUid: actor.uid,
      recipientUid: 'ROLE_STAFF',
      targetRole: 'staff',
      linkPath: '/staff',
      variables: {
        collectedWeightKg: safeCollectedKg,
        collectedLitres: safeCollectedLitres,
        collectorName: actor.name,
      },
    });

    if (mismatchResult.isMismatch) {
      void emitNotificationEvent({
        eventType: 'WEIGHT_MISMATCH',
        actorUid: actor.uid,
        recipientUid: 'ROLE_ADMIN',
        targetRole: 'admin',
        linkPath: '/admin',
        variables: {
          estimatedWeightKg: mismatchResult.estimatedKg,
          collectedWeightKg: mismatchResult.collectedKg,
          varianceKg: mismatchResult.varianceKg,
          variancePercent: mismatchResult.variancePercent,
        },
      });
    }

    return {
      weightMismatch: mismatchResult.isMismatch,
      varianceKg: mismatchResult.varianceKg,
      variancePercent: mismatchResult.variancePercent,
    };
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
      `waste_pickup_requests/${requestId}`
    );
  }
}
