import test from 'node:test';
import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import {
  buildCombinedBatchTasks,
  getOrderKitchenStartMs,
  getOrderReadyByMs,
  sortOrdersEarliestFirst,
} from './kitchen';
import type { OrderDoc } from '@/types/firestore';

function fakeTs(ms: number): Timestamp {
  return { toMillis: () => ms } as unknown as Timestamp;
}

function makeOrder(overrides: Partial<OrderDoc> & { id: string }): OrderDoc {
  return {
    userId: 'u1',
    studentName: 'Student One',
    tokenNumber: `ML-${overrides.id}`,
    qrToken: 'qr',
    mode: 'PRE_ORDER',
    items: [
      {
        itemId: 'masala-dosa',
        name: 'Masala Dosa',
        qty: 2,
        unitPrice: 60,
        prepType: 'C',
        batchSize: 4,
        batchTimeMinutes: 5,
        bufferMinutes: 2,
      },
    ],
    totalAmount: 120,
    status: 'PLACED',
    createdAt: fakeTs(Date.UTC(2026, 11, 9, 6, 0, 0)),
    updatedAt: fakeTs(Date.UTC(2026, 11, 9, 6, 0, 0)),
    ...overrides,
  };
}

test('getOrderReadyByMs uses readyByTime when present, else derives from slotStartTime + delayMinutes', () => {
  const explicit = Date.UTC(2026, 11, 9, 7, 15, 0);
  const o1 = makeOrder({ id: 'o1', readyByTime: fakeTs(explicit) });
  assert.equal(getOrderReadyByMs(o1), explicit);

  const slotMs = Date.UTC(2026, 11, 9, 7, 30, 0);
  const o2 = makeOrder({
    id: 'o2',
    mode: 'PRE_ORDER',
    slotStartTime: fakeTs(slotMs),
    delayMinutes: 5,
  });
  assert.equal(getOrderReadyByMs(o2), slotMs + 5 * 60_000);
});

test('getOrderKitchenStartMs shifts kitchenStartTime by delayMinutes', () => {
  const startMs = Date.UTC(2026, 11, 9, 7, 10, 0);
  const o = makeOrder({
    id: 'o1',
    kitchenStartTime: fakeTs(startMs),
    delayMinutes: 10,
  });
  assert.equal(getOrderKitchenStartMs(o), startMs + 10 * 60_000);
});

test('sortOrdersEarliestFirst orders Kanban cards by earliest ready-by time across Instant and Pre-Order', () => {
  const t1 = Date.UTC(2026, 11, 9, 7, 10, 0);
  const t2 = Date.UTC(2026, 11, 9, 7, 20, 0);
  const t3 = Date.UTC(2026, 11, 9, 7, 30, 0);

  const latePre = makeOrder({ id: 'late', readyByTime: fakeTs(t3) });
  const earlyInstant = makeOrder({
    id: 'early',
    mode: 'INSTANT',
    readyByTime: fakeTs(t1),
  });
  const midPre = makeOrder({ id: 'mid', readyByTime: fakeTs(t2) });

  const sorted = sortOrdersEarliestFirst([latePre, earlyInstant, midPre]);
  assert.deepEqual(
    sorted.map((o) => o.id),
    ['early', 'mid', 'late']
  );
});

test('buildCombinedBatchTasks groups PLACED/ACCEPTED orders by pickup window and item and calculates batch start time', () => {
  // Target slot ready time: 13:00 UTC -> 12:43 UTC for 10 Masala Dosa (batchSize=4 => ceil(10/4)=3 batches * 5m = 15m + 2m buffer = 17m -> 12:43)
  const slotMs = Date.UTC(2026, 11, 9, 13, 0, 0);
  const o1 = makeOrder({
    id: 'ord-a',
    tokenNumber: 'ML-001',
    status: 'ACCEPTED',
    slotId: '2026-12-09_1300',
    slotStartTime: fakeTs(slotMs),
    readyByTime: fakeTs(slotMs),
    items: [
      {
        itemId: 'masala-dosa',
        name: 'Masala Dosa',
        qty: 6,
        unitPrice: 60,
        prepType: 'C',
        batchSize: 4,
        batchTimeMinutes: 5,
        bufferMinutes: 2,
      },
    ],
  });
  const o2 = makeOrder({
    id: 'ord-b',
    tokenNumber: 'ML-002',
    status: 'PLACED',
    slotId: '2026-12-09_1300',
    slotStartTime: fakeTs(slotMs),
    readyByTime: fakeTs(slotMs),
    items: [
      {
        itemId: 'masala-dosa',
        name: 'Masala Dosa',
        qty: 4,
        unitPrice: 60,
        prepType: 'C',
        batchSize: 4,
        batchTimeMinutes: 5,
        bufferMinutes: 2,
      },
    ],
  });
  // Preparing / Ready orders must NOT be included in pending batch tasks
  const o3 = makeOrder({
    id: 'ord-c',
    status: 'PREPARING',
    slotId: '2026-12-09_1300',
    slotStartTime: fakeTs(slotMs),
    readyByTime: fakeTs(slotMs),
  });

  const tasks = buildCombinedBatchTasks([o1, o2, o3]);
  assert.equal(tasks.length, 1);
  const batch = tasks[0];
  assert.equal(batch.itemName, 'Masala Dosa');
  assert.equal(batch.totalQty, 10);
  assert.deepEqual(batch.placedOrderIds, ['ord-b']);
  assert.deepEqual(batch.acceptedOrderIds, ['ord-a']);
  assert.equal(
    new Date(batch.targetStartMs).toISOString(),
    '2026-12-09T12:43:00.000Z'
  );
});
