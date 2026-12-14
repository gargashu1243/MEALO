import { calculateKitchenStartTimeMs } from '@/lib/domain/scheduling';
import type {
  CancelCutoffMode,
  OrderDoc,
  OrderItemSnapshot,
  OrderMode,
  OrderStatus,
  PrepType,
} from '@/types/firestore';

export const INSTANT_CANCEL_GRACE_MINUTES = 2;
export const READY_EXPIRY_MINUTES = 20;

export interface PerItemCancellationDeadline {
  itemId: string;
  name: string;
  qty: number;
  itemKitchenStartMs: number;
  itemCancelBufferMinutes: number;
  deadlineMs: number;
  isPastDeadline: boolean;
}

export interface OrderCancellationEvaluation {
  mode: OrderMode;
  status: OrderStatus;
  canSelfCancel: boolean;
  requiresAdminApproval: boolean;
  isTerminal: boolean;
  effectiveDeadlineMs: number | null;
  perItemDeadlines: PerItemCancellationDeadline[];
  blockingReason: string | null;
  policySummary: string;
}

export interface OrderExpiryEvaluation {
  isReady: boolean;
  isExpiredDue: boolean;
  expiresAtMs: number | null;
  remainingMs: number;
}

export function resolveItemCancelBufferMinutes(item: {
  prepType: PrepType;
  cancelCutoffMinutes?: number;
  cancelCutoffMode?: CancelCutoffMode;
}): number {
  if (item.cancelCutoffMode === 'instant') {
    return 0;
  }
  if (typeof item.cancelCutoffMinutes === 'number' && item.cancelCutoffMinutes >= 0) {
    return Math.floor(item.cancelCutoffMinutes);
  }
  switch (item.prepType) {
    case 'A':
      return 0;
    case 'B':
      return 20;
    case 'C':
      return 30;
    case 'D':
      return 120;
  }
}

export function computePerItemDeadlines(
  order: Pick<
    OrderDoc,
    | 'mode'
    | 'items'
    | 'createdAt'
    | 'neededByTime'
    | 'slotStartTime'
    | 'kitchenStartTime'
    | 'readyByTime'
    | 'delayMinutes'
  >,
  nowMs: number
): PerItemCancellationDeadline[] {
  const createdMs = order.createdAt?.toMillis?.() ?? nowMs;

  if (order.mode === 'INSTANT') {
    const instantDeadlineMs = createdMs + INSTANT_CANCEL_GRACE_MINUTES * 60_000;
    return order.items.map((item: OrderItemSnapshot) => ({
      itemId: item.itemId,
      name: item.name,
      qty: item.qty,
      itemKitchenStartMs: createdMs,
      itemCancelBufferMinutes: INSTANT_CANCEL_GRACE_MINUTES,
      deadlineMs: instantDeadlineMs,
      isPastDeadline: nowMs > instantDeadlineMs,
    }));
  }

  const targetMs =
    order.neededByTime?.toMillis?.() ??
    order.slotStartTime?.toMillis?.() ??
    order.readyByTime?.toMillis?.() ??
    createdMs + 30 * 60_000;

  return order.items.map((item: OrderItemSnapshot) => {
    const itemKitchenStartMs = calculateKitchenStartTimeMs({
      slotStartMs: targetMs,
      qty: item.qty,
      batchSize: Math.max(1, item.batchSize || 1),
      batchTimeMinutes: Math.max(0, item.batchTimeMinutes || 5),
      bufferMinutes: Math.max(0, item.bufferMinutes || 2),
    });
    const cancelBuffer = resolveItemCancelBufferMinutes(item);
    const deadlineMs = itemKitchenStartMs - cancelBuffer * 60_000;
    return {
      itemId: item.itemId,
      name: item.name,
      qty: item.qty,
      itemKitchenStartMs,
      itemCancelBufferMinutes: cancelBuffer,
      deadlineMs,
      isPastDeadline: nowMs > deadlineMs,
    };
  });
}

