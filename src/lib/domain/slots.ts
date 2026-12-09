export type SlotAlertLevel = 'NORMAL' | 'WARNING_80' | 'FULL_100';

export interface SlotAllocation {
  totalCapacity: number;
  walkInReserveCount: number;
  onlineCapacity: number;
}

/**
 * Reserves 20% of each 10-minute slot for walk-in students.
 */
export function calculateSlotAllocation(totalCapacity: number): SlotAllocation {
  const safeTotal = Math.max(1, Math.floor(totalCapacity));
  const walkInReserveCount = Math.ceil(safeTotal * 0.2);
  const onlineCapacity = Math.max(0, safeTotal - walkInReserveCount);
  return {
    totalCapacity: safeTotal,
    walkInReserveCount,
    onlineCapacity,
  };
}

/**
 * Capacity is strictly a reference counter with alerts at 80% and 100%.
 * Never auto-closes the slot.
 */
export function getCapacityAlertLevel(
  bookedCount: number,
  onlineCapacity: number
): SlotAlertLevel {
  if (onlineCapacity <= 0) return 'FULL_100';
  const ratio = bookedCount / onlineCapacity;
  if (ratio >= 1.0) return 'FULL_100';
  if (ratio >= 0.8) return 'WARNING_80';
  return 'NORMAL';
}
