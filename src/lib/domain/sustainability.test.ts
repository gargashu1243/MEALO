import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateCompostYieldKg,
  calculateStudentGreenMetrics,
  calculateWastewaterTreatmentSplit,
  evaluateTenPercentDiscrepancy,
  getEcoTierLabel,
  parseBinOrTankQr,
} from './sustainability';

test('parseBinOrTankQr parses campus bin, tank, and pickup QR formats', () => {
  const bin = parseBinOrTankQr('MEALO-BIN:BIN-PREP-01');
  assert.equal(bin.valid, true);
  assert.equal(bin.kind, 'BIN');
  assert.equal(bin.code, 'BIN-PREP-01');
  assert.equal(bin.matchedTarget?.defaultDestination, 'COMPOST');

  const tank = parseBinOrTankQr('MEALO-TANK:TANK-GREY-01');
  assert.equal(tank.valid, true);
  assert.equal(tank.kind, 'TANK');
  assert.equal(tank.code, 'TANK-GREY-01');

  const pickup = parseBinOrTankQr('MEALO-PICKUP:wpr-abc123');
  assert.equal(pickup.valid, true);
  assert.equal(pickup.kind, 'PICKUP');
  assert.equal(pickup.requestId, 'wpr-abc123');

  const invalid = parseBinOrTankQr('   ');
  assert.equal(invalid.valid, false);
});

test('evaluateTenPercentDiscrepancy alerts strictly when difference exceeds 10%', () => {
  const exactTen = evaluateTenPercentDiscrepancy({
    estimatedKg: 10,
    collectedKg: 11.0,
    estimatedLitres: 100,
    collectedLitres: 90,
  });
  assert.equal(exactTen.isMismatch, false);
  assert.equal(exactTen.variancePercent, 10);

  const overTenFood = evaluateTenPercentDiscrepancy({
    estimatedKg: 10,
    collectedKg: 11.1,
    estimatedLitres: 100,
    collectedLitres: 100,
  });
  assert.equal(overTenFood.isMismatch, true);
  assert.equal(overTenFood.variancePercent, 11);

  const overTenWater = evaluateTenPercentDiscrepancy({
    estimatedKg: 10,
    collectedKg: 10,
    estimatedLitres: 50,
    collectedLitres: 44,
  });
  assert.equal(overTenWater.isMismatch, true);
  assert.equal(overTenWater.waterVariancePercent, 12);
});

test('calculates compost yield and wastewater collected/treated/reused splits', () => {
  assert.equal(calculateCompostYieldKg(10, 'COMPOST'), 3.5);
  assert.equal(calculateCompostYieldKg(10, 'VERMICOMPOST'), 4.2);
  assert.equal(calculateCompostYieldKg(10, 'GARDEN'), 2.5);

  const split = calculateWastewaterTreatmentSplit({
    collectedLitres: 100,
    destination: 'GARDEN',
  });
  assert.equal(split.collectedLitres, 100);
  assert.equal(split.treatedLitres, 90);
  assert.equal(split.reusedLitres, 76.5);
});

test('calculates student Green Impact metrics and Eco Tier progression', () => {
  const metrics = calculateStudentGreenMetrics({
    storedEcoPoints: 25,
    orders: [
      { status: 'PICKED_UP', mode: 'PRE_ORDER', items: [{ qty: 2 }] },
      { status: 'PICKED_UP', mode: 'PRE_ORDER', items: [{ qty: 1 }] },
      { status: 'PICKED_UP', mode: 'INSTANT', items: [{ qty: 1 }] },
      { status: 'CANCELLED', mode: 'PRE_ORDER', items: [{ qty: 3 }] },
    ],
  });

  assert.equal(metrics.preOrdersCompleted, 2);
  assert.equal(metrics.instantCompleted, 1);
  assert.equal(metrics.totalMealsServed, 4);
  assert.equal(metrics.ecoPoints, 25);
  assert.equal(metrics.estimatedFoodSavedKg, 0.24);
  assert.equal(metrics.estimatedCo2SavedKg, 0.6);

  const tier = getEcoTierLabel(metrics.ecoPoints);
  assert.equal(tier.tier, 'Green Sprout');
  assert.equal(tier.nextThreshold, 30);
});
