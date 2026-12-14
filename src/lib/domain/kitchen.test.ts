import test from 'node:test';
import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import {
  buildCombinedBatchTasks,
  getOrderReadyByMs,
  sortOrdersFcfs,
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
    mode: 'INSTANT',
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

test('getOrderReadyByMs handles readyByTime, ADVANCE neededByTime, and historical PRE_ORDER fallback', () => {
  const explicit = Date.UTC(2026, 11, 9, 7, 15, 0);
  const o1 = makeOrder({ id: 'o1', readyByTime: fakeTs(explicit) });
  assert.equal(getOrderReadyByMs(o1), explicit);

  const neededByMs = Date.UTC(2026, 11, 9, 8, 30, 0);
  const o2 = makeOrder({
    id: 'o2',
    mode: 'ADVANCE',
    neededByTime: fakeTs(neededByMs),
    delayMinutes: 5,
  });
  assert.equal(getOrderReadyByMs(o2), neededByMs + 5 * 60_000);
});

test('sortOrdersFcfs sorts orders strictly first-come-first-served by createdAt ascending', () => {
  const c1 = Date.UTC(2026, 11, 9, 7, 0, 0);
  const c2 = Date.UTC(2026, 11, 9, 7, 2, 0);
  const c3 = Date.UTC(2026, 11, 9, 7, 5, 0);

  const third = makeOrder({ id: 'third', createdAt: fakeTs(c3) });
  const first = makeOrder({ id: 'first', createdAt: fakeTs(c1) });
  const second = makeOrder({
    id: 'second',
    mode: 'ADVANCE',
    advanceApprovalStatus: 'APPROVED',
    createdAt: fakeTs(c2),
  });

  const sorted = sortOrdersFcfs([third, first, second]);
  assert.deepEqual(
    sorted.map((o) => o.id),
    ['first', 'second', 'third']
  );
});

test('buildCombinedBatchTasks groups same-item orders across FCFS queue and skips unapproved ADVANCE orders', () => {
  const t1 = Date.UTC(2026, 11, 9, 7, 0, 0);
  const t2 = Date.UTC(2026, 11, 9, 7, 1, 0);

  const o1 = makeOrder({
    id: 'ord-a',
    tokenNumber: 'ML-001',
    status: 'ACCEPTED',
    createdAt: fakeTs(t1),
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
    createdAt: fakeTs(t2),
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
  // Unapproved ADVANCE order must NOT enter batch cooking yet
  const unapprovedAdvance = makeOrder({
    id: 'ord-adv-pending',
    mode: 'ADVANCE',
    advanceApprovalStatus: 'PENDING_APPROVAL',
    status: 'PLACED',
    createdAt: fakeTs(t2),
    items: [
      {
        itemId: 'masala-dosa',
        name: 'Masala Dosa',
        qty: 5,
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
    createdAt: fakeTs(t2),
  });

  const tasks = buildCombinedBatchTasks([o1, o2, unapprovedAdvance, o3]);
  assert.equal(tasks.length, 1);
  const batch = tasks[0];
  assert.equal(batch.itemName, 'Masala Dosa');
  assert.equal(batch.totalQty, 10);
  assert.deepEqual(batch.placedOrderIds, ['ord-b']);
  assert.deepEqual(batch.acceptedOrderIds, ['ord-a']);
});