export function evaluateOrderCancellation(
  order: Pick<
    OrderDoc,
    | 'mode'
    | 'status'
    | 'advanceApprovalStatus'
    | 'items'
    | 'createdAt'
    | 'neededByTime'
    | 'slotStartTime'
    | 'kitchenStartTime'
    | 'readyByTime'
    | 'delayMinutes'
  >,
  nowMs: number = Date.now()
): OrderCancellationEvaluation {
  const perItemDeadlines = computePerItemDeadlines(order, nowMs);
  const earliestDeadlineMs =
    perItemDeadlines.length > 0
      ? Math.min(...perItemDeadlines.map((d) => d.deadlineMs))
      : null;

  if (
    order.status === 'CANCELLED' ||
    order.status === 'EXPIRED' ||
    order.status === 'PICKED_UP'
  ) {
    return {
      mode: order.mode,
      status: order.status,
      canSelfCancel: false,
      requiresAdminApproval: false,
      isTerminal: true,
      effectiveDeadlineMs: earliestDeadlineMs,
      perItemDeadlines,
      blockingReason: `Order is already ${order.status}.`,
      policySummary: `Final state (${order.status}).`,
    };
  }

  // Once Staff taps PREPARING (or READY), self-cancellation requires Admin approval
  if (order.status === 'PREPARING' || order.status === 'READY') {
    return {
      mode: order.mode,
      status: order.status,
      canSelfCancel: false,
      requiresAdminApproval: true,
      isTerminal: false,
      effectiveDeadlineMs: earliestDeadlineMs,
      perItemDeadlines,
      blockingReason:
        'Kitchen has already started preparing this order. Self-cancellation is locked; submit an Admin approval request.',
      policySummary:
        'After PREPARING begins, cancellation requires an Admin approval request.',
    };
  }

  // Status is PLACED or ACCEPTED
  if (order.mode === 'INSTANT') {
    const pastGrace =
      earliestDeadlineMs !== null ? nowMs > earliestDeadlineMs : true;
    if (pastGrace) {
      return {
        mode: order.mode,
        status: order.status,
        canSelfCancel: false,
        requiresAdminApproval: true,
        isTerminal: false,
        effectiveDeadlineMs: earliestDeadlineMs,
        perItemDeadlines,
        blockingReason:
          '2-minute instant order grace period has passed. Request Admin approval to cancel.',
        policySummary:
          'Instant orders allow free self-cancellation within 2 minutes if Staff has not tapped Preparing.',
      };
    }

    return {
      mode: order.mode,
      status: order.status,
      canSelfCancel: true,
      requiresAdminApproval: false,
      isTerminal: false,
      effectiveDeadlineMs: earliestDeadlineMs,
      perItemDeadlines,
      blockingReason: null,
      policySummary:
        'Within 2-minute grace window (before Preparing). Instant wallet refund applies on cancel.',
    };
  }

  // ADVANCE (or historical PRE_ORDER) while PLACED or ACCEPTED
  if (
    order.mode === 'ADVANCE' &&
    order.advanceApprovalStatus === 'PENDING_APPROVAL'
  ) {
    return {
      mode: order.mode,
      status: order.status,
      canSelfCancel: true,
      requiresAdminApproval: false,
      isTerminal: false,
      effectiveDeadlineMs: earliestDeadlineMs,
      perItemDeadlines,
      blockingReason: null,
      policySummary:
        'Advance order is awaiting Staff/Admin approval. You may self-cancel anytime before approval & prep.',
    };
  }

  // Approved ADVANCE or historical PRE_ORDER: allowed anytime before Staff taps Preparing (unless past item cutoff)
  const pastItemDeadline =
    earliestDeadlineMs !== null ? nowMs > earliestDeadlineMs : false;

  if (order.mode === 'PRE_ORDER' && pastItemDeadline) {
    return {
      mode: order.mode,
      status: order.status,
      canSelfCancel: false,
      requiresAdminApproval: true,
      isTerminal: false,
      effectiveDeadlineMs: earliestDeadlineMs,
      perItemDeadlines,
      blockingReason:
        'Cancellation cutoff has passed. Submit an Admin approval request.',
      policySummary:
        'Historical pre-order cancellation cutoff elapsed.',
    };
  }

  return {
    mode: order.mode,
    status: order.status,
    canSelfCancel: true,
    requiresAdminApproval: false,
    isTerminal: false,
    effectiveDeadlineMs: earliestDeadlineMs,
    perItemDeadlines,
    blockingReason: null,
    policySummary:
      'Eligible for instant self-cancellation & wallet refund until kitchen taps Preparing.',
  };
}

export function getOrderExpiryStatus(
  order: Pick<OrderDoc, 'status' | 'expiresAt' | 'readyAt' | 'updatedAt'>,
  nowMs: number = Date.now()
): OrderExpiryEvaluation {
  if (order.status !== 'READY') {
    return {
      isReady: false,
      isExpiredDue: false,
      expiresAtMs: null,
      remainingMs: 0,
    };
  }

  const expiresAtMs =
    order.expiresAt?.toMillis?.() ??
    (order.readyAt?.toMillis?.() ?? order.updatedAt?.toMillis?.() ?? nowMs) +
      READY_EXPIRY_MINUTES * 60_000;

  return {
    isReady: true,
    isExpiredDue: nowMs >= expiresAtMs,
    expiresAtMs,
    remainingMs: Math.max(0, expiresAtMs - nowMs),
  };
}

export function roundCurrency(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function calculateRefundAmount(
  totalAmount: number,
  refundPercent: number = 100
): number {
  const clampedPct = Math.max(0, Math.min(100, Number(refundPercent) || 0));
  return roundCurrency(Math.max(0, totalAmount) * (clampedPct / 100));
}
