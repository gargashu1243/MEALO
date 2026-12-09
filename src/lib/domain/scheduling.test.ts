import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartInstantEta,
  calculateInstantEtaRange,
  calculateKitchenStartTimeMs,
  calculateOrderKitchenStartTimeMs,
} from './scheduling';
import {
  calculateSlotAllocation,
  expandWindowToTenMinSlots,
  getCapacityAlertLevel,
  mergeShiftSlots,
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

test('calculateOrderKitchenStartTimeMs picks earliest batch start across cart items', () => {
  const slotStart = new Date('2026-12-09T10:30:00.000Z').getTime();
  const earliest = calculateOrderKitchenStartTimeMs(slotStart, [
    { qty: 1, batchSize: 4, batchTimeMinutes: 3, bufferMinutes: 1 }, // -4 min
    { qty: 5, batchSize: 2, batchTimeMinutes: 5, bufferMinutes: 2 }, // ceil(5/2)=3 * 5 + 2 = -17 min
  ]);
  assert.equal(
    new Date(earliest).toISOString(),
    '2026-12-09T10:13:00.000Z'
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

test('expandWindowToTenMinSlots splits admin window into 10-minute slots with 20% reserve', () => {
  const slots = expandWindowToTenMinSlots('2026-12-09', {
    shift: 1,
    startTime: '10:30',
    endTime: '11:00',
    capacity: 50,
  });
  assert.equal(slots.length, 3);
  assert.equal(slots[0].id, '2026-12-09_1030');
  assert.equal(slots[0].endTime, '10:40');
  assert.equal(slots[0].walkInReserveCount, 10);
  assert.equal(slots[0].onlineCapacity, 40);
});

test('mergeShiftSlots filters strictly by student shift and preserves staff manual closure', () => {
  const merged = mergeShiftSlots({
    dateKey: '2026-12-09',
    shift: 1,
    windows: [
      { shift: 1, startTime: '10:30', endTime: '10:50', capacity: 50 },
      { shift: 2, startTime: '15:30', endTime: '15:50', capacity: 50 },
    ],
    persistedSlots: [
      {
        id: '2026-12-09_1030',
        date: '2026-12-09',
        startTime: '10:30',
        endTime: '10:40',
        shift: 1,
        totalCapacity: 50,
        walkInReserveCount: 10,
        onlineCapacity: 40,
        bookedCount: 45,
        walkInCount: 3,
        status: 'CLOSED',
        alertLevel: 'FULL_100',
      },
      {
        id: '2026-12-09_1530',
        date: '2026-12-09',
        startTime: '15:30',
        endTime: '15:40',
        shift: 2,
        totalCapacity: 50,
        walkInReserveCount: 10,
        onlineCapacity: 40,
        bookedCount: 5,
        walkInCount: 0,
        status: 'OPEN',
        alertLevel: 'NORMAL',
      },
    ],
  });

  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, '2026-12-09_1030');
  assert.equal(merged[0].status, 'CLOSED');
  assert.equal(merged[0].bookedCount, 45);
  assert.equal(merged[1].id, '2026-12-09_1040');
  assert.equal(merged[1].status, 'OPEN');
});
