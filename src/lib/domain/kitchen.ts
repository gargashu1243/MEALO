import { calculateKitchenStartTimeMs } from '@/lib/domain/scheduling';
import type { OrderDoc } from '@/types/firestore';

export interface BatchLinkedOrderRef {
  orderId: string;
  tokenNumber: string;
  status: OrderDoc['status'];
  qty: number;
}

export interface CombinedBatchTask {
  key: string;
  itemId: string;
  itemName: string;
  totalQty: number;
  bucketLabel: string;
  mode: OrderDoc['mode'];
  slotId?: string;
  targetStartMs: number;
  readyByMs: number;
  linkedOrders: BatchLinkedOrderRef[];
  placedOrderIds: string[];
  acceptedOrderIds: string[];
}

export function getOrderReadyByMs(order: OrderDoc): number {
  if (order.readyByTime?.toMillis) {
    return order.readyByTime.toMillis();
  }
  const delayMs = (order.delayMinutes ?? 0) * 60_000;
  if (order.mode === 'PRE_ORDER' && order.slotStartTime?.toMillis) {
    return order.slotStartTime.toMillis() + delayMs;
  }
  const createdMs = order.createdAt?.toMillis ? order.createdAt.toMillis() : 0;
  const maxEta = order.etaMaxMinutes ?? 10;
  return createdMs + maxEta * 60_000;
}

export function getOrderKitchenStartMs(order: OrderDoc): number {
  if (order.kitchenStartTime?.toMillis) {
    return order.kitchenStartTime.toMillis() + (order.delayMinutes ?? 0) * 60_000;
  }
  return getOrderReadyByMs(order);
}

export function sortOrdersEarliestFirst(orders: OrderDoc[]): OrderDoc[] {
  return [...orders].sort((a, b) => {
    const diff = getOrderReadyByMs(a) - getOrderReadyByMs(b);
    if (diff !== 0) return diff;
    const aCreated = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
    const bCreated = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
    return aCreated - bCreated;
  });
}

export function formatClockShort(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Aggregates items across PLACED and ACCEPTED orders into combined kitchen
 * batch tasks (e.g., "Start 10 Masala Dosa at 12:43") sorted by earliest start.
 */
export function buildCombinedBatchTasks(orders: OrderDoc[]): CombinedBatchTask[] {
  const eligible = orders.filter(
    (o) => o.status === 'PLACED' || o.status === 'ACCEPTED'
  );

  interface Accumulator {
    key: string;
    itemId: string;
    itemName: string;
    mode: OrderDoc['mode'];
    slotId?: string;
    bucketLabel: string;
    readyByMs: number;
    batchSize: number;
    batchTimeMinutes: number;
    bufferMinutes: number;
    totalQty: number;
    linkedMap: Map<string, BatchLinkedOrderRef>;
  }

  const groups = new Map<string, Accumulator>();

  for (const order of eligible) {
    const readyByMs = getOrderReadyByMs(order);
    const bucketKey =
      order.mode === 'PRE_ORDER' && order.slotId
        ? `PRE:${order.slotId}`
        : 'INSTANT:LIVE';
    const bucketLabel =
      order.mode === 'PRE_ORDER' && order.slotStartTime?.toMillis
        ? `Slot ${formatClockShort(order.slotStartTime.toMillis())}`
        : 'Instant Queue';

    for (const item of order.items) {
      const key = `${bucketKey}::${item.itemId}`;
      let acc = groups.get(key);
      if (!acc) {
        acc = {
          key,
          itemId: item.itemId,
          itemName: item.name,
          mode: order.mode,
          slotId: order.slotId,
          bucketLabel,
          readyByMs,
          batchSize: Math.max(1, item.batchSize || 1),
          batchTimeMinutes: Math.max(0, item.batchTimeMinutes || 5),
          bufferMinutes: Math.max(0, item.bufferMinutes || 2),
          totalQty: 0,
          linkedMap: new Map(),
        };
        groups.set(key, acc);
      }

      if (readyByMs < acc.readyByMs) {
        acc.readyByMs = readyByMs;
      }
      acc.totalQty += item.qty;

      const existingRef = acc.linkedMap.get(order.id);
      if (existingRef) {
        existingRef.qty += item.qty;
      } else {
        acc.linkedMap.set(order.id, {
          orderId: order.id,
          tokenNumber: order.tokenNumber,
          status: order.status,
          qty: item.qty,
        });
      }
    }
  }

  const tasks: CombinedBatchTask[] = [];
  for (const acc of groups.values()) {
    const linkedOrders = Array.from(acc.linkedMap.values());
    const targetStartMs =
      acc.mode === 'PRE_ORDER'
        ? calculateKitchenStartTimeMs({
            slotStartMs: acc.readyByMs,
            qty: acc.totalQty,
            batchSize: acc.batchSize,
            batchTimeMinutes: acc.batchTimeMinutes,
            bufferMinutes: acc.bufferMinutes,
          })
        : acc.readyByMs -
          (Math.ceil(acc.totalQty / acc.batchSize) * acc.batchTimeMinutes +
            acc.bufferMinutes) *
            60_000;

    tasks.push({
      key: acc.key,
      itemId: acc.itemId,
      itemName: acc.itemName,
      totalQty: acc.totalQty,
      bucketLabel: acc.bucketLabel,
      mode: acc.mode,
      slotId: acc.slotId,
      targetStartMs,
      readyByMs: acc.readyByMs,
      linkedOrders,
      placedOrderIds: linkedOrders
        .filter((l) => l.status === 'PLACED')
        .map((l) => l.orderId),
      acceptedOrderIds: linkedOrders
        .filter((l) => l.status === 'ACCEPTED')
        .map((l) => l.orderId),
    });
  }

  return tasks.sort((a, b) => {
    if (b.linkedOrders.length !== a.linkedOrders.length && (a.linkedOrders.length > 1 || b.linkedOrders.length > 1)) {
      // Earliest ready/start always wins, tie-break by larger batch size
      const timeDiff = a.targetStartMs - b.targetStartMs;
      if (Math.abs(timeDiff) > 60_000) return timeDiff;
      return b.totalQty - a.totalQty;
    }
    return a.targetStartMs - b.targetStartMs;
  });
}
