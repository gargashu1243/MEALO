import type {
  AvailabilityStatus,
  CancelCutoffMode,
  CapacityMode,
  MenuCategory,
  MenuItemDoc,
  PreBookingType,
  PrepType,
  SlotItemAvailability,
} from '@/types/firestore';
import { MENU_CATEGORIES } from '@/types/firestore';

export const CAMPUS_INTERVAL_SLOTS = [
  '09:30-09:40',
  '10:30-10:40',
  '11:00-11:10',
  '12:30-12:40',
  '13:00-13:10',
  '13:30-13:40',
  '16:00-16:10',
  '17:00-17:10',
] as const;

export interface EffectiveItemAvailability {
  status: AvailabilityStatus;
  limitedQtyRemaining?: number;
  isSlotOverride: boolean;
}

export interface MenuFilterState {
  category: 'All' | MenuCategory;
  searchQuery: string;
  vegOnly: boolean;
  availableNowOnly: boolean;
  preBookRecommendedOnly: boolean;
  slotKey?: string | null;
}

export interface MenuItemFormInput {
  id?: string;
  name: string;
  nameHi: string;
  description?: string;
  descriptionHi?: string;
  category: MenuCategory;
  price: number;
  prepType: PrepType;
  preBookingType: PreBookingType;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
  slotCapacity: number;
  capacityMode: CapacityMode;
  dailyLimit?: number;
  cancelCutoffMinutes: number;
  cancelCutoffMode: CancelCutoffMode;
  availabilityStatus: AvailabilityStatus;
  limitedQtyRemaining?: number;
  isVeg: boolean;
  featured?: boolean;
  imageKeyword: string;
  imageUrl: string;
  calories?: number;
}

export function slugifyMenuItemId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
  return `item-${slug || 'dish'}`;
}

export function getPrepTypeBadgeLabel(
  prepType: PrepType,
  lang: 'en' | 'hi' = 'en'
): string {
  if (lang === 'hi') {
    switch (prepType) {
      case 'A':
        return 'तुरंत';
      case 'B':
        return 'ताज़ा';
      case 'C':
        return 'बैच';
      case 'D':
        return 'अग्रिम';
    }
  }
  switch (prepType) {
    case 'A':
      return 'Instant';
    case 'B':
      return 'Fresh';
    case 'C':
      return 'Batch';
    case 'D':
      return 'Advance';
  }
}

export function getPrepTypeDescription(prepType: PrepType): string {
  switch (prepType) {
    case 'A':
      return 'Type A · Ready item';
    case 'B':
      return 'Type B · Fresh to order';
    case 'C':
      return 'Type C · Batch prepared';
    case 'D':
      return 'Type D · Advance booking only';
  }
}

export function getPreBookingLabel(
  preBookingType: PreBookingType,
  lang: 'en' | 'hi' = 'en'
): string {
  if (lang === 'hi') {
    switch (preBookingType) {
      case 'no':
        return 'तुरंत काउंटर आइटम';
      case 'optional':
        return 'ताज़ा ऑर्डर पर तैयार';
      case 'recommended':
        return 'लोकप्रिय · जल्दी ऑर्डर करें';
      case 'required':
        return 'केवल अग्रिम (Advance) ऑर्डर';
    }
  }
  switch (preBookingType) {
    case 'no':
      return 'Instant counter item';
    case 'optional':
      return 'Made fresh to order';
    case 'recommended':
      return 'Popular · Order early';
    case 'required':
      return 'Advance booking only';
  }
}

export function getCategoryLabel(
  category: MenuCategory,
  lang: 'en' | 'hi' = 'en'
): string {
  if (lang === 'en') return category;
  switch (category) {
    case 'South Indian':
      return 'दक्षिण भारतीय';
    case 'Breakfast':
      return 'नाश्ता';
    case 'Punjabi':
      return 'पंजाबी';
    case 'Street Food':
      return 'स्ट्रीट फूड';
    case 'Meals':
      return 'भोजन / थाली';
    case 'Snacks':
      return 'स्नैक्स';
    case 'Beverages':
      return 'पेय पदार्थ';
    case 'Instant':
      return 'इंस्टेंट';
  }
}

export function getEffectiveItemAvailability(
  item: Pick<MenuItemDoc, 'availabilityStatus' | 'limitedQtyRemaining' | 'slotAvailability'>,
  slotKey?: string | null
): EffectiveItemAvailability {
  if (slotKey && item.slotAvailability && item.slotAvailability[slotKey]) {
    const slotOverride: SlotItemAvailability = item.slotAvailability[slotKey];
    return {
      status: slotOverride.status,
      limitedQtyRemaining: slotOverride.limitedQtyRemaining,
      isSlotOverride: true,
    };
  }

  return {
    status: item.availabilityStatus,
    limitedQtyRemaining: item.limitedQtyRemaining,
    isSlotOverride: false,
  };
}

export function filterMenuItems(
  items: MenuItemDoc[],
  filters: MenuFilterState
): MenuItemDoc[] {
  const q = filters.searchQuery.trim().toLowerCase();

  return items.filter((item) => {
    if (filters.category !== 'All' && item.category !== filters.category) {
      return false;
    }

    if (filters.vegOnly && !item.isVeg) {
      return false;
    }

    const effective = getEffectiveItemAvailability(item, filters.slotKey);

    // Never hide UNAVAILABLE items unless the student explicitly turns on "Available now"
    if (filters.availableNowOnly && effective.status === 'UNAVAILABLE') {
      return false;
    }

    if (
      filters.preBookRecommendedOnly &&
      item.preBookingType !== 'recommended' &&
      item.preBookingType !== 'required'
    ) {
      return false;
    }

    if (q) {
      const haystacks = [
        item.name,
        item.nameHi,
        item.category,
        item.imageKeyword,
        item.description ?? '',
      ];
      const matches = haystacks.some((text) => text.toLowerCase().includes(q));
      if (!matches) return false;
    }

    return true;
  });
}

