import {
  MENU_ITEMS,
  getFallbackMenuItems,
  toMenuSeedRecord,
  type MenuSeedRecord,
} from '../../../data/menu';

export type { MenuSeedRecord };

export const MENU_SEED_ITEMS: MenuSeedRecord[] =
  MENU_ITEMS.map(toMenuSeedRecord);

export const FALLBACK_MENU_ITEMS = getFallbackMenuItems();
