'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CancelCutoffMode,
  MenuItemDoc,
  PreBookingType,
  PrepType,
} from '@/types/firestore';
import { getEffectiveItemAvailability } from '@/lib/domain/menu';

export interface CartItem {
  itemId: string;
  name: string;
  nameHi: string;
  price: number;
  qty: number;
  imageUrl: string;
  prepType: PrepType;
  preBookingType: PreBookingType;
  batchSize?: number;
  batchTimeMinutes?: number;
  bufferMinutes?: number;
  cancelCutoffMinutes?: number;
  cancelCutoffMode?: CancelCutoffMode;
  limitedQtyRemaining?: number;
}

interface CartStoreState {
  items: CartItem[];
  neededByIso: string | null;
  checkoutIdempotencyKey: string | null;
  activeHoldId: string | null;
  setNeededByIso: (iso: string | null) => void;
  setCheckoutIdempotencyKey: (key: string | null) => void;
  setActiveHoldId: (holdId: string | null) => void;
  addItem: (item: MenuItemDoc) => { ok: boolean; reason?: string };
  incrementItem: (itemId: string, maxQty?: number) => { ok: boolean; reason?: string };
  decrementItem: (itemId: string) => void;
  removeItem: (itemId: string) => void;
  clearCart: () => void;
}

export function computeCartTotals(items: CartItem[]): {
  totalQty: number;
  subtotal: number;
  requiresAdvanceApproval: boolean;
  requiresPreBook: boolean;
} {
  return items.reduce<{
    totalQty: number;
    subtotal: number;
    requiresAdvanceApproval: boolean;
    requiresPreBook: boolean;
  }>(
    (acc, item) => {
      const isAdvance =
        item.preBookingType === 'required' || item.prepType === 'D';
      return {
        totalQty: acc.totalQty + item.qty,
        subtotal: acc.subtotal + item.price * item.qty,
        requiresAdvanceApproval: acc.requiresAdvanceApproval || isAdvance,
        requiresPreBook: acc.requiresPreBook || isAdvance,
      };
    },
    {
      totalQty: 0,
      subtotal: 0,
      requiresAdvanceApproval: false,
      requiresPreBook: false,
    }
  );
}

export const useCartStore = create<CartStoreState>()(
  persist(
    (set, get) => ({
      items: [],
      neededByIso: null,
      checkoutIdempotencyKey: null,
      activeHoldId: null,
      setNeededByIso: (iso) =>
        set({ neededByIso: iso, checkoutIdempotencyKey: null }),
      setCheckoutIdempotencyKey: (key) => set({ checkoutIdempotencyKey: key }),
      setActiveHoldId: (holdId) => set({ activeHoldId: holdId }),

      addItem: (item) => {
        const effective = getEffectiveItemAvailability(item, null);
        if (effective.status === 'UNAVAILABLE') {
          return { ok: false, reason: 'This item is currently unavailable.' };
        }
        const existing = get().items.find((c) => c.itemId === item.id);
        const maxQty =
          effective.status === 'LIMITED'
            ? (effective.limitedQtyRemaining ?? 0)
            : undefined;

        if (maxQty !== undefined && maxQty <= 0) {
          return { ok: false, reason: 'No portions remaining right now.' };
        }

        if (existing) {
          if (maxQty !== undefined && existing.qty >= maxQty) {
            return {
              ok: false,
              reason: `Only ${maxQty} left for this dish.`,
            };
          }
          set({
            checkoutIdempotencyKey: null,
            items: get().items.map((c) =>
              c.itemId === item.id
                ? {
                    ...c,
                    qty: c.qty + 1,
                    batchSize: item.batchSize,
                    batchTimeMinutes: item.batchTimeMinutes,
                    bufferMinutes: item.bufferMinutes,
                    cancelCutoffMinutes: item.cancelCutoffMinutes,
                    cancelCutoffMode: item.cancelCutoffMode,
                    limitedQtyRemaining: maxQty,
                  }
                : c
            ),
          });
          return { ok: true };
        }

        set({
          checkoutIdempotencyKey: null,
          items: [
            ...get().items,
            {
              itemId: item.id,
              name: item.name,
              nameHi: item.nameHi,
              price: item.price,
              qty: 1,
              imageUrl: item.imageUrl,
              prepType: item.prepType,
              preBookingType: item.preBookingType,
              batchSize: item.batchSize,
              batchTimeMinutes: item.batchTimeMinutes,
              bufferMinutes: item.bufferMinutes,
              cancelCutoffMinutes: item.cancelCutoffMinutes,
              cancelCutoffMode: item.cancelCutoffMode,
              limitedQtyRemaining: maxQty,
            },
          ],
        });
        return { ok: true };
      },

      incrementItem: (itemId, maxQty) => {
        const target = get().items.find((c) => c.itemId === itemId);
        if (!target) return { ok: false };
        const cap = maxQty ?? target.limitedQtyRemaining;
        if (cap !== undefined && target.qty >= cap) {
          return { ok: false, reason: `Only ${cap} left for this dish.` };
        }
        set({
          checkoutIdempotencyKey: null,
          items: get().items.map((c) =>
            c.itemId === itemId ? { ...c, qty: c.qty + 1 } : c
          ),
        });
        return { ok: true };
      },

      decrementItem: (itemId) => {
        const target = get().items.find((c) => c.itemId === itemId);
        if (!target) return;
        if (target.qty <= 1) {
          set({
            checkoutIdempotencyKey: null,
            items: get().items.filter((c) => c.itemId !== itemId),
          });
          return;
        }
        set({
          checkoutIdempotencyKey: null,
          items: get().items.map((c) =>
            c.itemId === itemId ? { ...c, qty: c.qty - 1 } : c
          ),
        });
      },

      removeItem: (itemId) =>
        set({
          checkoutIdempotencyKey: null,
          items: get().items.filter((c) => c.itemId !== itemId),
        }),

      clearCart: () =>
        set({
          items: [],
          neededByIso: null,
          checkoutIdempotencyKey: null,
          activeHoldId: null,
        }),
    }),
    {
      name: 'mealo-cart-v1',
    }
  )
);
