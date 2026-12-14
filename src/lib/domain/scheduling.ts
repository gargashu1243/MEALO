import type { AvailabilityStatus, PrepType, QueueStatus } from '@/types/firestore';

export interface KitchenStartParams {
  slotStartMs: number;
  qty: number;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
}

export interface InstantEtaParams {
  queueWaitMinutes: number;
  qty: number;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
}

export interface EtaRange {
  minMinutes: number;
  maxMinutes: number;
}

export interface OrderSchedulingItem {
  itemId?: string;
  name?: string;
  prepType?: PrepType;
  availabilityStatus?: AvailabilityStatus;
  qty: number;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
}

export interface QueueEtaContext {
  kitchenDelayMinutes?: number;
  queueStatus?: QueueStatus;
  busyReason?: string;
  delayNote?: string;
  nowMs?: number;
}

export interface ItemQueueEtaBreakdown {
  itemId: string;
  name: string;
  prepType: PrepType;
  qty: number;
  pendingQty: number;
  pendingBatches: number;
  ownBatches: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
  queueWaitMinutes: number;
  ownPrepMinutes: number;
  delayMinutes: number;
  totalMinutes: number;
}

export type EtaPreviewKind = 'UNAVAILABLE' | 'INSTANT' | 'READY_RANGE';

export interface ItemPreviewEtaResult extends EtaRange {
  kind: EtaPreviewKind;
  itemId: string;
  name: string;
  qty: number;
  pendingQty: number;
  queueWaitMinutes: number;
  ownPrepMinutes: number;
  delayMinutes: number;
  midpointMinutes: number;
  expectedClockMs: number;
  expectedClockText: string;
  rangeText: string;
  isBusy: boolean;
  busyReason?: string;
  delayNote?: string;
}

export interface CartQueueEtaResult extends EtaRange {
  kind: 'INSTANT' | 'READY_RANGE';
  queueWaitMinutes: number;
  ownPrepMinutes: number;
  delayMinutes: number;
  totalMinutes: number;
  midpointMinutes: number;
  expectedClockMs: number;
  expectedClockText: string;
  rangeText: string;
  longestItemName: string;
  isBusy: boolean;
  busyReason?: string;
  delayNote?: string;
  itemBreakdowns: ItemQueueEtaBreakdown[];
}

export function formatExpectedClockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Legacy helper kept read-only for backward compatibility with historical pre-orders.
 */
export function calculateKitchenStartTimeMs(params: KitchenStartParams): number {
  const safeBatchSize = Math.max(1, Math.floor(params.batchSize));
  const safeQty = Math.max(1, Math.floor(params.qty));
  const batches = Math.ceil(safeQty / safeBatchSize);
  const totalMinutesBeforeSlot =
    batches * Math.max(0, params.batchTimeMinutes) + Math.max(0, params.bufferMinutes);
  return params.slotStartMs - totalMinutesBeforeSlot * 60_000;
}

/**
 * Per-item queue wait formula:
 * queue wait = ceil(pendingQtyOfThatItem / batchSize) x batchTime
 */
export function calculateItemQueueWaitMinutes(params: {
  pendingQty: number;
  batchSize: number;
  batchTimeMinutes: number;
}): number {
  const safePending = Math.max(0, Math.floor(params.pendingQty));
  if (safePending === 0) return 0;
  const safeBatchSize = Math.max(1, Math.floor(params.batchSize));
  const pendingBatches = Math.ceil(safePending / safeBatchSize);
  return pendingBatches * Math.max(0, params.batchTimeMinutes);
}

/**
 * Own prep time for ordered quantity of a single item:
 * ceil(qty / batchSize) * batchTime + buffer.
 */
export function calculateItemOwnPrepMinutes(params: {
  qty: number;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
}): number {
  const safeBatchSize = Math.max(1, Math.floor(params.batchSize));
  const safeQty = Math.max(1, Math.floor(params.qty));
  const batches = Math.ceil(safeQty / safeBatchSize);
  return (
    batches * Math.max(0, params.batchTimeMinutes) +
    Math.max(0, params.bufferMinutes)
  );
}

/**
 * Computes instant order ETA range:
 * base = queueWait + ownPrepTime, shown as +/-2 minute range (min >= 2).
 */
