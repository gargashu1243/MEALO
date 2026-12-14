import { serverTimestamp, Timestamp } from 'firebase/firestore';
import { calculateItemOwnPrepMinutes } from '@/lib/domain/scheduling';
import type {
  OrderDoc,
  OrderItemSnapshot,
  QueueStateDoc,
  QueueStatus,
} from '@/types/firestore';

export const DEFAULT_MANUAL_ACTIVE_LIMIT = 30;

export interface ResolvedQueueState {
  activeOrderCount: number;
  totalPendingPrepMinutes: number;
  pendingQtyByItem: Record<string, number>;
  queueStatus: QueueStatus;
  busyReason?: string;
  manualActiveLimit: number;
  kitchenDelayMinutes: number;
  delayNote?: string;
  statusUpdatedBy?: string;
}

export function resolveEffectiveQueueState(
  raw: Partial<QueueStateDoc> | null | undefined,
  fallbackManualLimit: number = DEFAULT_MANUAL_ACTIVE_LIMIT
): ResolvedQueueState {
  const safeMap: Record<string, number> = {};
  if (raw?.pendingQtyByItem && typeof raw.pendingQtyByItem === 'object') {
    for (const [k, v] of Object.entries(raw.pendingQtyByItem)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        safeMap[k] = Math.min(5000, Math.floor(v));
      }
    }
  }

  const resolvedLimit =
    typeof raw?.manualActiveLimit === 'number' &&
    Number.isFinite(raw.manualActiveLimit) &&
    raw.manualActiveLimit >= 1
      ? Math.min(5000, Math.floor(raw.manualActiveLimit))
      : Math.max(1, Math.min(5000, Math.floor(fallbackManualLimit || DEFAULT_MANUAL_ACTIVE_LIMIT)));

  const resolvedDelay =
    typeof raw?.kitchenDelayMinutes === 'number' &&
    Number.isFinite(raw.kitchenDelayMinutes) &&
    raw.kitchenDelayMinutes > 0
      ? Math.min(180, Math.round(raw.kitchenDelayMinutes))
      : 0;

  return {
    activeOrderCount: Math.max(
      0,
      Math.min(5000, Math.floor(raw?.activeOrderCount ?? 0))
    ),
    totalPendingPrepMinutes: Math.max(
      0,
      Math.min(20000, Math.floor(raw?.totalPendingPrepMinutes ?? 0))
    ),
    pendingQtyByItem: safeMap,
    queueStatus: raw?.queueStatus === 'BUSY' ? 'BUSY' : 'ACCEPTING',
    busyReason: raw?.busyReason,
    manualActiveLimit: resolvedLimit,
    kitchenDelayMinutes: resolvedDelay,
    delayNote: raw?.delayNote,
    statusUpdatedBy: raw?.statusUpdatedBy,
  };
}

export function normalizeQueueStateDoc(
  raw: Partial<QueueStateDoc> | null | undefined
): QueueStateDoc {
  const resolved = resolveEffectiveQueueState(raw);
  return {
    id: 'live',
    activeOrderCount: resolved.activeOrderCount,
    totalPendingPrepMinutes: resolved.totalPendingPrepMinutes,
    pendingQtyByItem: resolved.pendingQtyByItem,
    queueStatus: resolved.queueStatus,
    busyReason: resolved.busyReason,
    manualActiveLimit: raw?.manualActiveLimit,
    kitchenDelayMinutes: resolved.kitchenDelayMinutes,
    delayNote: resolved.delayNote,
    statusUpdatedBy: raw?.statusUpdatedBy,
    updatedAt: raw?.updatedAt ?? Timestamp.now(),
  };
}

export function isOrderCountedInQueue(
  order: Pick<OrderDoc, 'mode' | 'advanceApprovalStatus'>
): boolean {
  if (order.mode === 'INSTANT') return true;
  if (order.mode === 'ADVANCE') {
    return order.advanceApprovalStatus === 'APPROVED';
  }
  return false;
}

export function estimateOrderOwnPrepMinutes(items: OrderItemSnapshot[]): number {
  if (!items || items.length === 0) return 5;
  let maxPrep = 0;
  for (const item of items) {
    const prep = calculateItemOwnPrepMinutes({
      qty: item.qty,
      batchSize: item.batchSize,
      batchTimeMinutes: item.batchTimeMinutes,
      bufferMinutes: item.bufferMinutes,
    });
    if (prep > maxPrep) maxPrep = prep;
  }
  return Math.max(1, Math.round(maxPrep));
}

export function applyPendingItemsDelta(
  currentMap: Record<string, number> | undefined,
  items: OrderItemSnapshot[],
  direction: 1 | -1
): Record<string, number> {
  const next: Record<string, number> = {};
  if (currentMap) {
    for (const [k, v] of Object.entries(currentMap)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        next[k] = Math.floor(v);
      }
    }
  }

  for (const item of items) {
    const qty = Math.max(1, Math.floor(item.qty || 1));
    const currentVal = next[item.itemId] ?? 0;
    const updated = currentVal + direction * qty;
    if (updated > 0) {
      next[item.itemId] = Math.min(5000, updated);
    } else {
      delete next[item.itemId];
    }
  }

  // Respect Firestore rule max 100 keys in pendingQtyByItem
  const entries = Object.entries(next);
  if (entries.length > 100) {
    return Object.fromEntries(entries.slice(0, 100));
  }
  return next;
}

export function buildQueueCounterMutation(params: {
  current: QueueStateDoc | null;
  deltaActiveOrders: number;
  deltaPrepMinutes: number;
  deltaItems?: { items: OrderItemSnapshot[]; direction: 1 | -1 };
}): {
  mode: 'create' | 'update';
  payload: Record<string, unknown>;
} {
  const resolved = resolveEffectiveQueueState(params.current);
  const nextActive = Math.max(
    0,
    Math.min(5000, Math.round(resolved.activeOrderCount + params.deltaActiveOrders))
  );
  const nextPrep = Math.max(
    0,
    Math.min(
      20000,
      Math.round(resolved.totalPendingPrepMinutes + params.deltaPrepMinutes)
    )
  );
  const nextPendingMap = params.deltaItems
    ? applyPendingItemsDelta(
        resolved.pendingQtyByItem,
        params.deltaItems.items,
        params.deltaItems.direction
      )
    : resolved.pendingQtyByItem;

  if (!params.current) {
    return {
      mode: 'create',
      payload: {
        id: 'live',
        activeOrderCount: nextActive,
        totalPendingPrepMinutes: nextPrep,
        pendingQtyByItem: nextPendingMap,
        queueStatus: 'ACCEPTING',
        updatedAt: serverTimestamp(),
      },
    };
  }

  return {
    mode: 'update',
    payload: {
      activeOrderCount: nextActive,
      totalPendingPrepMinutes: nextPrep,
      pendingQtyByItem: nextPendingMap,
      updatedAt: serverTimestamp(),
    },
  };
}
