export type SlotAlertLevel = 'NORMAL' | 'WARNING_80' | 'FULL_100';

export interface SlotAllocation {
  totalCapacity: number;
  walkInReserveCount: number;
  onlineCapacity: number;
}

/**
 * Reserves configurable % (default 20%) of each slot for walk-in students.
 */
export function calculateSlotAllocation(
  totalCapacity: number,
  walkInReservePercent: number = 20
): SlotAllocation {
  const safeTotal = Math.max(1, Math.floor(totalCapacity));
  const safePercent = Math.max(0, Math.min(50, Math.round(walkInReservePercent)));
  const walkInReserveCount = Math.ceil(safeTotal * (safePercent / 100));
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

export type CampusShiftNum = 1 | 2;

export interface ShiftWindowRule {
  shift: CampusShiftNum;
  startTime: string;
  endTime: string;
  capacity: number;
}

export interface MaterializedSlot {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  shift: CampusShiftNum;
  totalCapacity: number;
  walkInReserveCount: number;
  onlineCapacity: number;
  bookedCount: number;
  walkInCount: number;
  status: 'OPEN' | 'CLOSED';
  alertLevel: SlotAlertLevel;
  persisted: boolean;
}

export const DEFAULT_SHIFT_1_WINDOWS: ShiftWindowRule[] = [
  { shift: 1, startTime: '09:30', endTime: '10:00', capacity: 50 },
  { shift: 1, startTime: '10:30', endTime: '11:20', capacity: 50 },
  { shift: 1, startTime: '12:00', endTime: '13:00', capacity: 60 },
];

export const DEFAULT_SHIFT_2_WINDOWS: ShiftWindowRule[] = [
  { shift: 2, startTime: '13:00', endTime: '14:00', capacity: 60 },
  { shift: 2, startTime: '15:30', endTime: '16:30', capacity: 50 },
  { shift: 2, startTime: '17:00', endTime: '17:40', capacity: 40 },
];

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function timeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number.parseInt(hStr ?? '0', 10);
  const m = Number.parseInt(mStr ?? '0', 10);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function buildSlotId(dateKey: string, startTime: string): string {
  return `${dateKey}_${startTime.replace(':', '')}`;
}

export function parseSlotDateTimeMs(dateKey: string, hhmm: string): number {
  const [y, m, d] = dateKey.split('-').map((v) => Number.parseInt(v, 10));
  const [hh, mm] = hhmm.split(':').map((v) => Number.parseInt(v, 10));
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
}

export function inferShiftFromStartTime(startTime: string): CampusShiftNum {
  return timeToMinutes(startTime) < 13 * 60 ? 1 : 2;
}

export function expandWindowToTenMinSlots(
  dateKey: string,
  windowRule: ShiftWindowRule,
  intervalMinutes: number = 10,
  walkInReservePercent: number = 20
): MaterializedSlot[] {
  const startMin = timeToMinutes(windowRule.startTime);
  const endMin = timeToMinutes(windowRule.endTime);
  const safeInterval = Math.max(5, Math.min(60, Math.floor(intervalMinutes) || 10));
  if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin <= startMin) {
    return [];
  }

  const allocation = calculateSlotAllocation(windowRule.capacity, walkInReservePercent);
  const results: MaterializedSlot[] = [];

  for (let cursor = startMin; cursor + safeInterval <= endMin; cursor += safeInterval) {
    const startTime = minutesToTime(cursor);
    const endTime = minutesToTime(cursor + safeInterval);
    results.push({
      id: buildSlotId(dateKey, startTime),
      date: dateKey,
      startTime,
      endTime,
      shift: windowRule.shift,
      totalCapacity: allocation.totalCapacity,
      walkInReserveCount: allocation.walkInReserveCount,
      onlineCapacity: allocation.onlineCapacity,
      bookedCount: 0,
      walkInCount: 0,
      status: 'OPEN',
      alertLevel: 'NORMAL',
      persisted: false,
    });
  }

  return results;
}

export function mergeShiftSlots(params: {
  dateKey: string;
  shift: CampusShiftNum;
  windows: ShiftWindowRule[];
  intervalMinutes?: number;
  walkInReservePercent?: number;
  persistedSlots: Array<{
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    shift?: CampusShiftNum;
    totalCapacity: number;
    walkInReserveCount: number;
    onlineCapacity: number;
    bookedCount: number;
    walkInCount: number;
    status: 'OPEN' | 'CLOSED';
    alertLevel: SlotAlertLevel;
  }>;
}): MaterializedSlot[] {
  const byId = new Map<string, MaterializedSlot>();
  const intervalMinutes = params.intervalMinutes ?? 10;
  const walkInReservePercent = params.walkInReservePercent ?? 20;

  for (const w of params.windows) {
    if (w.shift !== params.shift) continue;
    for (const generated of expandWindowToTenMinSlots(
      params.dateKey,
      w,
      intervalMinutes,
      walkInReservePercent
    )) {
      byId.set(generated.id, generated);
    }
  }

  for (const docSlot of params.persistedSlots) {
    if (docSlot.date !== params.dateKey) continue;
    const slotShift = docSlot.shift ?? inferShiftFromStartTime(docSlot.startTime);
    if (slotShift !== params.shift) continue;
    byId.set(docSlot.id, {
      ...docSlot,
      shift: slotShift,
      persisted: true,
    });
  }

  return Array.from(byId.values()).sort((a, b) =>
    a.startTime.localeCompare(b.startTime)
  );
}

