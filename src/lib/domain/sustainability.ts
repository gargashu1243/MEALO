export type WasteDestination = 'COMPOST' | 'VERMICOMPOST' | 'GARDEN';

export type WastewaterStage = 'COLLECTED' | 'TREATED' | 'REUSED';

export interface CampusBinTankTarget {
  code: string;
  qrValue: string;
  kind: 'BIN' | 'TANK';
  label: string;
  location: string;
  defaultDestination?: WasteDestination;
}

export const CAMPUS_BIN_TANKS: readonly CampusBinTankTarget[] = [
  {
    code: 'BIN-PREP-01',
    qrValue: 'MEALO-BIN:BIN-PREP-01',
    kind: 'BIN',
    label: 'Kitchen Prep Organics Bin #1',
    location: 'Main Kitchen Prep Bay',
    defaultDestination: 'COMPOST',
  },
  {
    code: 'BIN-PLATE-02',
    qrValue: 'MEALO-BIN:BIN-PLATE-02',
    kind: 'BIN',
    label: 'Plate Scrap Compost Bin #2',
    location: 'Dish Return Counter',
    defaultDestination: 'VERMICOMPOST',
  },
  {
    code: 'TANK-GREY-01',
    qrValue: 'MEALO-TANK:TANK-GREY-01',
    kind: 'TANK',
    label: 'Washbay Greywater Drum #1',
    location: 'Gate B Utility Tank',
    defaultDestination: 'GARDEN',
  },
  {
    code: 'TANK-TREAT-02',
    qrValue: 'MEALO-TANK:TANK-TREAT-02',
    kind: 'TANK',
    label: 'Bio-Filter Reuse Tank #2',
    location: 'Campus Garden Pump House',
    defaultDestination: 'GARDEN',
  },
] as const;

export const WASTE_DESTINATIONS: readonly {
  value: WasteDestination;
  label: string;
  description: string;
  compostYieldFactor: number;
}[] = [
  {
    value: 'COMPOST',
    label: 'Compost Pit',
    description: 'Aerobic campus compost windrow (~35% organic compost yield)',
    compostYieldFactor: 0.35,
  },
  {
    value: 'VERMICOMPOST',
    label: 'Vermicompost Bed',
    description: 'Earthworm humus bed for high-grade manure (~42% yield)',
    compostYieldFactor: 0.42,
  },
  {
    value: 'GARDEN',
    label: 'Campus Garden',
    description: 'Direct mulching & treated greywater irrigation (~25% mulch yield)',
    compostYieldFactor: 0.25,
  },
] as const;

export interface ParsedBinTankQr {
  valid: boolean;
  code: string;
  kind: 'BIN' | 'TANK' | 'PICKUP';
  matchedTarget?: CampusBinTankTarget;
  requestId?: string;
}

export function parseBinOrTankQr(rawInput: string): ParsedBinTankQr {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, code: '', kind: 'BIN' };
  }

  const upper = trimmed.toUpperCase();

  if (upper.startsWith('MEALO-BIN:') || upper.startsWith('MEALO-TANK:')) {
    const idx = trimmed.indexOf(':');
    const code = trimmed.slice(idx + 1).trim().toUpperCase();
    const matched = CAMPUS_BIN_TANKS.find((t) => t.code === code);
    return {
      valid: code.length >= 2 && code.length <= 64,
      code,
      kind: upper.startsWith('MEALO-TANK:') ? 'TANK' : 'BIN',
      matchedTarget: matched,
    };
  }

  if (upper.startsWith('MEALO-PICKUP:')) {
    const reqId = trimmed.slice('MEALO-PICKUP:'.length).trim();
    return {
      valid: /^[a-zA-Z0-9_-]{3,128}$/.test(reqId),
      code: reqId,
      kind: 'PICKUP',
      requestId: reqId,
    };
  }

  if (upper.startsWith('WPR-')) {
    return {
      valid: /^[a-zA-Z0-9_-]{3,128}$/.test(trimmed),
      code: trimmed,
      kind: 'PICKUP',
      requestId: trimmed,
    };
  }

  const directMatch = CAMPUS_BIN_TANKS.find((t) => t.code === upper);
  if (directMatch) {
    return {
      valid: true,
      code: directMatch.code,
      kind: directMatch.kind,
      matchedTarget: directMatch,
    };
  }

  // Accept clean alphanumeric bin/tank labels scanned from physical labels
  if (/^[A-Za-z0-9_-]{3,64}$/.test(trimmed)) {
    return {
      valid: true,
      code: upper,
      kind: upper.includes('TANK') ? 'TANK' : 'BIN',
    };
  }

  return { valid: false, code: '', kind: 'BIN' };
}

export interface WeightDiscrepancyResult {
  isMismatch: boolean;
  estimatedKg: number;
  collectedKg: number;
  varianceKg: number;
  variancePercent: number;
  estimatedLitres: number;
  collectedLitres: number;
  waterVarianceLitres: number;
  waterVariancePercent: number;
}

/**
 * Phase 8 rule: If collector weight (or tank litres) differs from staff entry
 * by more than 10% (> 10%), flag a mismatch to alert both Admin and Staff.
 */
