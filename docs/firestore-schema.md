# Mealo — Firestore Schema, Formulas & Indexes

## 1. Core Design Principles

1. **PII Isolation**: User roles and display metadata live in `users/{uid}`, while sensitive PII (`email`, `phone`, `collegeId`, `fcmTokens`) is strictly isolated in `users/{uid}/private/profile`.
2. **Forward-Only Menu & Slot Control**: Menu items and time slots are **never auto-hidden or auto-closed**. `slotCapacity` is a reference counter with alerts at **80%** (`WARNING_80`) and **100%** (`FULL_100`). Only Staff/Admin manually change `availabilityStatus` or slot `status`.
3. **Immutable Orders**: Once placed, an order's `items`, `totalAmount`, `mode`, `slotId`, `tokenNumber`, and `qrToken` cannot be edited or deleted. Only forward status transitions (`PLACED -> ACCEPTED -> PREPARING -> READY -> PICKED_UP`, or `CANCELLED` / `EXPIRED`) and the 30-second Staff Undo (`previousStatus` within `undoDeadlineAt`) are permitted.
4. **Complete Auditability**: Every state mutation (order status change, undo, item availability toggle, slot open/close, staff invite creation, waste log entry) writes an immutable entry to `audit_logs`.

---

## 2. Core Business Logic Formulas

### A. Kitchen Start Time (Pre-Order)
For each ordered line item in a pre-order targeting `slotStart`:
```ts
const batchesRequired = Math.ceil(qty / batchSize);
const prepDurationMinutes = batchesRequired * batchTimeMinutes + bufferMinutes;
const kitchenStartTime = new Date(slotStart.getTime() - prepDurationMinutes * 60_000);
```
The order's `kitchenStartTime` is the earliest `kitchenStartTime` across all its line items so the kitchen begins on time for the slowest batch item.

### B. Instant Order ETA Range
```ts
// queueWaitMinutes = sum of remaining prep estimates for active PLACED/ACCEPTED/PREPARING orders ahead in queue
// ownPrepTimeMinutes = max(ceil(item.qty / item.batchSize) * item.batchTimeMinutes + item.bufferMinutes)
const baseEta = queueWaitMinutes + ownPrepTimeMinutes;
const etaMinMinutes = Math.max(2, Math.floor(baseEta * 0.85));
const etaMaxMinutes = Math.ceil(baseEta * 1.15) + 2; // e.g., "10-14 min"
```

### C. 10-Minute Slot Capacity & 20% Walk-In Reserve
```ts
const walkInReserveCount = Math.ceil(totalCapacity * 0.20);
const onlineCapacity = totalCapacity - walkInReserveCount;
const utilizationRatio = bookedCount / Math.max(1, onlineCapacity);
const alertLevel =
  utilizationRatio >= 1.0 ? 'FULL_100' :
  utilizationRatio >= 0.8 ? 'WARNING_80' :
  'NORMAL';
// NOTE: alertLevel NEVER blocks orders or sets status = 'CLOSED'. Staff decides manually.
```

### D. 20-Minute Ready Expiry & 30-Second Staff Undo
- When Staff marks an order `READY`: `readyAt = serverTimestamp()`, `expiresAt = now + 20 minutes`.
- A scheduled Cloud Function marks any `READY` order past `expiresAt` as `EXPIRED` and sends a notification.
- On every Staff status transition (`PLACED->ACCEPTED`, `ACCEPTED->PREPARING`, `PREPARING->READY`, `READY->PICKED_UP`), Firestore stores `previousStatus` and `undoDeadlineAt = now + 30 seconds`. Staff can revert to `previousStatus` strictly while `request.time <= undoDeadlineAt`.

---

## 3. Firestore Collections & TypeScript Schemas