export function calculateInstantEtaRange(params: InstantEtaParams): EtaRange {
  const ownPrep = calculateItemOwnPrepMinutes({
    qty: params.qty,
    batchSize: params.batchSize,
    batchTimeMinutes: params.batchTimeMinutes,
    bufferMinutes: params.bufferMinutes,
  });
  const total = Math.max(2, Math.round(Math.max(0, params.queueWaitMinutes) + ownPrep));
  const minMinutes = Math.max(2, total - 2);
  const maxMinutes = total + 2;
  return { minMinutes, maxMinutes };
}

/**
 * Computes pre-booking live ETA preview for a single menu item at qty >= 1.
 * - Unavailable items => kind: 'UNAVAILABLE'
 * - Type A items => kind: 'INSTANT' (still adds kitchen delay minutes & Busy status)
 * - Other prep types => kind: 'READY_RANGE' using queueWait + ownPrep + kitchenDelay
 */
export function calculateItemPreviewEta(
  pendingQtyByItem: Record<string, number> | undefined | null,
  item: {
    itemId: string;
    name?: string;
    prepType?: PrepType;
    availabilityStatus?: AvailabilityStatus;
    qty: number;
    batchSize: number;
    batchTimeMinutes: number;
    bufferMinutes: number;
  },
  context?: QueueEtaContext
): ItemPreviewEtaResult {
  const nowMs = context?.nowMs ?? Date.now();
  const delayMinutes = Math.max(0, Math.min(180, Math.round(context?.kitchenDelayMinutes ?? 0)));
  const isBusy = context?.queueStatus === 'BUSY';
  const safeQty = Math.max(1, Math.floor(item.qty || 1));
  const pendingQty = Math.max(0, Math.floor(pendingQtyByItem?.[item.itemId] ?? 0));

  if (item.availabilityStatus === 'UNAVAILABLE') {
    return {
      kind: 'UNAVAILABLE',
      itemId: item.itemId,
      name: item.name ?? item.itemId,
      qty: safeQty,
      pendingQty,
      queueWaitMinutes: 0,
      ownPrepMinutes: 0,
      delayMinutes,
      minMinutes: 0,
      maxMinutes: 0,
      midpointMinutes: 0,
      expectedClockMs: nowMs,
      expectedClockText: formatExpectedClockTime(nowMs),
      rangeText: 'Not available now',
      isBusy,
      busyReason: context?.busyReason,
      delayNote: context?.delayNote,
    };
  }

  if (item.prepType === 'A') {
    const baseTotal = delayMinutes > 0 ? Math.max(2, delayMinutes) : 2;
    const minMinutes = delayMinutes > 0 ? Math.max(2, baseTotal) : 1;
    const maxMinutes = delayMinutes > 0 ? baseTotal + 2 : 3;
    const midpointMinutes = Math.round((minMinutes + maxMinutes) / 2);
    const expectedClockMs = nowMs + midpointMinutes * 60_000;
    return {
      kind: 'INSTANT',
      itemId: item.itemId,
      name: item.name ?? item.itemId,
      qty: safeQty,
      pendingQty,
      queueWaitMinutes: 0,
      ownPrepMinutes: 1,
      delayMinutes,
      minMinutes,
      maxMinutes,
      midpointMinutes,
      expectedClockMs,
      expectedClockText: formatExpectedClockTime(expectedClockMs),
      rangeText: delayMinutes > 0 ? `Instant (+${delayMinutes}m delay)` : 'Instant',
      isBusy,
      busyReason: context?.busyReason,
      delayNote: context?.delayNote,
    };
  }

  const queueWaitMinutes = calculateItemQueueWaitMinutes({
    pendingQty,
    batchSize: item.batchSize,
    batchTimeMinutes: item.batchTimeMinutes,
  });
  const ownPrepMinutes = calculateItemOwnPrepMinutes({
    qty: safeQty,
    batchSize: item.batchSize,
    batchTimeMinutes: item.batchTimeMinutes,
    bufferMinutes: item.bufferMinutes,
  });
  const total = Math.max(2, Math.round(queueWaitMinutes + ownPrepMinutes + delayMinutes));
  const minMinutes = Math.max(2, total - 2);
  const maxMinutes = total + 2;
  const midpointMinutes = Math.round((minMinutes + maxMinutes) / 2);
  const expectedClockMs = nowMs + midpointMinutes * 60_000;

  return {
    kind: 'READY_RANGE',
    itemId: item.itemId,
    name: item.name ?? item.itemId,
    qty: safeQty,
    pendingQty,
    queueWaitMinutes,
    ownPrepMinutes,
    delayMinutes,
    minMinutes,
    maxMinutes,
    midpointMinutes,
    expectedClockMs,
    expectedClockText: formatExpectedClockTime(expectedClockMs),
    rangeText: `${minMinutes}–${maxMinutes} min`,
    isBusy,
    busyReason: context?.busyReason,
    delayNote: context?.delayNote,
  };
}

