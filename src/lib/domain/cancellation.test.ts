import test from 'node:test';
import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import {
  calculateRefundAmount,
  evaluateOrderCancellation,
  getOrderExpiryStatus,
  roundCurrency,
} from './cancellation';
import type { OrderDoc } from '@/types/firestore';

function fakeTs(ms: number): Timestamp {
  return { toMillis: () => ms } as unknown as Timestamp;
}

function makeOrder(overrides: Partial<OrderDoc>): OrderDoc {
  const createdMs = Date.UTC(2026, 11, 9, 10, 0, 0);
  return {
    id: 'ord-1',
    userId: 'stu-1',
    studentName: 'Student One',
    tokenNumber: 'ML-1209-ABC123',
    qrToken: 'qr-token',
    mode: 'INSTANT',
    items: [
      {
        itemId: 'item-idli',
        name: 'Idli Sambar',
        qty: 2,
        unitPrice: 40,
        prepType: 'C',
        batchSize: 20,
        batchTimeMinutes: 12,
        bufferMinutes: 5,
        cancelCutoffMinutes: 30,
        cancelCutoffMode: 'minutes',
      },
    ],
    totalAmount: 80,
    status: 'PLACED',
    createdAt: fakeTs(createdMs),
    updatedAt: fakeTs(createdMs),
    ...overrides,
  };
}

test('ADVANCE orders allow self-cancellation before Staff taps PREPARING and require Admin approval afterwards', () => {
  const createdMs = Date.UTC(2026, 11, 9, 9, 0, 0);
  const neededByMs = Date.UTC(2026, 11, 9, 13, 0, 0);

  const pendingAdvance = makeOrder({
    mode: 'ADVANCE',
    advanceApprovalStatus: 'PENDING_APPROVAL',
    status: 'PLACED',
    createdAt: fakeTs(createdMs),
    neededByTime: fakeTs(neededByMs),
  });
  const evalPending = evaluateOrderCancellation(pendingAdvance, createdMs + 10 * 60_000);
  assert.equal(evalPending.canSelfCancel, true);
  assert.equal(evalPending.requiresAdminApproval, false);

  const approvedAccepted = makeOrder({
    mode: 'ADVANCE',
    advanceApprovalStatus: 'APPROVED',
    status: 'ACCEPTED',
    createdAt: fakeTs(createdMs),
    neededByTime: fakeTs(neededByMs),
  });
  const evalAccepted = evaluateOrderCancellation(approvedAccepted, createdMs + 15 * 60_000);
  assert.equal(evalAccepted.canSelfCancel, true);
  assert.equal(evalAccepted.requiresAdminApproval, false);

  const preparingAdvance = makeOrder({
    mode: 'ADVANCE',
    advanceApprovalStatus: 'APPROVED',
    status: 'PREPARING',
    createdAt: fakeTs(createdMs),
    neededByTime: fakeTs(neededByMs),
  });
  const evalPreparing = evaluateOrderCancellation(preparingAdvance, createdMs + 20 * 60_000);
  assert.equal(evalPreparing.canSelfCancel, false);
  assert.equal(evalPreparing.requiresAdminApproval, true);
});

test('instant orders enforce 2-minute grace when not started and require admin approval after PREPARING', () => {
  const createdMs = Date.UTC(2026, 11, 9, 9, 0, 0);
  const instantOrder = makeOrder({
    mode: 'INSTANT',
    status: 'PLACED',
    createdAt: fakeTs(createdMs),
  });

  // 90 seconds after placement -> self-cancel permitted
  const withinGrace = evaluateOrderCancellation(
    instantOrder,
    createdMs + 90_000
  );
  assert.equal(withinGrace.canSelfCancel, true);
  assert.equal(withinGrace.requiresAdminApproval, false);

  // 2m 10s after placement -> grace expired, needs admin approval
  const pastGrace = evaluateOrderCancellation(
    instantOrder,
    createdMs + 130_000
  );
  assert.equal(pastGrace.canSelfCancel, false);
  assert.equal(pastGrace.requiresAdminApproval, true);

  // Even within 30s, once PREPARING begins -> requires admin approval
  const startedOrder = makeOrder({
    mode: 'INSTANT',
    status: 'PREPARING',
    createdAt: fakeTs(createdMs),
  });
  const afterPreparing = evaluateOrderCancellation(
    startedOrder,
    createdMs + 30_000
  );
  assert.equal(afterPreparing.canSelfCancel, false);
  assert.equal(afterPreparing.requiresAdminApproval, true);
});

test('getOrderExpiryStatus expires READY orders 20 minutes after READY', () => {
  const readyMs = Date.UTC(2026, 11, 9, 10, 0, 0);
  const readyOrder = makeOrder({
    status: 'READY',
    readyAt: fakeTs(readyMs),
  });

  const before = getOrderExpiryStatus(readyOrder, readyMs + 19 * 60_000);
  assert.equal(before.isReady, true);
  assert.equal(before.isExpiredDue, false);
  assert.equal(before.remainingMs, 60_000);

  const atExpiry = getOrderExpiryStatus(readyOrder, readyMs + 20 * 60_000);
  assert.equal(atExpiry.isExpiredDue, true);
  assert.equal(atExpiry.remainingMs, 0);
});

test('roundCurrency avoids IEEE754 drift', () => {
  assert.equal(roundCurrency(100.1 + 200.2), 300.3);
});

test('calculateRefundAmount honors configurable refund percentage bounds', () => {
  assert.equal(calculateRefundAmount(150, 100), 150);
  assert.equal(calculateRefundAmount(150, 80), 120);
  assert.equal(calculateRefundAmount(150, 0), 0);
  assert.equal(calculateRefundAmount(150, 140), 150);
});
