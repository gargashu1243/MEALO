import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MENU_SEED_ITEMS } from './menuSeed';
import {
  buildMenuAuditSummaryString,
  filterMenuItems,
  getEffectiveItemAvailability,
  getPreBookingLabel,
  getPrepTypeBadgeLabel,
  slugifyMenuItemId,
  sortMenuItems,
  validateMenuItemInput,
} from './menu';
import { MENU_CATEGORIES, type MenuItemDoc } from '../../types/firestore';

function toMenuDoc(
  seed: (typeof MENU_SEED_ITEMS)[number],
  overrides?: Partial<MenuItemDoc>
): MenuItemDoc {
  return {
    ...seed,
    ...overrides,
  };
}

describe('Menu Seed Data Integrity', () => {
  it('contains all 28 vegetarian canteen items across all 8 categories', () => {
    assert.equal(MENU_SEED_ITEMS.length, 28);
    assert.ok(MENU_SEED_ITEMS.every((item) => item.isVeg === true));

    const seededCategories = new Set(MENU_SEED_ITEMS.map((i) => i.category));
    for (const cat of MENU_CATEGORIES) {
      assert.ok(seededCategories.has(cat), `Missing category: ${cat}`);
    }

    const ids = new Set(MENU_SEED_ITEMS.map((i) => i.id));
    assert.equal(ids.size, 28);
  });

  it('validates every seeded item against blueprint constraints', () => {
    for (const item of MENU_SEED_ITEMS) {
      const check = validateMenuItemInput({
        ...item,
        limitedQtyRemaining: item.limitedQtyRemaining,
      });
      assert.equal(
        check.valid,
        true,
        `Seed item ${item.name} failed validation: ${JSON.stringify(check.errors)}`
      );
    }
  });

  it('preserves exact rules for Type D advance meals and Type A ready items', () => {
    const biryani = MENU_SEED_ITEMS.find((i) => i.name === 'Veg Biryani');
    assert.ok(biryani);
    assert.equal(biryani.prepType, 'D');
    assert.equal(biryani.preBookingRequired, true);
    assert.equal(biryani.capacityMode, 'dailyLimit');
    assert.equal(biryani.dailyLimit, 60);
    assert.equal(biryani.cancelCutoffMinutes, 120);

    const paneerCombo = MENU_SEED_ITEMS.find((i) => i.name === 'Paneer Combo Meal');
    assert.ok(paneerCombo);
    assert.equal(paneerCombo.prepType, 'D');
    assert.equal(paneerCombo.dailyLimit, 40);

    const samosa = MENU_SEED_ITEMS.find((i) => i.name === 'Samosa');
    assert.ok(samosa);
    assert.equal(samosa.prepType, 'A');
    assert.equal(samosa.capacityMode, 'stock');
    assert.equal(samosa.cancelCutoffMode, 'instant');
  });
});

describe('Menu Filtering & Per-Slot Availability', () => {
  const sampleDocs: MenuItemDoc[] = MENU_SEED_ITEMS.map((item) => {
    if (item.id === 'item-samosa') {
      return toMenuDoc(item, {
        availabilityStatus: 'UNAVAILABLE',
        slotAvailability: {
          '10:30-10:40': { status: 'LIMITED', limitedQtyRemaining: 6 },
        },
      });
    }
    if (item.id === 'item-masala-dosa') {
      return toMenuDoc(item, {
        availabilityStatus: 'LIMITED',
        limitedQtyRemaining: 4,
      });
    }
    return toMenuDoc(item);
  });

  it('never hides UNAVAILABLE items unless availableNowOnly filter is enabled', () => {
    const defaultFiltered = filterMenuItems(sampleDocs, {
      category: 'All',
      searchQuery: '',
      vegOnly: true,
      availableNowOnly: false,
      preBookRecommendedOnly: false,
    });
    assert.ok(defaultFiltered.some((i) => i.id === 'item-samosa'));

    const availableOnly = filterMenuItems(sampleDocs, {
      category: 'All',
      searchQuery: '',
      vegOnly: true,
      availableNowOnly: true,
      preBookRecommendedOnly: false,
    });
    assert.ok(!availableOnly.some((i) => i.id === 'item-samosa'));
  });

  it('resolves slot-specific availability overrides cleanly', () => {
    const samosa = sampleDocs.find((i) => i.id === 'item-samosa')!;
    const globalAvail = getEffectiveItemAvailability(samosa, null);
    assert.equal(globalAvail.status, 'UNAVAILABLE');
    assert.equal(globalAvail.isSlotOverride, false);

    const slotAvail = getEffectiveItemAvailability(samosa, '10:30-10:40');
    assert.equal(slotAvail.status, 'LIMITED');
    assert.equal(slotAvail.limitedQtyRemaining, 6);
    assert.equal(slotAvail.isSlotOverride, true);
  });

  it('filters by category, search query (EN/HI), and pre-book recommended', () => {
    const mealsRecommended = filterMenuItems(sampleDocs, {
      category: 'Meals',
      searchQuery: '',
      vegOnly: true,
      availableNowOnly: false,
      preBookRecommendedOnly: true,
    });
    assert.equal(mealsRecommended.length, 5);

    const hindiMatch = filterMenuItems(sampleDocs, {
      category: 'All',
      searchQuery: 'छोले',
      vegOnly: true,
      availableNowOnly: false,
      preBookRecommendedOnly: false,
    });
    assert.equal(hindiMatch.length, 1);
    assert.equal(hindiMatch[0].name, 'Chole Bhature');
  });

  it('produces readable labels, deterministic IDs, sorted items, and bounded audit strings', () => {
    assert.equal(getPrepTypeBadgeLabel('A'), 'Instant');
    assert.equal(getPrepTypeBadgeLabel('B'), 'Fresh');
    assert.equal(getPrepTypeBadgeLabel('C'), 'Batch');
    assert.equal(getPrepTypeBadgeLabel('D'), 'Advance');

    assert.equal(getPreBookingLabel('no'), 'No pre-booking needed');
    assert.equal(getPreBookingLabel('optional'), 'Pre-book optional');
    assert.equal(getPreBookingLabel('recommended'), 'Pre-book recommended');
    assert.equal(getPreBookingLabel('required'), 'Pre-book required');

    assert.equal(
      slugifyMenuItemId('Biscuits / Packaged Snacks'),
      'item-biscuits-packaged-snacks'
    );

    const sorted = sortMenuItems(sampleDocs);
    assert.equal(sorted[0].category, 'South Indian');

    const longText = 'x'.repeat(500);
    const bounded = buildMenuAuditSummaryString({ note: longText });
    assert.ok(bounded.length <= 390);
  });
});