/**
 * Calculates live FCFS queue ETA across cart items using per-item pending quantities:
 * For each item: queueWait = ceil(pendingSameItemQty / batchSize) * batchTime,
 * ownPrep = ceil(qty / batchSize) * batchTime + buffer.
 * Longest item (queueWait + ownPrep) + kitchen delay determines cart ETA range.
 */
export function calculateCartQueueEta(
  pendingQtyByItem: Record<string, number> | undefined | null,
  items: OrderSchedulingItem[],
  context?: QueueEtaContext
): CartQueueEtaResult {
  const safeMap = pendingQtyByItem ?? {};
  const delayMinutes = Math.max(0, Math.min(180, Math.round(context?.kitchenDelayMinutes ?? 0)));
  const isBusy = context?.queueStatus === 'BUSY';
  const nowMs = context?.nowMs ?? Date.now();

  if (items.length === 0) {
    const totalMinutes = Math.max(2, 6 + delayMinutes);
    const minMinutes = Math.max(2, totalMinutes - 2);
    const maxMinutes = totalMinutes + 2;
    const midpointMinutes = Math.round((minMinutes + maxMinutes) / 2);
    const expectedClockMs = nowMs + midpointMinutes * 60_000;
    return {
      kind: 'READY_RANGE',
      minMinutes,
      maxMinutes,
      queueWaitMinutes: 0,
      ownPrepMinutes: 6,
      delayMinutes,
      totalMinutes,
      midpointMinutes,
      expectedClockMs,
      expectedClockText: formatExpectedClockTime(expectedClockMs),
      rangeText: `${minMinutes}–${maxMinutes} min`,
      longestItemName: '',
      isBusy,
      busyReason: context?.busyReason,
      delayNote: context?.delayNote,
      itemBreakdowns: [],
    };
  }

  const allInstantOnly = items.every((item) => item.prepType === 'A');

  const itemBreakdowns: ItemQueueEtaBreakdown[] = items.map((item, idx) => {
    const itemId = item.itemId ?? `item-${idx}`;
    const prepType = item.prepType ?? 'B';
    const safeBatchSize = Math.max(1, Math.floor(item.batchSize || 1));
    const safeBatchTime = Math.max(0, item.batchTimeMinutes ?? 0);
    const safeBuffer = Math.max(0, item.bufferMinutes ?? 0);
    const safeQty = Math.max(1, Math.floor(item.qty || 1));
    const pendingQty = Math.max(0, Math.floor(safeMap[itemId] ?? 0));
    const pendingBatches =
      prepType === 'A'
        ? 0
        : pendingQty > 0
          ? Math.ceil(pendingQty / safeBatchSize)
          : 0;
    const ownBatches = prepType === 'A' ? 1 : Math.ceil(safeQty / safeBatchSize);
    const queueWaitMinutes = prepType === 'A' ? 0 : pendingBatches * safeBatchTime;
    const ownPrepMinutes =
      prepType === 'A' ? 1 : ownBatches * safeBatchTime + safeBuffer;
    const totalMinutes = queueWaitMinutes + ownPrepMinutes + delayMinutes;

    return {
      itemId,
      name: item.name ?? itemId,
      prepType,
      qty: safeQty,
      pendingQty,
      pendingBatches,
      ownBatches,
      batchTimeMinutes: safeBatchTime,
      bufferMinutes: safeBuffer,
      queueWaitMinutes,
      ownPrepMinutes,
      delayMinutes,
      totalMinutes,
    };
  });

  let bottleneck = itemBreakdowns[0];
  for (const row of itemBreakdowns) {
    if (row.totalMinutes > bottleneck.totalMinutes) {
      bottleneck = row;
    }
  }

  if (allInstantOnly) {
    const totalMinutes = Math.max(2, 2 + delayMinutes);
    const minMinutes = delayMinutes > 0 ? totalMinutes : 1;
    const maxMinutes = delayMinutes > 0 ? totalMinutes + 2 : 3;
    const midpointMinutes = Math.round((minMinutes + maxMinutes) / 2);
    const expectedClockMs = nowMs + midpointMinutes * 60_000;
    return {
      kind: 'INSTANT',
      minMinutes,
      maxMinutes,
      queueWaitMinutes: 0,
      ownPrepMinutes: 1,
      delayMinutes,
      totalMinutes,
      midpointMinutes,
      expectedClockMs,
      expectedClockText: formatExpectedClockTime(expectedClockMs),
      rangeText: delayMinutes > 0 ? `Instant (+${delayMinutes}m delay)` : 'Instant',
      longestItemName: bottleneck.name,
      isBusy,
      busyReason: context?.busyReason,
      delayNote: context?.delayNote,
      itemBreakdowns,
    };
  }

  const totalMinutes = Math.max(2, Math.round(bottleneck.totalMinutes));
  const minMinutes = Math.max(2, totalMinutes - 2);
  const maxMinutes = totalMinutes + 2;
  const midpointMinutes = Math.round((minMinutes + maxMinutes) / 2);
  const expectedClockMs = nowMs + midpointMinutes * 60_000;

  return {
    kind: 'READY_RANGE',
    minMinutes,
    maxMinutes,
    queueWaitMinutes: bottleneck.queueWaitMinutes,
    ownPrepMinutes: bottleneck.ownPrepMinutes,
    delayMinutes,
    totalMinutes,
    midpointMinutes,
    expectedClockMs,
    expectedClockText: formatExpectedClockTime(expectedClockMs),
    rangeText: `${minMinutes}–${maxMinutes} min`,
    longestItemName: bottleneck.name,
    isBusy,
    busyReason: context?.busyReason,
    delayNote: context?.delayNote,
    itemBreakdowns,
  };
}

