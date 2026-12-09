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

/**
 * Computes kitchen start time in epoch ms:
 * kitchenStartTime = slotStart - ceil(qty / batchSize) * batchTime - buffer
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
 * Computes instant order ETA range:
 * base = queueWait + ownPrepTime
 */
export function calculateInstantEtaRange(params: InstantEtaParams): EtaRange {
  const safeBatchSize = Math.max(1, Math.floor(params.batchSize));
  const safeQty = Math.max(1, Math.floor(params.qty));
  const ownPrep =
    Math.ceil(safeQty / safeBatchSize) * Math.max(0, params.batchTimeMinutes) +
    Math.max(0, params.bufferMinutes);
  const total = Math.max(2, Math.round(Math.max(0, params.queueWaitMinutes) + ownPrep));
  const minMinutes = Math.max(2, total - 2);
  const maxMinutes = total + 2;
  return { minMinutes, maxMinutes };
}

export interface OrderSchedulingItem {
  qty: number;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
}

/**
 * Computes the earliest kitchenStartTime across all ordered items so the kitchen
 * begins preparing the longest-batch item in time for slotStartMs.
 */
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

/**
 * Computes live Instant ETA range across all items in the cart:
 * ownPrepTime = max(ceil(qty / batchSize) * batchTimeMinutes + bufferMinutes)
 * ETA = now + queueWaitMinutes + ownPrepTime (shown as minMinutes - maxMinutes range).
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
    const safeBatchSize = Math.max(1, Math.floor(item.batchSize));
    const safeQty = Math.max(1, Math.floor(item.qty));
    const prep =
      Math.ceil(safeQty / safeBatchSize) * Math.max(0, item.batchTimeMinutes) +
      Math.max(0, item.bufferMinutes);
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

