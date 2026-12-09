import test from 'node:test';
import assert from 'node:assert/strict';
import type { Timestamp } from 'firebase/firestore';
import {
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
    mode: 'PRE_ORDER',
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

test('pre-order deadline equals kitchenStartTime minus item cancel buffer with per-item deadlines for multi-item orders', () => {
  // Slot start = 12:00 UTC
  // Item 1 (Idli): batch=1*12 + 5 = 17m -> kitchenStart=11:43 -> cancelBuffer=30m -> deadline=11:13 UTC
  // Item 2 (Chai): batch=1*4 + 2 = 6m -> kitchenStart=11:54 -> cancelBuffer=0m (instant mode) -> deadline=11:54 UTC
  const slotStartMs = Date.UTC(2026, 11, 9, 12, 0, 0);
  const order = makeOrder({
    mode: 'PRE_ORDER',
    status: 'ACCEPTED',
    slotStartTime: fakeTs(slotStartMs),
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
      {
        itemId: 'item-chai',
        name: 'Masala Chai',
        qty: 1,
        unitPrice: 20,
        prepType: 'A',
        batchSize: 10,
        batchTimeMinutes: 4,
        bufferMinutes: 2,
        cancelCutoffMinutes: 0,
        cancelCutoffMode: 'instant',
      },
    ],
  });

  // At 11:00 UTC -> before earliest deadline (11:13 UTC), self-cancel allowed
  const evalEarly = evaluateOrderCancellation(
    order,
    Date.UTC(2026, 11, 9, 11, 0, 0)
  );
  assert.equal(evalEarly.canSelfCancel, true);
  assert.equal(evalEarly.requiresAdminApproval, false);
  assert.equal(evalEarly.perItemDeadlines.length, 2);
  assert.equal(
    new Date(evalEarly.perItemDeadlines[0].deadlineMs).toISOString(),
    '2026-12-09T11:13:00.000Z'
  );
  assert.equal(
    new Date(evalEarly.perItemDeadlines[1].deadlineMs).toISOString(),
    '2026-12-09T11:54:00.000Z'
  );
  assert.equal(evalEarly.effectiveDeadlineMs, Date.UTC(2026, 11, 9, 11, 13, 0));

  // At 11:20 UTC -> Idli is past deadline, Chai is still before deadline -> multi-item self-cancel blocked, needs admin approval
  const evalMid = evaluateOrderCancellation(
    order,
    Date.UTC(2026, 11, 9, 11, 20, 0)
  );
  assert.equal(evalMid.canSelfCancel, false);
  assert.equal(evalMid.requiresAdminApproval, true);
  assert.equal(evalMid.perItemDeadlines[0].isPastDeadline, true);
  assert.equal(evalMid.perItemDeadlines[1].isPastDeadline, false);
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
