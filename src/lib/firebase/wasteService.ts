'use client';

import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import { getLocalDateKey, type CampusShiftNum } from '@/lib/domain/slots';
import {
  calculateCompostYieldKg,
  calculateWastewaterTreatmentSplit,
  evaluateTenPercentDiscrepancy,
  parseBinOrTankQr,
  type WasteDestination,
} from '@/lib/domain/sustainability';
import { emitNotificationEvent } from '@/lib/firebase/notificationService';
import type {
  DailyEcoSummaryDoc,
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

function round2(n: number): number {
  return Number(Math.max(0, n).toFixed(2));
}

export function mergeDailyEcoSummaryData(
  dateKey: string,
  existing: Partial<DailyEcoSummaryDoc> | undefined,
  deltas: Partial<{
    totalWasteKg: number;
    compostProducedKg: number;
    vermicompostKg: number;
    gardenMulchKg: number;
    wastewaterCollectedLitres: number;
    wastewaterTreatedLitres: number;
    wastewaterReusedLitres: number;
    surplusDonatedKg: number;
    co2SavedKg: number;
    totalOrdersCompleted: number;
    zeroWasteBonusCount: number;
  }>
) {
  return {
    date: dateKey,
    totalWasteKg: round2((existing?.totalWasteKg ?? 0) + (deltas.totalWasteKg ?? 0)),
    compostProducedKg: round2(
      (existing?.compostProducedKg ?? 0) + (deltas.compostProducedKg ?? 0)
    ),
    vermicompostKg: round2(
      (existing?.vermicompostKg ?? 0) + (deltas.vermicompostKg ?? 0)
    ),
    gardenMulchKg: round2(
      (existing?.gardenMulchKg ?? 0) + (deltas.gardenMulchKg ?? 0)
    ),
    wastewaterCollectedLitres: round2(
      (existing?.wastewaterCollectedLitres ?? 0) +
        (deltas.wastewaterCollectedLitres ?? 0)
    ),
    wastewaterTreatedLitres: round2(
      (existing?.wastewaterTreatedLitres ?? 0) +
        (deltas.wastewaterTreatedLitres ?? 0)
    ),
    wastewaterReusedLitres: round2(
      (existing?.wastewaterReusedLitres ?? 0) +
        (deltas.wastewaterReusedLitres ?? 0)
    ),
    surplusDonatedKg: round2(
      (existing?.surplusDonatedKg ?? 0) + (deltas.surplusDonatedKg ?? 0)
    ),
    co2SavedKg: round2((existing?.co2SavedKg ?? 0) + (deltas.co2SavedKg ?? 0)),
    totalOrdersCompleted: Math.max(
      0,
      Math.round(
        (existing?.totalOrdersCompleted ?? 0) + (deltas.totalOrdersCompleted ?? 0)
      )
    ),
    zeroWasteBonusCount: Math.max(
      0,
      Math.round(
        (existing?.zeroWasteBonusCount ?? 0) + (deltas.zeroWasteBonusCount ?? 0)
      )
    ),
    updatedAt: serverTimestamp(),
  };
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

export function subscribeAllWasteLogs(
  limitCount = 150,
  onData: (logs: WasteLogDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const wasteQuery = query(
    collection(db, 'waste_logs'),
    orderBy('createdAt', 'desc'),
    limit(limitCount)
  );

  return onSnapshot(
    wasteQuery,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as WasteLogDoc));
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

export async function fetchAllWasteLogs(
  limitCount = 150
): Promise<WasteLogDoc[]> {
  const snap = await getDocs(
    query(
      collection(db, 'waste_logs'),
      orderBy('createdAt', 'desc'),
      limit(limitCount)
    )
  );
  return snap.docs.map((d) => d.data() as WasteLogDoc);
}

export function subscribeDailyEcoSummaries(
  daysLimit = 30,
  onData: (summaries: DailyEcoSummaryDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ecoQuery = query(
    collection(db, 'daily_eco_summaries'),
    orderBy('date', 'desc'),
    limit(daysLimit)
  );

  return onSnapshot(
    ecoQuery,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => d.data() as DailyEcoSummaryDoc);
      rows.sort((a, b) => a.date.localeCompare(b.date));
      onData(rows);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'daily_eco_summaries');
      }
    }
  );
}