### `users/{uid}`
Public/role summary document (no PII).
```ts
export type UserRole = 'student' | 'staff' | 'collector' | 'admin';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING';

export interface UserDoc {
  uid: string;
  role: UserRole;
  displayName: string;
  status: AccountStatus;
  preferredLang: 'en' | 'hi';
  staffCode?: string;        // Set only for staff
  collectorCode?: string;    // Set only for collector
  department?: string;       // e.g. "Main Kitchen", "Eco Wing"
  avatarUrl?: string;
  ecoPoints?: number;        // Updated server-side only
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### `users/{uid}/private/profile`
Strictly isolated PII document (readable only by owner or Admin).
```ts
export interface UserPrivateProfileDoc {
  uid: string;
  email: string;
  collegeId?: string;        // Required for student self-registration
  phone?: string;
  fcmTokens: string[];       // Bounded max 10 device push tokens
  updatedAt: Timestamp;
}
```

### `staff_invites/{inviteId}`
Pre-provisioned Staff IDs and Eco Collector IDs created exclusively by Admin.
```ts
export interface StaffInviteDoc {
  id: string;
  code: string;              // e.g. "STF-104" or "ECO-012"
  role: 'staff' | 'collector';
  email: string;
  fullName: string;
  department: string;
  status: 'PENDING' | 'CLAIMED' | 'REVOKED';
  createdBy: string;         // Admin UID
  claimedByUid?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### `admins/{uid}`
Authoritative Admin lookup table (checked alongside `users/{uid}.role == 'admin'`).
```ts
export interface AdminDoc {
  uid: string;
  email: string;
  grantedBy: string;
  createdAt: Timestamp;
}
```

### `menu_items/{itemId}`
```ts
export type PrepType = 'A' | 'B' | 'C' | 'D';
// A = Ready / Pre-cooked, B = Fresh / Made-to-order, C = Batch, D = Advance pre-booking
export type AvailabilityStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'LIMITED';

export interface MenuItemDoc {
  id: string;
  name: string;
  nameHi: string;
  description?: string;
  descriptionHi?: string;
  category: 'BREAKFAST' | 'LUNCH' | 'SNACKS' | 'BEVERAGES' | 'COMBO';
  price: number;
  prepType: PrepType;
  batchSize: number;             // >= 1
  batchTimeMinutes: number;      // >= 0
  bufferMinutes: number;         // >= 0
  slotCapacity: number;          // Reference counter per 10-min slot
  cancelCutoffMinutes: number;   // Cutoff window before slotStart (or after order)
  preBookingRequired: boolean;
  availabilityStatus: AvailabilityStatus;
  limitedQtyRemaining?: number;
  isVeg: boolean;
  imageUrl?: string;
  calories?: number;
  allergens?: string[];          // Max 10 tags
  createdAt: Timestamp;
  updatedAt: Timestamp;
  updatedBy: string;
}
```

### `time_slots/{slotId}`
10-minute interval slots (e.g., `2026-12-09_1200`).
```ts
export interface TimeSlotDoc {
  id: string;                    // YYYY-MM-DD_HHmm
  date: string;                  // YYYY-MM-DD
  startTime: string;             // "12:00"
  endTime: string;               // "12:10"
  startTimestamp: Timestamp;
  endTimestamp: Timestamp;
  totalCapacity: number;
  walkInReserveCount: number;    // 20% reserved for walk-ins
  onlineCapacity: number;        // 80% online reference capacity
  bookedCount: number;
  walkInCount: number;
  status: 'OPEN' | 'CLOSED';     // Controlled manually by Staff/Admin ONLY
  alertLevel: 'NORMAL' | 'WARNING_80' | 'FULL_100';
  updatedAt: Timestamp;
  updatedBy: string;
}
```

### `orders/{orderId}`
Immutable order payload; only `status` and status-lifecycle timestamps change.
```ts
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'PICKED_UP'
  | 'CANCELLED'
  | 'EXPIRED';

export interface OrderItemSnapshot {
  itemId: string;
  name: string;
  qty: number;
  unitPrice: number;
  prepType: PrepType;
  batchSize: number;
  batchTimeMinutes: number;
  bufferMinutes: number;
}

export interface OrderDoc {
  id: string;
  userId: string;
  studentName: string;
  tokenNumber: string;           // Human-readable counter token e.g. "ML-1042"
  qrToken: string;               // Signed verification payload for html5-qrcode
  mode: 'INSTANT' | 'PRE_ORDER';
  items: OrderItemSnapshot[];    // Max 20 items; immutable after creation
  totalAmount: number;
  status: OrderStatus;

  // Scheduling & ETA
  slotId?: string;
  slotStartTime?: Timestamp;
  slotEndTime?: Timestamp;
  kitchenStartTime?: Timestamp;
  etaMinMinutes?: number;
  etaMaxMinutes?: number;

  // Lifecycle Timestamps
  createdAt: Timestamp;
  updatedAt: Timestamp;
  acceptedAt?: Timestamp;
  preparingAt?: Timestamp;
  readyAt?: Timestamp;
  pickedUpAt?: Timestamp;
  expiresAt?: Timestamp;         // readyAt + 20 minutes
  cancelledAt?: Timestamp;
  expiredAt?: Timestamp;

  // 30-Second Staff Undo & Cancellation Metadata
  previousStatus?: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'READY';
  undoDeadlineAt?: Timestamp;    // lastStatusChange + 30 seconds
  lastStatusChangedBy?: string;
  cancelledBy?: string;
  cancelReason?: string;
}
```

### `notifications/{notificationId}`
Created automatically by Cloud Functions on every order status change; Student reads own, Admin reads all.
```ts
export interface NotificationDoc {
  id: string;
  userId: string;                // Target student UID
  orderId: string;
  tokenNumber: string;
  status: OrderStatus;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  isRead: boolean;
  readAt?: Timestamp;
  createdAt: Timestamp;
}
```

### `waste_logs/{wasteLogId}`
Logged by Eco Collector (`collector`) or Admin.
```ts
export interface WasteLogDoc {
  id: string;
  date: string;                  // YYYY-MM-DD
  slotId?: string;
  mealPeriod: 'BREAKFAST' | 'LUNCH' | 'SNACKS' | 'DINNER';
  category: 'PREP_WASTE' | 'PLATE_WASTE' | 'SURPLUS_DONATED' | 'PACKAGING';
  weightKg: number;
  co2SavedKg: number;
  notes?: string;
  loggedBy: string;              // Collector or Admin UID
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### `daily_eco_summaries/{dateId}`
Server-aggregated daily eco metrics for Recharts visualizations (`dateId = YYYY-MM-DD`).
```ts
export interface DailyEcoSummaryDoc {
  date: string;
  totalWasteKg: number;
  surplusDonatedKg: number;
  co2SavedKg: number;
  totalOrdersCompleted: number;
  zeroWasteBonusCount: number;
  updatedAt: Timestamp;
}
```

### `audit_logs/{logId}`
Append-only, immutable audit trail for every system action.
```ts
export interface AuditLogDoc {
  id: string;
  actorId: string;
  actorRole: UserRole | 'system';
  action:
    | 'ORDER_PLACED'
    | 'ORDER_STATUS_CHANGED'
    | 'ORDER_STATUS_UNDONE'
    | 'ORDER_CANCELLED'
    | 'ORDER_EXPIRED'
    | 'ITEM_CREATED'
    | 'ITEM_UPDATED'
    | 'ITEM_AVAILABILITY_CHANGED'
    | 'SLOT_OPENED_CLOSED'
    | 'WALKIN_RECORDED'
    | 'STAFF_INVITE_CREATED'
    | 'STAFF_INVITE_CLAIMED'
    | 'USER_STATUS_CHANGED'
    | 'WASTE_LOGGED';
  targetCollection: string;
  targetId: string;
  summary: string;
  beforeStatus?: string;
  afterStatus?: string;
  createdAt: Timestamp;
}
```

### `canteen_settings/{settingId}`
Global rules configuration (`settingId = "default"`).
```ts
export interface CanteenSettingsDoc {
  id: string;
  slotIntervalMinutes: number;   // 10
  walkInReservePercent: number;  // 20
  readyExpiryMinutes: number;    // 20
  staffUndoSeconds: number;      // 30
  alertThreshold80: number;      // 0.8
  alertThreshold100: number;     // 1.0
  updatedBy: string;
  updatedAt: Timestamp;
}
```
