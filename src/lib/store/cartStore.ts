'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { MenuItemDoc, PreBookingType, PrepType } from '@/types/firestore';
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
  limitedQtyRemaining?: number;
}

interface CartStoreState {
  items: CartItem[];
  selectedSlotKey: string | null;
  setSelectedSlotKey: (slotKey: string | null) => void;
  addItem: (item: MenuItemDoc, slotKey?: string | null) => { ok: boolean; reason?: string };
  incrementItem: (itemId: string, maxQty?: number) => { ok: boolean; reason?: string };
  decrementItem: (itemId: string) => void;
  removeItem: (itemId: string) => void;
  clearCart: () => void;
}

export function computeCartTotals(items: CartItem[]): {
  totalQty: number;
  subtotal: number;
  requiresPreBook: boolean;
} {
  return items.reduce<{
    totalQty: number;
    subtotal: number;
    requiresPreBook: boolean;
  }>(
    (acc, item) => ({
      totalQty: acc.totalQty + item.qty,
      subtotal: acc.subtotal + item.price * item.qty,
      requiresPreBook: acc.requiresPreBook || item.preBookingType === 'required',
    }),
    { totalQty: 0, subtotal: 0, requiresPreBook: false }
  );
}

export const useCartStore = create<CartStoreState>()(
  persist(
    (set, get) => ({
      items: [],
      selectedSlotKey: null,
      setSelectedSlotKey: (slotKey) => set({ selectedSlotKey: slotKey }),

      addItem: (item, slotKey) => {
        const effective = getEffectiveItemAvailability(
          item,
          slotKey ?? get().selectedSlotKey
        );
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
            items: get().items.map((c) =>
              c.itemId === item.id
                ? {
                    ...c,
                    qty: c.qty + 1,
                    limitedQtyRemaining: maxQty,
                  }
                : c
            ),
          });
          return { ok: true };
        }

        set({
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
          set({ items: get().items.filter((c) => c.itemId !== itemId) });
          return;
        }
        set({
          items: get().items.map((c) =>
            c.itemId === itemId ? { ...c, qty: c.qty - 1 } : c
          ),
        });
      },

      removeItem: (itemId) =>
        set({ items: get().items.filter((c) => c.itemId !== itemId) }),

      clearCart: () => set({ items: [] }),
    }),
    {
      name: 'mealo-cart-v1',
    }
  )
);