/**
 * Legacy aggregate helper preserved for backwards compatibility.
 */
export function calculateCartInstantEta(
  queueWaitMinutes: number,
  items: OrderSchedulingItem[]
): EtaRange & { ownPrepMinutes: number; queueWaitMinutes: number } {
  const safeQueue = Math.max(0, Math.round(queueWaitMinutes));
  if (items.length === 0) {
    return {
      minMinutes: Math.max(2, safeQueue + 3),
      maxMinutes: safeQueue + 7,
      ownPrepMinutes: 5,
      queueWaitMinutes: safeQueue,
    };
  }

  let maxPrep = 0;
  for (const item of items) {
    const prep = calculateItemOwnPrepMinutes({
      qty: item.qty,
      batchSize: item.batchSize,
      batchTimeMinutes: item.batchTimeMinutes,
      bufferMinutes: item.bufferMinutes,
    });
    if (prep > maxPrep) {
      maxPrep = prep;
    }
  }

  const total = Math.max(2, Math.round(safeQueue + maxPrep));
  return {
    minMinutes: Math.max(2, total - 2),
    maxMinutes: total + 2,
    ownPrepMinutes: maxPrep,
    queueWaitMinutes: safeQueue,
  };
}

export function calculateOrderKitchenStartTimeMs(
  slotStartMs: number,
  items: OrderSchedulingItem[]
): number {
  if (items.length === 0) return slotStartMs;
  let earliest = slotStartMs;
  for (const item of items) {
    const startMs = calculateKitchenStartTimeMs({
      slotStartMs,
      qty: item.qty,
      batchSize: item.batchSize,
      batchTimeMinutes: item.batchTimeMinutes,
      bufferMinutes: item.bufferMinutes,
    });
    if (startMs < earliest) {
      earliest = startMs;
    }
  }
  return earliest;
}
