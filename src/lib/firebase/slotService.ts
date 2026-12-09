'use client';

import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import {
  calculateSlotAllocation,
  DEFAULT_SHIFT_1_WINDOWS,
  DEFAULT_SHIFT_2_WINDOWS,
  expandWindowToTenMinSlots,
  getCapacityAlertLevel,
  parseSlotDateTimeMs,
  type CampusShiftNum,
  type MaterializedSlot,
  type ShiftWindowRule,
} from '@/lib/domain/slots';
import type {
  CanteenSettingsDoc,
  TimeSlotDoc,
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

export function subscribeDateSlots(
  dateKey: string,
  onData: (slots: TimeSlotDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const slotsQuery = query(
    collection(db, 'time_slots'),
    where('date', '==', dateKey),
    where('status', 'in', ['OPEN', 'CLOSED']),
    limit(100)
  );

  return onSnapshot(
    slotsQuery,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => d.data() as TimeSlotDoc);
      rows.sort((a, b) => a.startTime.localeCompare(b.startTime));
      onData(rows);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'time_slots');
      }
    }
  );
}

export function getEffectiveShiftWindows(
  settings: CanteenSettingsDoc | null
): { shift1: ShiftWindowRule[]; shift2: ShiftWindowRule[] } {
  const shift1 =
    settings?.shift1Windows && settings.shift1Windows.length > 0
      ? settings.shift1Windows
      : DEFAULT_SHIFT_1_WINDOWS;
  const shift2 =
    settings?.shift2Windows && settings.shift2Windows.length > 0
      ? settings.shift2Windows
      : DEFAULT_SHIFT_2_WINDOWS;
  return { shift1, shift2 };
}

export async function adminSaveSlotConfiguration(params: {
  actor: SlotActor;
  defaultSlotCapacity: number;
  shift1Windows: ShiftWindowRule[];
  shift2Windows: ShiftWindowRule[];
  dateKey: string;
  existingSlots: TimeSlotDoc[];
}): Promise<{ syncedSlotsCount: number }> {
  const {
    actor,
    defaultSlotCapacity,
    shift1Windows,
    shift2Windows,
    dateKey,
    existingSlots,
  } = params;

  const settingsRef = doc(db, 'canteen_settings', 'default');
  const safeDefaultCap = Math.max(5, Math.min(2000, Math.floor(defaultSlotCapacity)));

  const sanitizeWindows = (
    list: ShiftWindowRule[],
    shift: CampusShiftNum
  ): ShiftWindowRule[] =>
    list.slice(0, 12).map((w) => ({
      shift,
      startTime: w.startTime,
      endTime: w.endTime,
      capacity: Math.max(5, Math.min(2000, Math.floor(w.capacity))),
    }));

  const cleanShift1 = sanitizeWindows(shift1Windows, 1);
  const cleanShift2 = sanitizeWindows(shift2Windows, 2);

  try {
    await setDoc(settingsRef, {
      id: 'default',
      slotIntervalMinutes: 10,
      walkInReservePercent: 20,
      readyExpiryMinutes: 20,
      staffUndoSeconds: 30,
      alertThreshold80: 0.8,
      alertThreshold100: 1.0,
      defaultSlotCapacity: safeDefaultCap,
      shift1Windows: cleanShift1,
      shift2Windows: cleanShift2,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'canteen_settings/default');
  }

  const existingById = new Map(existingSlots.map((s) => [s.id, s]));
  const allGenerated: MaterializedSlot[] = [
    ...cleanShift1.flatMap((w) => expandWindowToTenMinSlots(dateKey, w)),
    ...cleanShift2.flatMap((w) => expandWindowToTenMinSlots(dateKey, w)),
  ];

  const batch = writeBatch(db);
  let syncedSlotsCount = 0;

  for (const gen of allGenerated) {
    const existing = existingById.get(gen.id);
    const ref = doc(db, 'time_slots', gen.id);
    const allocation = calculateSlotAllocation(gen.totalCapacity);
    const startTs = Timestamp.fromMillis(
      parseSlotDateTimeMs(gen.date, gen.startTime)
    );
    const endTs = Timestamp.fromMillis(
      parseSlotDateTimeMs(gen.date, gen.endTime)
    );

    if (existing) {
      const alertLevel = getCapacityAlertLevel(
        existing.bookedCount,
        allocation.onlineCapacity
      );
      batch.update(ref, {
        shift: gen.shift,
        totalCapacity: allocation.totalCapacity,
        walkInReserveCount: allocation.walkInReserveCount,
        onlineCapacity: allocation.onlineCapacity,
        alertLevel,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.set(ref, {
        id: gen.id,
        date: gen.date,
        startTime: gen.startTime,
        endTime: gen.endTime,
        startTimestamp: startTs,
        endTimestamp: endTs,
        shift: gen.shift,
        totalCapacity: allocation.totalCapacity,
        walkInReserveCount: allocation.walkInReserveCount,
        onlineCapacity: allocation.onlineCapacity,
        bookedCount: 0,
        walkInCount: 0,
        status: 'OPEN',
        alertLevel: 'NORMAL',
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }
    syncedSlotsCount += 1;
  }

  if (syncedSlotsCount > 0) {
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'time_slots');
    }
  }

  return { syncedSlotsCount };
}

export async function staffToggleSlotStatus(params: {
  slot: MaterializedSlot;
  nextStatus: 'OPEN' | 'CLOSED';
  actor: SlotActor;
}): Promise<void> {
  const { slot, nextStatus, actor } = params;
  const slotRef = doc(db, 'time_slots', slot.id);
  const auditId = createAuditId();

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(slotRef);
      const prevStatus = snap.exists()
        ? (snap.data() as TimeSlotDoc).status
        : slot.status;

      if (snap.exists()) {
        tx.update(slotRef, {
          status: nextStatus,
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
          bookedCount: slot.bookedCount,
          walkInCount: slot.walkInCount,
          status: nextStatus,
          alertLevel: getCapacityAlertLevel(
            slot.bookedCount,
            allocation.onlineCapacity
          ),
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });
      }

      tx.set(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'SLOT_OPENED_CLOSED',
        targetCollection: 'time_slots',
        targetId: slot.id,
        summary: `Manually set slot ${slot.startTime}-${slot.endTime} (${slot.date}) to ${nextStatus}`,
        beforeStatus: prevStatus,
        afterStatus: nextStatus,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `time_slots/${slot.id}`);
  }
}

export async function staffIncrementWalkIn(params: {
  slot: MaterializedSlot;
  actor: SlotActor;
}): Promise<void> {
  const { slot, actor } = params;
  const slotRef = doc(db, 'time_slots', slot.id);
  const auditId = createAuditId();

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(slotRef);
      if (snap.exists()) {
        const current = snap.data() as TimeSlotDoc;
        const nextWalkIn = current.walkInCount + 1;
        tx.update(slotRef, {
          walkInCount: nextWalkIn,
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
          bookedCount: 0,
          walkInCount: 1,
          status: 'OPEN',
          alertLevel: 'NORMAL',
          updatedAt: serverTimestamp(),
          updatedBy: actor.uid,
        });
      }

      tx.set(doc(db, 'audit_logs', auditId), {
        id: auditId,
        actorId: actor.uid,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'WALKIN_RECORDED',
        targetCollection: 'time_slots',
        targetId: slot.id,
        summary: `Recorded walk-in meal in slot ${slot.startTime}-${slot.endTime}`,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `time_slots/${slot.id}`);
  }
}