export function evaluateTenPercentDiscrepancy(params: {
  estimatedKg: number;
  collectedKg: number;
  estimatedLitres?: number;
  collectedLitres?: number;
}): WeightDiscrepancyResult {
  const estKg = Math.max(0, Number(params.estimatedKg) || 0);
  const colKg = Math.max(0, Number(params.collectedKg) || 0);
  const diffKg = Number(Math.abs(colKg - estKg).toFixed(2));
  const pctKg =
    estKg > 0 ? Number(((diffKg / estKg) * 100).toFixed(1)) : colKg > 0 ? 100 : 0;

  const estL = Math.max(0, Number(params.estimatedLitres) || 0);
  const colL = Math.max(0, Number(params.collectedLitres) || 0);
  const diffL = Number(Math.abs(colL - estL).toFixed(2));
  const pctL =
    estL > 0 ? Number(((diffL / estL) * 100).toFixed(1)) : colL > 0 ? 100 : 0;

  const foodMismatch = estKg > 0 ? diffKg > estKg * 0.1 : colKg > 0;
  const waterMismatch =
    params.estimatedLitres !== undefined && params.collectedLitres !== undefined
      ? estL > 0
        ? diffL > estL * 0.1
        : colL > 0
      : false;

  return {
    isMismatch: foodMismatch || waterMismatch,
    estimatedKg: Number(estKg.toFixed(2)),
    collectedKg: Number(colKg.toFixed(2)),
    varianceKg: diffKg,
    variancePercent: pctKg,
    estimatedLitres: Number(estL.toFixed(2)),
    collectedLitres: Number(colL.toFixed(2)),
    waterVarianceLitres: diffL,
    waterVariancePercent: pctL,
  };
}

export function calculateCompostYieldKg(
  foodWasteKg: number,
  destination: WasteDestination
): number {
  const safeKg = Math.max(0, Number(foodWasteKg) || 0);
  const match = WASTE_DESTINATIONS.find((d) => d.value === destination);
  const factor = match?.compostYieldFactor ?? 0.35;
  return Number((safeKg * factor).toFixed(2));
}

export function calculateWastewaterTreatmentSplit(params: {
  collectedLitres: number;
  destination: WasteDestination;
  treatedOverride?: number;
  reusedOverride?: number;
}): {
  collectedLitres: number;
  treatedLitres: number;
  reusedLitres: number;
} {
  const collected = Math.max(0, Number(params.collectedLitres) || 0);
  const defaultTreated = Number((collected * 0.9).toFixed(1));
  const treated =
    params.treatedOverride !== undefined && Number.isFinite(params.treatedOverride)
      ? Math.max(0, Math.min(collected, Number(params.treatedOverride)))
      : defaultTreated;

  const reuseRatio = params.destination === 'GARDEN' ? 0.85 : 0.72;
  const defaultReused = Number((treated * reuseRatio).toFixed(1));
  const reused =
    params.reusedOverride !== undefined && Number.isFinite(params.reusedOverride)
      ? Math.max(0, Math.min(treated, Number(params.reusedOverride)))
      : defaultReused;

  return {
    collectedLitres: Number(collected.toFixed(1)),
    treatedLitres: Number(treated.toFixed(1)),
    reusedLitres: Number(reused.toFixed(1)),
  };
}

export function getEcoTierLabel(ecoPoints: number): {
  tier: string;
  nextThreshold: number | null;
  progressPct: number;
} {
  const pts = Math.max(0, Math.floor(ecoPoints));
  if (pts >= 250) {
    return { tier: 'Zero-Waste Champion', nextThreshold: null, progressPct: 100 };
  }
  if (pts >= 100) {
    return {
      tier: 'Campus Green Steward',
      nextThreshold: 250,
      progressPct: Math.min(100, Math.round(((pts - 100) / 150) * 100)),
    };
  }
  if (pts >= 30) {
    return {
      tier: 'Eco Queue Regular',
      nextThreshold: 100,
      progressPct: Math.min(100, Math.round(((pts - 30) / 70) * 100)),
    };
  }
  return {
    tier: 'Green Sprout',
    nextThreshold: 30,
    progressPct: Math.min(100, Math.round((pts / 30) * 100)),
  };
}

export function calculateStudentGreenMetrics(params: {
  storedEcoPoints: number;
  orders: Array<{ status: string; mode: string; items: Array<{ qty: number }> }>;
}): {
  ecoPoints: number;
  preOrdersCompleted: number;
  instantCompleted: number;
  totalMealsServed: number;
  estimatedFoodSavedKg: number;
  estimatedCo2SavedKg: number;
} {
  let preOrdersCompleted = 0;
  let instantCompleted = 0;
  let totalMealsServed = 0;

  for (const ord of params.orders) {
    if (ord.status !== 'PICKED_UP') continue;
    const itemCount = ord.items.reduce((sum, i) => sum + (i.qty || 0), 0);
    totalMealsServed += itemCount;
    if (ord.mode === 'ADVANCE' || ord.mode === 'PRE_ORDER') {
      preOrdersCompleted += 1;
    } else {
      instantCompleted += 1;
    }
  }

  const orderEarnedPoints = preOrdersCompleted * 10 + instantCompleted * 5;
  const ecoPoints = Math.max(Math.max(0, params.storedEcoPoints || 0), orderEarnedPoints);
  // Planned advance orders help kitchen batch accurately, avoiding ~0.12 kg prep waste per order
  const estimatedFoodSavedKg = Number((preOrdersCompleted * 0.12).toFixed(2));
  const estimatedCo2SavedKg = Number((estimatedFoodSavedKg * 2.5).toFixed(2));

  return {
    ecoPoints,
    preOrdersCompleted,
    instantCompleted,
    totalMealsServed,
    estimatedFoodSavedKg,
    estimatedCo2SavedKg,
  };
}