export async function fetchDailyEcoSummaries(
  daysLimit = 30
): Promise<DailyEcoSummaryDoc[]> {
  const snap = await getDocs(
    query(
      collection(db, 'daily_eco_summaries'),
      orderBy('date', 'desc'),
      limit(daysLimit)
    )
  );
  const rows = snap.docs.map((d) => d.data() as DailyEcoSummaryDoc);
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return rows;
}

export function subscribeWastePickupRequests(
  onData: (requests: WastePickupRequestDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const reqQuery = query(
    collection(db, 'waste_pickup_requests'),
    orderBy('createdAt', 'desc'),
    limit(60)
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

export async function fetchWastePickupRequests(
  limitCount = 60
): Promise<WastePickupRequestDoc[]> {
  const snap = await getDocs(
    query(
      collection(db, 'waste_pickup_requests'),
      orderBy('createdAt', 'desc'),
      limit(limitCount)
    )
  );
  return snap.docs.map((d) => d.data() as WastePickupRequestDoc);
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

  const summaryRef = doc(db, 'daily_eco_summaries', dateKey);

  try {
    await runTransaction(db, async (tx) => {
      const summarySnap = await tx.get(summaryRef);
      const existingSummary = summarySnap.exists()
        ? (summarySnap.data() as DailyEcoSummaryDoc)
        : undefined;

      tx.set(doc(db, 'waste_logs', id), payload);
      tx.set(
        summaryRef,
        mergeDailyEcoSummaryData(dateKey, existingSummary, {
          totalWasteKg: safeKg,
          wastewaterCollectedLitres: safeLitres,
          surplusDonatedKg: category === 'SURPLUS_DONATED' ? safeKg : 0,
          co2SavedKg,
        })
      );
      tx.set(doc(db, 'audit_logs', auditId), {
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
    });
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
  const reqRef = doc(db, 'waste_pickup_requests', requestId);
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

function sanitizePhotoDataUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return undefined;
  if (cleaned.length > 90000) {
    throw new Error('Attached photo exceeds the 90 KB limit after compression.');
  }
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(cleaned)) {
    throw new Error('Photo proof must be a valid JPEG, PNG, or WebP image.');
  }
  return cleaned;
}

export async function collectorMarkWasteReceived(params: {
  requestId: string;
  actor: WasteActor;
  binTankCode: string;
  destination: WasteDestination;
  collectedFoodWasteKg: number;
  collectedWastewaterLitres: number;
  wastewaterTreatedLitres?: number;
  wastewaterReusedLitres?: number;
  photoDataUrl?: string;
  notes?: string;
}): Promise<{
  weightMismatch: boolean;
  varianceKg: number;
  variancePercent: number;
  waterVariancePercent: number;
  compostProducedKg: number;
  wastewaterTreatedLitres: number;
  wastewaterReusedLitres: number;
}> {
  const {
    requestId,
    actor,
    binTankCode,
    destination,
    collectedFoodWasteKg,
    collectedWastewaterLitres,
    wastewaterTreatedLitres,
    wastewaterReusedLitres,
    photoDataUrl,
    notes,
  } = params;

  const parsedQr = parseBinOrTankQr(binTankCode);
  const resolvedBinTankCode = parsedQr.valid ? parsedQr.code : binTankCode.trim().toUpperCase().slice(0, 64);
  if (resolvedBinTankCode.length < 2) {
    throw new Error('Scan or select a Bin/Tank QR code before marking RECEIVED.');
  }

  const cleanPhoto = sanitizePhotoDataUrl(photoDataUrl);
  const safeCollectedKg = Math.max(
    0,
    Math.min(10000, Number(collectedFoodWasteKg) || 0)
  );
  const safeCollectedLitres = Math.max(
    0,
    Math.min(50000, Number(collectedWastewaterLitres) || 0)
  );
  if (safeCollectedKg === 0 && safeCollectedLitres === 0) {
    throw new Error('Enter actual collected kg or wastewater litres greater than 0.');
  }

  const compostProducedKg = calculateCompostYieldKg(safeCollectedKg, destination);
  const waterSplit = calculateWastewaterTreatmentSplit({
    collectedLitres: safeCollectedLitres,
    destination,
    treatedOverride: wastewaterTreatedLitres,
    reusedOverride: wastewaterReusedLitres,
  });

  const reqRef = doc(db, 'waste_pickup_requests', requestId);
  const logId = createId('wst');
  const logRef = doc(db, 'waste_logs', logId);
  const receivedAuditId = createId('aud');
  const mismatchAuditId = createId('aud');

  try {
    let mismatchResult = evaluateTenPercentDiscrepancy({
      estimatedKg: 0,
      collectedKg: safeCollectedKg,
      estimatedLitres: 0,
      collectedLitres: safeCollectedLitres,
    });
    let liveDate = getLocalDateKey();

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(reqRef);
      if (!snap.exists()) {
        throw new Error('Pickup request not found.');
      }
      const live = snap.data() as WastePickupRequestDoc;
      if (live.status === 'RECEIVED' || live.status === 'COLLECTED') {
        throw new Error(`Pickup request was already marked ${live.status}.`);
      }

      liveDate = live.date || getLocalDateKey();
      const summaryRef = doc(db, 'daily_eco_summaries', liveDate);
      const summarySnap = await tx.get(summaryRef);
      const existingSummary = summarySnap.exists()
        ? (summarySnap.data() as DailyEcoSummaryDoc)
        : undefined;

      mismatchResult = evaluateTenPercentDiscrepancy({
        estimatedKg: live.estimatedFoodWasteKg,
        collectedKg: safeCollectedKg,
        estimatedLitres: live.estimatedWastewaterLitres,
        collectedLitres: safeCollectedLitres,
      });

      const maxPct = Math.max(
        mismatchResult.variancePercent,
        mismatchResult.waterVariancePercent
      );
      const co2SavedKg = Number(
        (compostProducedKg * 1.4 + waterSplit.reusedLitres * 0.002).toFixed(2)
      );

      const patch: Record<string, unknown> = {
        status: 'RECEIVED',
        assignedCollectorId: actor.uid,
        assignedCollectorName: actor.name.slice(0, 80),
        binTankCode: resolvedBinTankCode,
        destination,
        collectedFoodWasteKg: safeCollectedKg,
        collectedWastewaterLitres: safeCollectedLitres,
        compostProducedKg,
        wastewaterTreatedLitres: waterSplit.treatedLitres,
        wastewaterReusedLitres: waterSplit.reusedLitres,
        weightVarianceKg: mismatchResult.varianceKg,
        weightVariancePercent: maxPct,
        weightMismatchFlag: mismatchResult.isMismatch,
        receivedAt: serverTimestamp(),
        collectedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanPhoto) {
        patch.photoDataUrl = cleanPhoto;
      }
      if (notes?.trim()) {
        patch.notes = notes.trim().slice(0, 400);
      }

      tx.update(reqRef, patch);

      tx.set(logRef, {
        id: logId,
        date: liveDate,
        mealPeriod: live.shift === 2 ? 'DINNER' : 'LUNCH',
        category: safeCollectedKg > 0 ? 'PREP_WASTE' : 'OTHER',
        weightKg: safeCollectedKg,
        wastewaterLitres: safeCollectedLitres,
        wastewaterTreatedLitres: waterSplit.treatedLitres,
        wastewaterReusedLitres: waterSplit.reusedLitres,
        compostProducedKg,
        destination,
        binTankCode: resolvedBinTankCode,
        co2SavedKg,
        reason: `Collector RECEIVED (${resolvedBinTankCode} -> ${destination})`,
        ...(notes?.trim() ? { notes: notes.trim().slice(0, 400) } : {}),
        loggedBy: actor.uid,
        loggedByName: actor.name.slice(0, 80),
        loggedByRole: 'collector',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(
        summaryRef,
        mergeDailyEcoSummaryData(liveDate, existingSummary, {
          totalWasteKg: safeCollectedKg,
          compostProducedKg,
          vermicompostKg: destination === 'VERMICOMPOST' ? compostProducedKg : 0,
          gardenMulchKg: destination === 'GARDEN' ? compostProducedKg : 0,
          wastewaterCollectedLitres: safeCollectedLitres,
          wastewaterTreatedLitres: waterSplit.treatedLitres,
          wastewaterReusedLitres: waterSplit.reusedLitres,
          co2SavedKg,
        })
      );

      tx.set(doc(db, 'audit_logs', receivedAuditId), {
        id: receivedAuditId,
        actorId: actor.uid,
        actorName: actor.name.slice(0, 80),
        actorRole: actor.role,
        action: 'WASTE_PICKUP_COLLECTED',
        targetCollection: 'waste_pickup_requests',
        targetId: live.id,
        summary: `RECEIVED ${resolvedBinTankCode}: ${safeCollectedKg} kg -> ${compostProducedKg} kg ${destination} & ${safeCollectedLitres} L wastewater (${waterSplit.reusedLitres} L reused)`,
        beforeStatus: live.status,
        afterStatus: 'RECEIVED',
        createdAt: serverTimestamp(),
      });

      if (mismatchResult.isMismatch) {
        tx.set(doc(db, 'audit_logs', mismatchAuditId), {
          id: mismatchAuditId,
          actorId: actor.uid,
          actorName: actor.name.slice(0, 80),
          actorRole: actor.role,
          action: 'WEIGHT_MISMATCH_FLAGGED',
          targetCollection: 'waste_pickup_requests',
          targetId: live.id,
          summary: `>10% variance flagged on ${resolvedBinTankCode}: Food est ${mismatchResult.estimatedKg} vs ${mismatchResult.collectedKg} kg (${mismatchResult.variancePercent}%), Water est ${mismatchResult.estimatedLitres} vs ${mismatchResult.collectedLitres} L (${mismatchResult.waterVariancePercent}%)`,
          oldValue: `${mismatchResult.estimatedKg} kg / ${mismatchResult.estimatedLitres} L`,
          newValue: `${mismatchResult.collectedKg} kg / ${mismatchResult.collectedLitres} L`,
          createdAt: serverTimestamp(),
        });
      }
    });

    // Confirmation sent to Kitchen Staff
    void emitNotificationEvent({
      eventType: 'WASTE_RECEIVED',
      actorUid: actor.uid,
      recipientUid: 'ROLE_STAFF',
      targetRole: 'staff',
      linkPath: '/staff',
      deterministicEventId: `evt-wrc-${requestId}`,
      variables: {
        collectedWeightKg: safeCollectedKg,
        collectedLitres: safeCollectedLitres,
        collectorName: `${actor.name} (${destination} · ${resolvedBinTankCode})`,
      },
    });

    // >10% Discrepancy Alert sent to BOTH Admin and Kitchen Staff
    if (mismatchResult.isMismatch) {
      const maxVariancePct = Math.max(
        mismatchResult.variancePercent,
        mismatchResult.waterVariancePercent
      );
      const sharedVars = {
        estimatedWeightKg: mismatchResult.estimatedKg,
        collectedWeightKg: mismatchResult.collectedKg,
        varianceKg: mismatchResult.varianceKg,
        variancePercent: maxVariancePct,
      };

      void Promise.all([
        emitNotificationEvent({
          eventType: 'WEIGHT_MISMATCH',
          actorUid: actor.uid,
          recipientUid: 'ROLE_ADMIN',
          targetRole: 'admin',
          linkPath: '/admin',
          deterministicEventId: `evt-wm-adm-${requestId}`,
          variables: sharedVars,
        }),
        emitNotificationEvent({
          eventType: 'WEIGHT_MISMATCH',
          actorUid: actor.uid,
          recipientUid: 'ROLE_STAFF',
          targetRole: 'staff',
          linkPath: '/staff',
          deterministicEventId: `evt-wm-stf-${requestId}`,
          variables: sharedVars,
        }),
      ]);
    }

    return {
      weightMismatch: mismatchResult.isMismatch,
      varianceKg: mismatchResult.varianceKg,
      variancePercent: mismatchResult.variancePercent,
      waterVariancePercent: mismatchResult.waterVariancePercent,
      compostProducedKg,
      wastewaterTreatedLitres: waterSplit.treatedLitres,
      wastewaterReusedLitres: waterSplit.reusedLitres,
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

export async function collectorCompleteWastePickup(params: {
  requestId: string;
  actor: WasteActor;
  collectedFoodWasteKg: number;
  collectedWastewaterLitres: number;
  notes?: string;
}): Promise<{ weightMismatch: boolean; varianceKg: number; variancePercent: number }> {
  const res = await collectorMarkWasteReceived({
    requestId: params.requestId,
    actor: params.actor,
    binTankCode: 'BIN-PREP-01',
    destination: 'COMPOST',
    collectedFoodWasteKg: params.collectedFoodWasteKg,
    collectedWastewaterLitres: params.collectedWastewaterLitres,
    notes: params.notes,
  });
  return {
    weightMismatch: res.weightMismatch,
    varianceKg: res.varianceKg,
    variancePercent: res.variancePercent,
  };
}
