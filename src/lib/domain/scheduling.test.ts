import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartInstantEta,
  calculateCartQueueEta,
  calculateInstantEtaRange,
  calculateItemPreviewEta,
  calculateItemQueueWaitMinutes,
  calculateKitchenStartTimeMs,
  calculateOrderKitchenStartTimeMs,
} from './scheduling';

test('calculateItemQueueWaitMinutes computes pending batches of same item x batch time', () => {
  // 0 pending -> 0 wait
  assert.equal(
    calculateItemQueueWaitMinutes({
      pendingQty: 0,
      batchSize: 4,
      batchTimeMinutes: 5,
    }),
    0
  );

  // 5 pending, batchSize=4 -> ceil(5/4) = 2 batches * 5 min = 10 min wait
  assert.equal(
    calculateItemQueueWaitMinutes({
      pendingQty: 5,
      batchSize: 4,
      batchTimeMinutes: 5,
    }),
    10
  );
});

test('calculateCartQueueEta calculates per-item pending batches * batchTime + own prep as a range', () => {
  // Pending queue: 4 Masala Dosa (1 batch * 5m = 5m queue wait), 0 Chai
  // Cart: 2 Masala Dosa (own prep = 1 batch * 5m + 2m = 7m) -> total = 12m -> 10-14 min
  const result = calculateCartQueueEta(
    { 'item-masala-dosa': 4, 'item-samosa': 10 },
    [
      {
        itemId: 'item-masala-dosa',
        name: 'Masala Dosa',
        prepType: 'B',
        qty: 2,
        batchSize: 4,
        batchTimeMinutes: 5,
        bufferMinutes: 2,
      },
      {
        itemId: 'item-chai',
        name: 'Masala Chai',
        prepType: 'C',
        qty: 1,
        batchSize: 10,
        batchTimeMinutes: 3,
        bufferMinutes: 1,
      },
    ],
    { nowMs: new Date('2026-12-09T13:00:00.000Z').getTime() }
  );

  assert.equal(result.kind, 'READY_RANGE');
  assert.equal(result.queueWaitMinutes, 5);
  assert.equal(result.ownPrepMinutes, 7);
  assert.equal(result.totalMinutes, 12);
  assert.equal(result.minMinutes, 10);
  assert.equal(result.maxMinutes, 14);
  assert.equal(result.midpointMinutes, 12);
  assert.equal(result.longestItemName, 'Masala Dosa');
  assert.equal(result.itemBreakdowns[0].pendingBatches, 1);
  assert.equal(result.itemBreakdowns[1].queueWaitMinutes, 0);
});

test('calculateCartQueueEta applies kitchen delay minutes and detects Type-A instant carts', () => {
  const delayed = calculateCartQueueEta(
    { 'item-masala-dosa': 4 },
    [
      {
        itemId: 'item-masala-dosa',
        name: 'Masala Dosa',
        prepType: 'B',
        qty: 2,
        batchSize: 4,
        batchTimeMinutes: 5,
        bufferMinutes: 2,
      },
    ],
    {
      kitchenDelayMinutes: 10,
      queueStatus: 'BUSY',
      busyReason: 'Clearing rush',
    }
  );
  assert.equal(delayed.delayMinutes, 10);
  assert.equal(delayed.totalMinutes, 22);
  assert.equal(delayed.minMinutes, 20);
  assert.equal(delayed.maxMinutes, 24);
  assert.equal(delayed.isBusy, true);
  assert.equal(delayed.busyReason, 'Clearing rush');

  const instantCart = calculateCartQueueEta(
    {},
    [
      {
        itemId: 'item-samosa',
        name: 'Samosa',
        prepType: 'A',
        qty: 3,
        batchSize: 10,
        batchTimeMinutes: 2,
        bufferMinutes: 1,
      },
    ]
  );
  assert.equal(instantCart.kind, 'INSTANT');
  assert.equal(instantCart.rangeText, 'Instant');
});