export function sortMenuItems(items: MenuItemDoc[]): MenuItemDoc[] {
  const categoryOrder = new Map<MenuCategory, number>(
    MENU_CATEGORIES.map((cat, idx) => [cat, idx])
  );
  return [...items].sort((a, b) => {
    const orderA = categoryOrder.get(a.category) ?? 99;
    const orderB = categoryOrder.get(b.category) ?? 99;
    if (orderA !== orderB) return orderA - orderB;
    return a.name.localeCompare(b.name);
  });
}

export function formatCapacityDisplay(
  item: Pick<MenuItemDoc, 'capacityMode' | 'slotCapacity' | 'dailyLimit' | 'batchSize'>
): string {
  if (item.capacityMode === 'stock') return 'Stock tracked';
  if (item.capacityMode === 'dailyLimit') {
    return `Daily limit ${item.dailyLimit ?? item.slotCapacity}`;
  }
  return `Batch of ${item.batchSize ?? item.slotCapacity}`;
}

export function formatCutoffDisplay(
  item: Pick<MenuItemDoc, 'cancelCutoffMode' | 'cancelCutoffMinutes'>
): string {
  if (item.cancelCutoffMode === 'instant') return 'Instant';
  return `${item.cancelCutoffMinutes} min cutoff`;
}

export function validateMenuItemInput(input: MenuItemFormInput): {
  valid: boolean;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};

  if (!input.name || input.name.trim().length < 2 || input.name.trim().length > 100) {
    errors.name = 'Item name must be 2 to 100 characters.';
  }
  if (!input.nameHi || input.nameHi.trim().length < 2 || input.nameHi.trim().length > 120) {
    errors.nameHi = 'Hindi name must be 2 to 120 characters.';
  }
  if (!MENU_CATEGORIES.includes(input.category)) {
    errors.category = 'Select a valid menu category.';
  }
  if (!Number.isFinite(input.price) || input.price < 0 || input.price > 10000) {
    errors.price = 'Price must be between 0 and 10000 INR.';
  }
  if (!['A', 'B', 'C', 'D'].includes(input.prepType)) {
    errors.prepType = 'Select prep type A, B, C, or D.';
  }
  if (!['no', 'optional', 'recommended', 'required'].includes(input.preBookingType)) {
    errors.preBookingType = 'Select a valid pre-booking setting.';
  }
  if (!Number.isInteger(input.batchSize) || input.batchSize < 1 || input.batchSize > 500) {
    errors.batchSize = 'Batch size must be an integer between 1 and 500.';
  }
  if (
    !Number.isInteger(input.batchTimeMinutes) ||
    input.batchTimeMinutes < 0 ||
    input.batchTimeMinutes > 240
  ) {
    errors.batchTimeMinutes = 'Batch time must be between 0 and 240 minutes.';
  }
  if (
    !Number.isInteger(input.bufferMinutes) ||
    input.bufferMinutes < 0 ||
    input.bufferMinutes > 120
  ) {
    errors.bufferMinutes = 'Buffer must be between 0 and 120 minutes.';
  }
  if (
    !Number.isInteger(input.slotCapacity) ||
    input.slotCapacity < 1 ||
    input.slotCapacity > 2000
  ) {
    errors.slotCapacity = 'Slot capacity must be between 1 and 2000.';
  }
  if (input.capacityMode === 'dailyLimit') {
    if (
      input.dailyLimit === undefined ||
      !Number.isInteger(input.dailyLimit) ||
      input.dailyLimit < 1 ||
      input.dailyLimit > 5000
    ) {
      errors.dailyLimit = 'Daily limit must be between 1 and 5000.';
    }
  }
  if (
    !Number.isInteger(input.cancelCutoffMinutes) ||
    input.cancelCutoffMinutes < 0 ||
    input.cancelCutoffMinutes > 1440
  ) {
    errors.cancelCutoffMinutes = 'Cancel cutoff must be between 0 and 1440 minutes.';
  }
  if (input.availabilityStatus === 'LIMITED') {
    if (
      input.limitedQtyRemaining === undefined ||
      !Number.isInteger(input.limitedQtyRemaining) ||
      input.limitedQtyRemaining < 0 ||
      input.limitedQtyRemaining > 2000
    ) {
      errors.limitedQtyRemaining = 'Enter remaining stock quantity (0 to 2000).';
    }
  }
  if (!input.imageKeyword || input.imageKeyword.trim().length < 1 || input.imageKeyword.trim().length > 120) {
    errors.imageKeyword = 'Image keyword is required (max 120 chars).';
  }
  if (input.imageUrl && input.imageUrl.trim().length > 500) {
    errors.imageUrl = 'Image URL cannot exceed 500 characters.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function buildMenuAuditSummaryString(
  snapshot: Record<string, unknown>
): string {
  const raw = JSON.stringify(snapshot);
  if (raw.length <= 390) return raw;
  return `${raw.slice(0, 387)}...`;
}
