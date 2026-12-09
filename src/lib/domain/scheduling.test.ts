import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInstantEtaRange,
  calculateKitchenStartTimeMs,
} from './scheduling';
import {
  calculateSlotAllocation,
  getCapacityAlertLevel,
} from './slots';

test('calculateKitchenStartTimeMs follows slotStart - ceil(qty/batchSize)*batchTime - buffer', () => {
  const slotStart = new Date('2026-12-09T10:30:00.000Z').getTime();
  // qty=7, batchSize=4 -> ceil(7/4)=2 batches * 6 min = 12 min + 3 min buffer = 15 min before 10:30 -> 10:15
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

test('calculateSlotAllocation reserves 20% for walk-ins', () => {
  const allocation = calculateSlotAllocation(50);
  assert.equal(allocation.walkInReserveCount, 10);
  assert.equal(allocation.onlineCapacity, 40);
});

test('getCapacityAlertLevel alerts at 80% and 100% without auto-closing', () => {
  assert.equal(getCapacityAlertLevel(31, 40), 'NORMAL');
  assert.equal(getCapacityAlertLevel(32, 40), 'WARNING_80');
  assert.equal(getCapacityAlertLevel(40, 40), 'FULL_100');
  assert.equal(getCapacityAlertLevel(44, 40), 'FULL_100');
});
