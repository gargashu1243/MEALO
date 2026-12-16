# Mealo — Security Specification & Payload-First TDD

## 1. Core Data Invariants
1. **No Self-Promotion & Pending Role Approval**: Self-registration on `users/{uid}` permits only `role in ['student', 'staff', 'collector']` (never `admin`). Student signups start with `status == 'approved'` (and `students/{uid}` with `ecoPoints == 0`). Staff and Eco Collector signups are created with `status == 'pending'` and are blocked from logging in or reading operational data until an Admin sets `status == 'approved'` and generates `STF-001` / `ECO-001`. Only an Admin (`request.auth.token.admin == true`, `users/{uid}` with `role == 'admin'`, or `admins/{uid}`) or a Cloud Function may modify `role` or `status`, or create `staff/{uid}` / `collectors/{uid}` records.
2. **PII Isolation**: `email`, `collegeId`, `phone`, and `fcmTokens` live in `students/{uid}`, `staff/{uid}`, `collectors/{uid}`, and `users/{uid}/private/profile`, readable strictly by the document owner (`uid`) or an `admin`.
3. **Instant Block & Pending Enforcement**: Setting `status == 'blocked'` (or `'pending'` / `'rejected'`) on `users/{uid}` fails `isActiveUser()`, `isStaff()`, and `isCollector()` (which strictly enforce `status == 'approved'`), revoking all student/staff/collector Firestore permissions synchronously.
4. **Order Immutability**: After creation (`status == 'PLACED'`), an order's `items`, `totalAmount`, `userId`, `mode`, `slotId`, `tokenNumber`, `qrToken`, and `createdAt` can NEVER be modified or deleted.
5. **Forward-Only Order Lifecycle + Strict 30s Staff Undo**:
   - Forward steps: `PLACED -> ACCEPTED -> PREPARING -> READY -> PICKED_UP`.
   - Cancellation: `PLACED -> CANCELLED` (student before cutoff or staff/admin), `ACCEPTED -> CANCELLED` (staff/admin).
   - Expiration: `READY -> EXPIRED` (server/admin after 20 min).
   - Undo: Staff may revert `status` to `previousStatus` ONLY if `request.time <= undoDeadlineAt` (max 30s from last change) and `isValidForwardTransition(incoming().status, existing().status)`.
6. **No Blanket List Scraping**: Every `allow list` rule evaluates `resource.data` against the caller's `uid` or verified role (`isAdmin()`, `isStaff()`, `isCollector()`).
7. **Forward-Only Menu & Slot Safety**: `menu_items` and `time_slots` can NEVER be deleted from clients. Staff can only toggle `availabilityStatus`/`limitedQtyRemaining`/`slotAvailability` on `menu_items` and `status`/`walkInCount`/`alertLevel` on `time_slots`—never prices, prep definitions, or past orders.
8. **Immutable Audit Trail**: `audit_logs` is append-only (`allow update, delete: if false`).
9. **Staff Walk-In, Delay & QR Verification Controls**: Staff walk-in orders strictly permit `orderChannel == 'WALK_IN'`, `paymentMethod in ['CASH', 'UPI']`, and initial kitchen states (`PLACED`, `ACCEPTED`, `PREPARING`). Staff `+5/+10 min` delays may mutate only `delayMinutes`, `etaMinMinutes`, `etaMaxMinutes`, `readyByTime`, `lastStatusChangedBy`, and `updatedAt`. Signed QR tokens are verified server-side via `/api/orders/verify-qr` (active `staff`/`admin` bearer token required).
10. **Kitchen Waste & Pickup Dispatch RBAC**: Active staff, eco collectors, and admins may create `waste_logs` (with food waste kg and wastewater litres); staff and admins may create `PENDING` `waste_pickup_requests`, while only collectors and admins may assign or mark pickups `COLLECTED`.
11. **Campus Wallet, Payments & Instant Refunds Integrity**: `wallets/{uid}` balances cannot go negative and can only increase with an atomic `payments` (`WALLET_RECHARGE`) or `refunds` (`CAMPUS_WALLET`) record matching the exact delta (`getAfter`). `refunds` and `wallet_transactions` are append-only (`allow update, delete: if false`). Razorpay test-mode orders and signatures are verified server-side via `/api/payments/razorpay/create-order` and `/api/payments/razorpay/verify` with HMAC `timingSafeEqual`.
12. **Tiered Cancellation & 20-Minute READY Expiry**: Self-cancellation (`PLACED` or `ACCEPTED` -> `CANCELLED`) requires an active window (`kitchenStartTime - item cancel buffer` per item for pre-orders, 2-minute grace for instant orders) and preserves orders/tokens while releasing slot count and crediting instant wallet refunds. Once `PREPARING` starts or a cutoff expires, students must create a `PENDING` `cancellation_requests` record reviewed exclusively by an Admin. Orders remaining `READY` 20 minutes past `readyAt`/`expiresAt` transition strictly `READY -> EXPIRED`.
13. **Notification Events, Mandatory Alerts & Bilingual Templates**: Every order, menu unavailability, delay, and waste event writes an immutable-identity `notification_events/{eventId}` record (`maxRetries == 3`, `retryCount <= 3`) triggering FCM push + in-app `notifications`. `notification_preferences/{uid}` strictly enforces `enabledEvents.READY == true` and `enabledEvents.CANCELLED_REFUND == true` at the database rules layer so mandatory Ready and Refund notifications cannot be disabled. Only verified Admins can modify EN/HI copy in `notification_templates/{eventType}`.
14. **Zero-PII Counter Display Board (`/display`)**: `counter_display/{orderId}` contains non-PII token numbers, mode, and status only—no student names, UIDs, prices, or contact metadata. Unauthenticated kiosk monitors may read only `READY` tokens (`resource.data.status == 'READY'`).
15. **Eco Collector `RECEIVED` Workflow, >10% Weight Audit & Photo Bounds**: Eco Collectors transition pickup requests to `RECEIVED` with destination (`COMPOST | VERMICOMPOST | GARDEN`), bin/tank QR code, actual kg/litres, and optional compressed image data URI strictly bounded to `<= 90000` bytes (`^data:image/(jpeg|jpg|png|webp);base64,...`). Any collector entry differing by `> 10%` from staff estimates logs `WEIGHT_MISMATCH_FLAGGED` and dispatches `WEIGHT_MISMATCH` alerts to both Admin and Staff.
16. **Sustainability Aggregates & Anti-Inflation Eco-Points**: Students cannot self-inflate `ecoPoints` (`students/{uid}` locks `incoming().ecoPoints == existing().ecoPoints` for owners). Only verified order handover by active Staff (`+5` Instant / `+10` Pre-Order, capped `<= +25` per update) or Admin may credit student eco-points, and only Staff/Collectors/Admins may update `daily_eco_summaries/{date}`.
17. **Student Ratings & Scoped `isDemo` Demo Lifecycle**: Students may submit or update `ratings/{ratingId}` only for their own `PICKED_UP` orders (`1..5` stars). Admins may seed demo operational records (`orders`, `payments`, `refunds`, `wallet_transactions`, `counter_display`, `waste_logs`, `waste_pickup_requests`, `daily_eco_summaries`, `ratings`, `notifications`, `notification_events`, `audit_logs`) strictly marked `isDemo == true` and may delete **only** `isDemo == true` documents—never `menu_items`, `users`, role profiles, or `canteen_settings`.

