'use client';

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import {
  buildMenuAuditSummaryString,
  slugifyMenuItemId,
  sortMenuItems,
  validateMenuItemInput,
  type MenuItemFormInput,
} from '@/lib/domain/menu';
import { MENU_SEED_ITEMS } from '@/lib/domain/menuSeed';
import { emitNotificationEvent } from '@/lib/firebase/notificationService';
import type {
  AuditLogDoc,
  AvailabilityStatus,
  MenuItemDoc,
  SlotItemAvailability,
  UserRole,
} from '@/types/firestore';

export interface MenuActor {
  uid: string;
  name: string;
  role: UserRole;
}

function createAuditId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `aud-${hex}`;
}

export function subscribeMenuItems(
  onData: (items: MenuItemDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const menuQuery = query(
    collection(db, 'menu_items'),
    where('availabilityStatus', 'in', ['AVAILABLE', 'UNAVAILABLE', 'LIMITED']),
    limit(100)
  );

  return onSnapshot(
    menuQuery,
    (snapshot) => {
      const rows = snapshot.docs.map((d) => d.data() as MenuItemDoc);
      onData(sortMenuItems(rows));
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'menu_items');
      }
    }
  );
}

export function subscribeMenuAuditLogs(
  onData: (logs: AuditLogDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const logsQuery = query(
    collection(db, 'audit_logs'),
    orderBy('createdAt', 'desc'),
    limit(60)
  );

  return onSnapshot(
    logsQuery,
    (snapshot) => {
      const rows = snapshot.docs
        .map((d) => d.data() as AuditLogDoc)
        .filter((log) => log.targetCollection === 'menu_items');
      onData(rows);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, 'audit_logs');
      }
    }
  );
}

export async function seedMenuItems(
  actor: MenuActor,
  options?: { overwriteExisting?: boolean }
): Promise<{ seededCount: number; skippedCount: number }> {
  const overwrite = options?.overwriteExisting ?? false;
  let existingIds = new Set<string>();

  try {
    const existingSnap = await getDocs(
      query(
        collection(db, 'menu_items'),
        where('availabilityStatus', 'in', ['AVAILABLE', 'UNAVAILABLE', 'LIMITED']),
        limit(100)
      )
    );
    existingIds = new Set(existingSnap.docs.map((d) => d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'menu_items');
  }

  const batch = writeBatch(db);
  let seededCount = 0;
  let skippedCount = 0;

  for (const item of MENU_SEED_ITEMS) {
    if (!overwrite && existingIds.has(item.id)) {
      skippedCount += 1;
      continue;
    }

    const ref = doc(db, 'menu_items', item.id);
    const payload = {
      ...item,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(ref, payload);

    const logId = createAuditId();
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'ITEM_CREATED',
      targetCollection: 'menu_items',
      targetId: item.id,
      summary: `Seeded menu item ${item.name} (₹${item.price}, Type ${item.prepType})`,
      oldValue: overwrite && existingIds.has(item.id) ? 'overwritten-seed' : 'none',
      newValue: buildMenuAuditSummaryString({
        name: item.name,
        price: item.price,
        prepType: item.prepType,
        availabilityStatus: item.availabilityStatus,
      }),
      createdAt: serverTimestamp(),
    });
    seededCount += 1;
  }

  if (seededCount === 0) {
    return { seededCount: 0, skippedCount };
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'menu_items');
  }

  return { seededCount, skippedCount };
}

