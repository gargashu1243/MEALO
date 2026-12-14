'use client';

import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/lib/firebase/client';
import type { OrderDoc, PublicMetricsDoc } from '@/types/firestore';

export const PUBLIC_METRICS_DOC_ID = 'canteen';

export function subscribePublicMetrics(
  onData: (metrics: PublicMetricsDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const ref = doc(db, 'public_metrics', PUBLIC_METRICS_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      onData(snap.exists() ? (snap.data() as PublicMetricsDoc) : null);
    },
    (err) => {
      if (onError) {
        onError(err);
      }
    }
  );
}

export function computeReadyDurationMinutes(
  createdAtMs?: number | null,
  readyAtMs: number = Date.now()
): number | null {
  if (!createdAtMs || !Number.isFinite(createdAtMs) || readyAtMs <= createdAtMs) {
    return null;
  }
  const rawMinutes = (readyAtMs - createdAtMs) / 60_000;
  return Math.round(Math.max(0.5, Math.min(180, rawMinutes)) * 10) / 10;
}

export function computeOrderSummaryMetrics(orders: OrderDoc[]): {
  totalOrders: number;
  readyOrdersCount: number;
  totalReadyMinutes: number;
} {
  let readyOrdersCount = 0;
  let totalReadyMinutes = 0;

  for (const ord of orders) {
    if (ord.status === 'CANCELLED') continue;
    const createdMs = ord.createdAt?.toMillis?.();
    const readyMs = ord.readyAt?.toMillis?.();
    if (createdMs && readyMs && readyMs > createdMs) {
      const mins = computeReadyDurationMinutes(createdMs, readyMs);
      if (mins !== null) {
        readyOrdersCount += 1;
        totalReadyMinutes += mins;
      }
    } else if (
      (ord.status === 'READY' || ord.status === 'PICKED_UP' || ord.status === 'EXPIRED') &&
      typeof ord.etaMinMinutes === 'number' &&
      ord.etaMinMinutes > 0
    ) {
      readyOrdersCount += 1;
      totalReadyMinutes += Math.min(180, ord.etaMinMinutes);
    }
  }

  return {
    totalOrders: orders.length,
    readyOrdersCount,
    totalReadyMinutes: Math.round(totalReadyMinutes * 10) / 10,
  };
}

export async function reconcilePublicMetricsIfNeeded(
  orders: OrderDoc[]
): Promise<void> {
  const computed = computeOrderSummaryMetrics(orders);
  const ref = doc(db, 'public_metrics', PUBLIC_METRICS_DOC_ID);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as PublicMetricsDoc;
      if (
        existing.totalOrders === computed.totalOrders &&
        existing.readyOrdersCount === computed.readyOrdersCount &&
        Math.abs((existing.totalReadyMinutes ?? 0) - computed.totalReadyMinutes) < 0.05
      ) {
        return;
      }
    }

    await setDoc(ref, {
      id: PUBLIC_METRICS_DOC_ID,
      totalOrders: computed.totalOrders,
      readyOrdersCount: computed.readyOrdersCount,
      totalReadyMinutes: computed.totalReadyMinutes,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort aggregate sync for staff/admin sessions
  }
}
