'use client';

import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import {
  DEFAULT_MANUAL_ACTIVE_LIMIT,
  resolveEffectiveQueueState,
} from '@/lib/firebase/queueHelpers';
import type {
  CanteenSettingsDoc,
  UserRole,
} from '@/types/firestore';

export interface SlotActor {
  uid: string;
  name: string;
  role: UserRole;
}

function createAuditId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `aud-${hex}`;
}

export function subscribeCanteenSettings(
  onData: (settings: CanteenSettingsDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ref = doc(db, 'canteen_settings', 'default');
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as CanteenSettingsDoc) : null);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.GET, 'canteen_settings/default');
      }
    }
  );
}

export async function fetchCanteenSettings(): Promise<CanteenSettingsDoc | null> {
  const snap = await getDoc(doc(db, 'canteen_settings', 'default'));
  return snap.exists() ? (snap.data() as CanteenSettingsDoc) : null;
}

export interface RulesSettingsInput {
  manualActiveLimit: number;
  readyExpiryMinutes: number;
  staffUndoSeconds: number;
  defaultBatchTimeMinutes: number;
  defaultCancelCutoffMinutes: number;
  refundPercent: number;
  shift1Start: string;
  shift1End: string;
  shift2Start: string;
  shift2End: string;
  emergencyOrdersPaused: boolean;
}

export async function adminSaveRulesSettings(params: {
  actor: SlotActor;
  rules: RulesSettingsInput;
}): Promise<{ manualActiveLimit: number }> {
  const { actor, rules } = params;
  const settingsRef = doc(db, 'canteen_settings', 'default');
  const queueRef = doc(db, 'queue_state', 'live');
  const auditId = createAuditId();
  const auditRef = doc(db, 'audit_logs', auditId);

  const safeManualLimit = Math.max(
    1,
    Math.min(
      5000,
      Math.round(rules.manualActiveLimit || DEFAULT_MANUAL_ACTIVE_LIMIT)
    )
  );
  const safeExpiry = Math.max(
    5,
    Math.min(120, Math.round(rules.readyExpiryMinutes))
  );
  const safeUndo = Math.max(
    10,
    Math.min(120, Math.round(rules.staffUndoSeconds))
  );
  const safeBatchTime = Math.max(
    0,
    Math.min(120, Math.round(rules.defaultBatchTimeMinutes))
  );
  const safeCutoff = Math.max(
    0,
    Math.min(1440, Math.round(rules.defaultCancelCutoffMinutes))
  );
  const safeRefundPct = Math.max(
    0,
    Math.min(100, Math.round(rules.refundPercent))
  );

  try {
    await runTransaction(db, async (tx) => {
      const queueSnap = await tx.get(queueRef);

      tx.set(settingsRef, {
        id: 'default',
        // Legacy rule-required schema fields retained at fixed defaults (slots disabled)
        slotIntervalMinutes: 10,
        walkInReservePercent: 0,
        readyExpiryMinutes: safeExpiry,
        staffUndoSeconds: safeUndo,
        alertThreshold80: 0.8,
        alertThreshold100: 1.0,
        manualActiveLimit: safeManualLimit,
        defaultSlotCapacity: safeManualLimit,
        defaultBatchTimeMinutes: safeBatchTime,
        defaultCancelCutoffMinutes: safeCutoff,
        refundPercent: safeRefundPct,
        shift1Start: rules.shift1Start,
        shift1End: rules.shift1End,
        shift2Start: rules.shift2Start,
        shift2End: rules.shift2End,
        emergencyOrdersPaused: Boolean(rules.emergencyOrdersPaused),
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });

      if (queueSnap.exists()) {
        tx.update(queueRef, {
          manualActiveLimit: safeManualLimit,
          statusUpdatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        const initial = resolveEffectiveQueueState(null, safeManualLimit);
        tx.set(queueRef, {
          id: 'live',
          activeOrderCount: initial.activeOrderCount,
          totalPendingPrepMinutes: initial.totalPendingPrepMinutes,
          pendingQtyByItem: initial.pendingQtyByItem,
          queueStatus: 'ACCEPTING',
          manualActiveLimit: safeManualLimit,
          statusUpdatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(auditRef, {
        id: auditId,
        actorId: actor.uid,
        actorName: actor.name.slice(0, 80),
        actorRole: actor.role,
        action: 'SETTINGS_UPDATED',
        targetCollection: 'canteen_settings',
        targetId: 'default',
        summary: `Updated queue rules: manual active limit ${safeManualLimit}, refund ${safeRefundPct}%, batch ${safeBatchTime}m, ready expiry ${safeExpiry}m`,
        newValue: `Shifts ${rules.shift1Start}-${rules.shift1End} / ${rules.shift2Start}-${rules.shift2End}${rules.emergencyOrdersPaused ? ' [PAUSED]' : ''}`,
        createdAt: serverTimestamp(),
      });
    });

    return { manualActiveLimit: safeManualLimit };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'canteen_settings/default');
  }
}

export async function ensureCanteenSettingsInitialized(
  actorUid: string
): Promise<void> {
  const settingsRef = doc(db, 'canteen_settings', 'default');
  const queueRef = doc(db, 'queue_state', 'live');

  try {
    await runTransaction(db, async (tx) => {
      const [settingsSnap, queueSnap] = await Promise.all([
        tx.get(settingsRef),
        tx.get(queueRef),
      ]);

      if (!settingsSnap.exists()) {
        tx.set(settingsRef, {
          id: 'default',
          slotIntervalMinutes: 10,
          walkInReservePercent: 0,
          readyExpiryMinutes: 20,
          staffUndoSeconds: 30,
          alertThreshold80: 0.8,
          alertThreshold100: 1.0,
          manualActiveLimit: DEFAULT_MANUAL_ACTIVE_LIMIT,
          defaultSlotCapacity: DEFAULT_MANUAL_ACTIVE_LIMIT,
          defaultBatchTimeMinutes: 8,
          defaultCancelCutoffMinutes: 2,
          refundPercent: 100,
          shift1Start: '08:00',
          shift1End: '14:00',
          shift2Start: '14:00',
          shift2End: '20:00',
          emergencyOrdersPaused: false,
          updatedBy: actorUid,
          updatedAt: serverTimestamp(),
        });
      }

      if (!queueSnap.exists()) {
        const initial = resolveEffectiveQueueState(
          null,
          DEFAULT_MANUAL_ACTIVE_LIMIT
        );
        tx.set(queueRef, {
          id: 'live',
          activeOrderCount: initial.activeOrderCount,
          totalPendingPrepMinutes: initial.totalPendingPrepMinutes,
          pendingQtyByItem: initial.pendingQtyByItem,
          queueStatus: 'ACCEPTING',
          manualActiveLimit: DEFAULT_MANUAL_ACTIVE_LIMIT,
          statusUpdatedBy: actorUid,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'canteen_settings/default');
  }
}