export async function staffUpdateItemAvailability(params: {
  item: MenuItemDoc;
  actor: MenuActor;
  status: AvailabilityStatus | 'RESET_SLOT';
  limitedQtyRemaining?: number;
  slotKey?: string | null;
}): Promise<void> {
  const { item, actor, status, limitedQtyRemaining, slotKey } = params;
  const batch = writeBatch(db);
  const itemRef = doc(db, 'menu_items', item.id);
  const logId = createAuditId();

  if (slotKey) {
    const prevSlot: SlotItemAvailability | undefined =
      item.slotAvailability?.[slotKey];
    const nextMap: Record<string, SlotItemAvailability> = {
      ...(item.slotAvailability ?? {}),
    };

    if (status === 'RESET_SLOT') {
      delete nextMap[slotKey];
    } else if (status === 'LIMITED') {
      const safeQty = Math.max(0, Math.min(2000, Math.floor(limitedQtyRemaining ?? 0)));
      nextMap[slotKey] = {
        status: 'LIMITED',
        limitedQtyRemaining: safeQty,
      };
    } else {
      nextMap[slotKey] = { status };
    }

    batch.update(itemRef, {
      slotAvailability: nextMap,
      updatedAt: serverTimestamp(),
      updatedBy: actor.uid,
    });

    const oldValStr = prevSlot
      ? `${slotKey}: ${prevSlot.status}${prevSlot.limitedQtyRemaining !== undefined ? ` (${prevSlot.limitedQtyRemaining})` : ''}`
      : `${slotKey}: Default (${item.availabilityStatus})`;
    const newValStr =
      status === 'RESET_SLOT'
        ? `${slotKey}: Default (${item.availabilityStatus})`
        : `${slotKey}: ${status}${status === 'LIMITED' ? ` (${limitedQtyRemaining ?? 0})` : ''}`;

    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'ITEM_AVAILABILITY_CHANGED',
      targetCollection: 'menu_items',
      targetId: item.id,
      summary: `Updated ${item.name} slot ${slotKey} availability`,
      beforeStatus: prevSlot?.status ?? item.availabilityStatus,
      afterStatus: status === 'RESET_SLOT' ? item.availabilityStatus : status,
      oldValue: oldValStr,
      newValue: newValStr,
      createdAt: serverTimestamp(),
    });
  } else {
    if (status === 'RESET_SLOT') return;
    const prevStatus = item.availabilityStatus;
    const prevQty = item.limitedQtyRemaining;

    if (status === 'LIMITED') {
      const safeQty = Math.max(0, Math.min(2000, Math.floor(limitedQtyRemaining ?? 0)));
      batch.update(itemRef, {
        availabilityStatus: 'LIMITED',
        limitedQtyRemaining: safeQty,
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    } else {
      batch.update(itemRef, {
        availabilityStatus: status,
        limitedQtyRemaining: deleteField(),
        updatedAt: serverTimestamp(),
        updatedBy: actor.uid,
      });
    }

    const oldValStr = `${prevStatus}${prevQty !== undefined ? ` (${prevQty})` : ''}`;
    const newValStr = `${status}${status === 'LIMITED' ? ` (${limitedQtyRemaining ?? 0})` : ''}`;

    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'ITEM_AVAILABILITY_CHANGED',
      targetCollection: 'menu_items',
      targetId: item.id,
      summary: `Marked ${item.name} as ${newValStr} (new orders only)`,
      beforeStatus: prevStatus,
      afterStatus: status,
      oldValue: oldValStr,
      newValue: newValStr,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    if (status === 'UNAVAILABLE') {
      void emitNotificationEvent({
        eventType: 'ITEM_UNAVAILABLE',
        actorUid: actor.uid,
        recipientUid: 'ROLE_STUDENT_BROADCAST',
        targetRole: 'student_broadcast',
        linkPath: '/student/menu',
        variables: {
          itemName: item.name,
          slotTime: slotKey ?? 'All upcoming orders',
        },
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `menu_items/${item.id}`);
  }
}

export async function adminSaveMenuItem(params: {
  input: MenuItemFormInput;
  existingItem?: MenuItemDoc | null;
  actor: MenuActor;
}): Promise<string> {
  const { input, existingItem, actor } = params;
  const check = validateMenuItemInput(input);
  if (!check.valid) {
    throw new Error(Object.values(check.errors)[0] || 'Invalid menu item fields.');
  }

  const isUpdate = Boolean(existingItem);
  const itemId = existingItem?.id ?? input.id ?? slugifyMenuItemId(input.name);
  const itemRef = doc(db, 'menu_items', itemId);
  const batch = writeBatch(db);
  const logId = createAuditId();

  const normalizedDailyLimit =
    input.capacityMode === 'dailyLimit' ? input.dailyLimit ?? input.slotCapacity : undefined;
  const normalizedSlotCap =
    input.capacityMode === 'dailyLimit'
      ? normalizedDailyLimit ?? input.slotCapacity
      : input.slotCapacity;

  const basePayload: Record<string, unknown> = {
    id: itemId,
    name: input.name.trim(),
    nameHi: input.nameHi.trim(),
    category: input.category,
    price: Number(input.price),
    prepType: input.prepType,
    preBookingType: input.preBookingType,
    preBookingRequired: input.preBookingType === 'required',
    batchSize: input.batchSize,
    batchTimeMinutes: input.batchTimeMinutes,
    bufferMinutes: input.bufferMinutes,
    slotCapacity: normalizedSlotCap,
    capacityMode: input.capacityMode,
    cancelCutoffMinutes: input.cancelCutoffMinutes,
    cancelCutoffMode: input.cancelCutoffMode,
    availabilityStatus: input.availabilityStatus,
    isVeg: input.isVeg,
    imageKeyword: input.imageKeyword.trim(),
    imageUrl: input.imageUrl.trim(),
    updatedBy: actor.uid,
    updatedAt: serverTimestamp(),
  };

  if (input.description?.trim()) {
    basePayload.description = input.description.trim();
  } else if (isUpdate) {
    basePayload.description = deleteField();
  }

  if (input.descriptionHi?.trim()) {
    basePayload.descriptionHi = input.descriptionHi.trim();
  } else if (isUpdate) {
    basePayload.descriptionHi = deleteField();
  }

  if (normalizedDailyLimit !== undefined) {
    basePayload.dailyLimit = normalizedDailyLimit;
  } else if (isUpdate) {
    basePayload.dailyLimit = deleteField();
  }

  if (input.availabilityStatus === 'LIMITED') {
    basePayload.limitedQtyRemaining = input.limitedQtyRemaining ?? 0;
  } else if (isUpdate) {
    basePayload.limitedQtyRemaining = deleteField();
  }

  if (input.calories !== undefined && Number.isFinite(input.calories)) {
    basePayload.calories = Math.floor(input.calories);
  } else if (isUpdate) {
    basePayload.calories = deleteField();
  }

  if (isUpdate && existingItem) {
    batch.update(itemRef, basePayload);
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'ITEM_UPDATED',
      targetCollection: 'menu_items',
      targetId: itemId,
      summary: `Updated menu item ${input.name.trim()}`,
      beforeStatus: existingItem.availabilityStatus,
      afterStatus: input.availabilityStatus,
      oldValue: buildMenuAuditSummaryString({
        price: existingItem.price,
        prepType: existingItem.prepType,
        preBookingType: existingItem.preBookingType,
        batchSize: existingItem.batchSize,
        batchTime: existingItem.batchTimeMinutes,
        buffer: existingItem.bufferMinutes,
        cap: existingItem.dailyLimit ?? existingItem.slotCapacity,
        cutoff: existingItem.cancelCutoffMinutes,
        status: existingItem.availabilityStatus,
      }),
      newValue: buildMenuAuditSummaryString({
        price: Number(input.price),
        prepType: input.prepType,
        preBookingType: input.preBookingType,
        batchSize: input.batchSize,
        batchTime: input.batchTimeMinutes,
        buffer: input.bufferMinutes,
        cap: normalizedDailyLimit ?? normalizedSlotCap,
        cutoff: input.cancelCutoffMinutes,
        status: input.availabilityStatus,
      }),
      createdAt: serverTimestamp(),
    });
  } else {
    batch.set(itemRef, {
      ...basePayload,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'audit_logs', logId), {
      id: logId,
      actorId: actor.uid,
      actorName: actor.name,
      actorRole: actor.role,
      action: 'ITEM_CREATED',
      targetCollection: 'menu_items',
      targetId: itemId,
      summary: `Created menu item ${input.name.trim()} (₹${input.price})`,
      afterStatus: input.availabilityStatus,
      oldValue: 'none',
      newValue: buildMenuAuditSummaryString({
        name: input.name.trim(),
        price: Number(input.price),
        category: input.category,
        prepType: input.prepType,
        preBookingType: input.preBookingType,
      }),
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      isUpdate ? OperationType.UPDATE : OperationType.CREATE,
      `menu_items/${itemId}`
    );
  }

  return itemId;
}

export async function adminDeleteMenuItem(params: {
  item: MenuItemDoc;
  actor: MenuActor;
}): Promise<void> {
  const { item, actor } = params;
  const itemRef = doc(db, 'menu_items', item.id);
  const logId = createAuditId();
  const batch = writeBatch(db);

  batch.delete(itemRef);
  batch.set(doc(db, 'audit_logs', logId), {
    id: logId,
    actorId: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'ITEM_DELETED',
    targetCollection: 'menu_items',
    targetId: item.id,
    summary: `Deleted menu item ${item.name} (existing orders untouched)`,
    beforeStatus: item.availabilityStatus,
    oldValue: buildMenuAuditSummaryString({
      name: item.name,
      price: item.price,
      category: item.category,
    }),
    newValue: 'deleted',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `menu_items/${item.id}`);
  }
}
