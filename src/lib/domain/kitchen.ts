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
  targetStartMs: number;
  readyByMs: number;
  firstOrderAtMs: number;
  linkedOrders: BatchLinkedOrderRef[];
  placedOrderIds: string[];
  acceptedOrderIds: string[];
}

export function getOrderCreatedMs(order: Pick<OrderDoc, 'createdAt'>): number {
  return order.createdAt?.toMillis ? order.createdAt.toMillis() : 0;
}

export function getOrderReadyByMs(order: OrderDoc): number {
  if (order.readyByTime?.toMillis) {
    return order.readyByTime.toMillis();
  }
  const delayMs = (order.delayMinutes ?? 0) * 60_000;
  if (order.mode === 'ADVANCE' && order.neededByTime?.toMillis) {
    return order.neededByTime.toMillis() + delayMs;
  }
  // Backward-compatible fallback for historical orders created prior to slot removal
  if (order.mode === 'PRE_ORDER' && order.slotStartTime?.toMillis) {
    return order.slotStartTime.toMillis() + delayMs;
  }
  const createdMs = getOrderCreatedMs(order);
  const maxEta = order.etaMaxMinutes ?? 10;
  return createdMs + maxEta * 60_000 + delayMs;
}

export function getOrderKitchenStartMs(order: OrderDoc): number {
  if (order.kitchenStartTime?.toMillis) {
    return order.kitchenStartTime.toMillis() + (order.delayMinutes ?? 0) * 60_000;
  }
  return getOrderReadyByMs(order);
}

/**
 * First-come-first-served (FCFS) queue ordering by createdAt ascending,
 * falling back to readyByTime if timestamps match.
 */
export function sortOrdersFcfs(orders: OrderDoc[]): OrderDoc[] {
  return [...orders].sort((a, b) => {
    const aCreated = getOrderCreatedMs(a);
    const bCreated = getOrderCreatedMs(b);
    if (aCreated !== bCreated) return aCreated - bCreated;
    return getOrderReadyByMs(a) - getOrderReadyByMs(b);
  });
}

/**
 * Alias maintained so Kanban imports resolve cleanly under FCFS ordering.
 */
export function sortOrdersEarliestFirst(orders: OrderDoc[]): OrderDoc[] {
  return sortOrdersFcfs(orders);
}

export function isOrderAwaitingAdvanceApproval(order: Pick<OrderDoc, 'mode' | 'advanceApprovalStatus'>): boolean {
  return order.mode === 'ADVANCE' && order.advanceApprovalStatus === 'PENDING_APPROVAL';
}

export function formatClockShort(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Groups same-item pending orders (PLACED / ACCEPTED, excluding unapproved ADVANCE orders)
 * across the FCFS queue into combined kitchen batch tasks.
 */
export function buildCombinedBatchTasks(orders: OrderDoc[]): CombinedBatchTask[] {
  const eligible = sortOrdersFcfs(
    orders.filter(
      (o) =>
        (o.status === 'PLACED' || o.status === 'ACCEPTED') &&
        !(o.mode === 'ADVANCE' && o.advanceApprovalStatus !== 'APPROVED')
    )
  );

  interface Accumulator {
    itemId: string;
    itemName: string;
    mode: OrderDoc['mode'];
    firstOrderAtMs: number;
    readyByMs: number;
    batchSize: number;
    batchTimeMinutes: number;
    bufferMinutes: number;
    totalQty: number;
    linkedMap: Map<string, BatchLinkedOrderRef>;
  }

  const groups = new Map<string, Accumulator>();

  for (const order of eligible) {
    const createdMs = getOrderCreatedMs(order);
    const readyByMs = getOrderReadyByMs(order);

    for (const item of order.items) {
      let acc = groups.get(item.itemId);
      if (!acc) {
        acc = {
          itemId: item.itemId,
          itemName: item.name,
          mode: order.mode,
          firstOrderAtMs: createdMs,
          readyByMs,
          batchSize: Math.max(1, item.batchSize || 1),
          batchTimeMinutes: Math.max(0, item.batchTimeMinutes || 5),
          bufferMinutes: Math.max(0, item.bufferMinutes || 2),
          totalQty: 0,
          linkedMap: new Map(),
        };
        groups.set(item.itemId, acc);
      }

      if (createdMs < acc.firstOrderAtMs) {
        acc.firstOrderAtMs = createdMs;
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
    const prepDurationMs =
      (Math.ceil(acc.totalQty / acc.batchSize) * acc.batchTimeMinutes +
        acc.bufferMinutes) *
      60_000;
    const targetStartMs = Math.max(
      acc.firstOrderAtMs,
      acc.readyByMs - prepDurationMs
    );

    tasks.push({
      key: `FCFS::${acc.itemId}`,
      itemId: acc.itemId,
      itemName: acc.itemName,
      totalQty: acc.totalQty,
      bucketLabel: 'FCFS Queue',
      mode: acc.mode,
      targetStartMs,
      readyByMs: acc.readyByMs,
      firstOrderAtMs: acc.firstOrderAtMs,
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
    if (a.firstOrderAtMs !== b.firstOrderAtMs) {
      return a.firstOrderAtMs - b.firstOrderAtMs;
    }
    return b.totalQty - a.totalQty;
  });
}