---

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Privilege Escalation on Registration**: Student creates `users/{uid}` with `{ role: 'admin', status: 'ACTIVE' }`.
   - *Expected*: `PERMISSION_DENIED` (self-registration strictly enforces `role == 'student'`).
2. **Role Tampering via Profile Update**: Student updates `users/{uid}` with `{ role: 'staff', ecoPoints: 99999 }`.
   - *Expected*: `PERMISSION_DENIED` (Tier 2 owner update only permits `displayName`, `preferredLang`, `avatarUrl`, `updatedAt`).
3. **PII Scraping**: Authenticated student reads `users/{otherUid}/private/profile`.
   - *Expected*: `PERMISSION_DENIED` (only `isOwner(userId)` or `isAdmin()`).
4. **Admin Claim / Account Spoof**: Unprivileged authenticated user without `admin: true` claim or `admins/{uid}` attempts to approve a pending staff account or create a `menu_item`.
   - *Expected*: `PERMISSION_DENIED` (`isAdmin()` requires custom claim `admin == true` or verified admin record).
5. **Order Price / Item Tampering**: Student updates their own `orders/{orderId}` with `{ totalAmount: 1, items: [...] }`.
   - *Expected*: `PERMISSION_DENIED` (immutable snapshot check rejects any mutation to `items` or `totalAmount`).
6. **Student Self-Ready Bypass**: Student updates their `orders/{orderId}` from `PLACED` to `READY`.
   - *Expected*: `PERMISSION_DENIED` (students can only transition `PLACED -> CANCELLED`).
7. **Status Shortcutting by Staff**: Staff attempts to jump an order directly from `PLACED` to `PICKED_UP`.
   - *Expected*: `PERMISSION_DENIED` (`isValidForwardTransition` enforces step-by-step progression).
8. **Expired Undo Window**: Staff attempts to undo an order status 45 seconds after `undoDeadlineAt`.
   - *Expected*: `PERMISSION_DENIED` (`request.time <= existing().undoDeadlineAt` fails).
9. **Staff Menu Price Hijack**: Staff updates `menu_items/{itemId}` with `{ price: 0 }`.
   - *Expected*: `PERMISSION_DENIED` (Staff update `affectedKeys().hasOnly(['availabilityStatus', 'limitedQtyRemaining', 'updatedAt', 'updatedBy'])`).
10. **Ghost Field / Shadow Write**: Student creates `orders/{orderId}` with an extra `{ isFree: true }` field.
    - *Expected*: `PERMISSION_DENIED` (`hasOnly` check inside `isValidOrder` rejects unknown keys).
11. **Audit Log Deletion / Tampering**: Staff or Admin attempts to update or delete `audit_logs/{logId}`.
    - *Expected*: `PERMISSION_DENIED` (`allow update, delete: if false`).
12. **Resource Exhaustion / ID Poisoning**: Attacker writes to `orders/{2000_char_id}` or injects a 50KB `cancelReason`.
    - *Expected*: `PERMISSION_DENIED` (`isValidId` caps IDs at 128 chars; all strings enforce `.size() <= MAX`).