test('calculateItemPreviewEta handles Unavailable, Type A Instant, and stepper qty scaling', () => {
  const unavailable = calculateItemPreviewEta(
    { 'item-dosa': 5 },
    {
      itemId: 'item-dosa',
      name: 'Masala Dosa',
      prepType: 'B',
      availabilityStatus: 'UNAVAILABLE',
      qty: 1,
      batchSize: 4,
      batchTimeMinutes: 5,
      bufferMinutes: 2,
    }
  );
  assert.equal(unavailable.kind, 'UNAVAILABLE');
  assert.equal(unavailable.rangeText, 'Not available now');

  const instantTypeA = calculateItemPreviewEta(
    { 'item-chai': 20 },
    {
      itemId: 'item-chai',
      name: 'Tea',
      prepType: 'A',
      availabilityStatus: 'AVAILABLE',
      qty: 4,
      batchSize: 8,
      batchTimeMinutes: 4,
      bufferMinutes: 1,
    }
  );
  assert.equal(instantTypeA.kind, 'INSTANT');
  assert.equal(instantTypeA.rangeText, 'Instant');

  const qtyOne = calculateItemPreviewEta(
    { 'item-dosa': 4 },
    {
      itemId: 'item-dosa',
      name: 'Masala Dosa',
      prepType: 'B',
      availabilityStatus: 'AVAILABLE',
      qty: 1,
      batchSize: 4,
      batchTimeMinutes: 5,
      bufferMinutes: 2,
    }
  );
  // 4 pending = 1 batch (5m) + 1 own = 1 batch (5m) + 2m buffer = 12m -> 10-14 min
  assert.equal(qtyOne.kind, 'READY_RANGE');
  assert.equal(qtyOne.midpointMinutes, 12);
  assert.equal(qtyOne.minMinutes, 10);
  assert.equal(qtyOne.maxMinutes, 14);

  const qtyFive = calculateItemPreviewEta(
    { 'item-dosa': 4 },
    {
      itemId: 'item-dosa',
      name: 'Masala Dosa',
      prepType: 'B',
      availabilityStatus: 'AVAILABLE',
      qty: 5,
      batchSize: 4,
      batchTimeMinutes: 5,
      bufferMinutes: 2,
    },
    { kitchenDelayMinutes: 5 }
  );
  // 4 pending = 1 batch (5m) + 5 own = 2 batches (10m) + 2m buffer + 5m delay = 22m -> 20-24 min
  assert.equal(qtyFive.midpointMinutes, 22);
  assert.equal(qtyFive.minMinutes, 20);
  assert.equal(qtyFive.maxMinutes, 24);
});

test('calculateInstantEtaRange returns queueWait + ownPrepTime range', () => {
  const eta = calculateInstantEtaRange({
    queueWaitMinutes: 5,
    qty: 2,
    batchSize: 2,
    batchTimeMinutes: 5,
    bufferMinutes: 2,
  });
  // base = 5 + (1*5 + 2) = 12 -> 10-14 min
  assert.deepEqual(eta, { minMinutes: 10, maxMinutes: 14 });
});

test('calculateCartInstantEta aggregates live queue wait and slowest dish prep', () => {
  const eta = calculateCartInstantEta(9, [
    { qty: 1, batchSize: 5, batchTimeMinutes: 2, bufferMinutes: 1 }, // 3 min
    { qty: 4, batchSize: 2, batchTimeMinutes: 4, bufferMinutes: 2 }, // 10 min
  ]);
  assert.equal(eta.queueWaitMinutes, 9);
  assert.equal(eta.ownPrepMinutes, 10);
  assert.equal(eta.minMinutes, 17);
  assert.equal(eta.maxMinutes, 21);
});

test('legacy calculateKitchenStartTimeMs & calculateOrderKitchenStartTimeMs remain accurate for historical orders', () => {
  const slotStart = new Date('2026-12-09T10:30:00.000Z').getTime();
  const kitchenStart = calculateKitchenStartTimeMs({
    slotStartMs: slotStart,
    qty: 7,
    batchSize: 4,
    batchTimeMinutes: 6,
    bufferMinutes: 3,
  });
  assert.equal(
    new Date(kitchenStart).toISOString(),
    '2026-12-09T10:15:00.000Z'
  );

  const earliest = calculateOrderKitchenStartTimeMs(slotStart, [
    { qty: 1, batchSize: 4, batchTimeMinutes: 3, bufferMinutes: 1 },
    { qty: 5, batchSize: 2, batchTimeMinutes: 5, bufferMinutes: 2 },
  ]);
  assert.equal(
    new Date(earliest).toISOString(),
    '2026-12-09T10:13:00.000Z'
  );
});
