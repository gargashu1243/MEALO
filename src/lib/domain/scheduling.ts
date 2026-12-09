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
