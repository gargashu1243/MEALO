# Mealo — Security Specification & Payload-First TDD

## 1. Core Data Invariants
1. **No Self-Promotion**: A user self-registering on `users/{uid}` and `students/{uid}` MUST have `role == 'student'`, `status == 'ACTIVE'`, `ecoPoints == 0`, and `uid == request.auth.uid`. Only verified Admin (`gargashu148@gmail.com` or `admins/{uid}`) may create `staff/{uid}` or `collectors/{uid}` accounts or elevate roles.
2. **PII Isolation**: `email`, `collegeId`, `phone`, and `fcmTokens` live in `students/{uid}`, `staff/{uid}`, `collectors/{uid}`, and `users/{uid}/private/profile`, readable strictly by the document owner (`uid`) or an `admin`. `users/{uid}` contains non-PII role/status/shift metadata only.
3. **Instant Block Enforcement**: Setting `status == 'BLOCKED'` on `users/{uid}` (and matching role collection doc) immediately fails `isActiveUser()`, revoking all student/staff/collector Firestore permissions synchronously.
4. **Order Immutability**: After creation (`status == 'PLACED'`), an order's `items`, `totalAmount`, `userId`, `mode`, `slotId`, `tokenNumber`, `qrToken`, and `createdAt` can NEVER be modified or deleted.
5. **Forward-Only Order Lifecycle + Strict 30s Staff Undo**:
   - Forward steps: `PLACED -> ACCEPTED -> PREPARING -> READY -> PICKED_UP`.
   - Cancellation: `PLACED -> CANCELLED` (student before cutoff or staff/admin), `ACCEPTED -> CANCELLED` (staff/admin).
   - Expiration: `READY -> EXPIRED` (server/admin after 20 min).
   - Undo: Staff may revert `status` to `previousStatus` ONLY if `request.time <= undoDeadlineAt` (max 30s from last change) and `isValidForwardTransition(incoming().status, existing().status)`.
6. **No Blanket List Scraping**: Every `allow list` rule evaluates `resource.data` against the caller's `uid` or verified role (`isAdmin()`, `isStaff()`, `isCollector()`).
7. **Forward-Only Menu & Slot Safety**: `menu_items` and `time_slots` can NEVER be deleted from clients. Staff can only toggle `availabilityStatus`/`limitedQtyRemaining` on `menu_items` and `status`/`walkInCount`/`alertLevel` on `time_slots`—never prices, prep definitions, or past orders.
8. **Immutable Audit Trail**: `audit_logs` is append-only (`allow update, delete: if false`).

---

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Privilege Escalation on Registration**: Student creates `users/{uid}` with `{ role: 'admin', status: 'ACTIVE' }`.
   - *Expected*: `PERMISSION_DENIED` (self-registration strictly enforces `role == 'student'`).
2. **Role Tampering via Profile Update**: Student updates `users/{uid}` with `{ role: 'staff', ecoPoints: 99999 }`.
   - *Expected*: `PERMISSION_DENIED` (Tier 2 owner update only permits `displayName`, `preferredLang`, `avatarUrl`, `updatedAt`).
3. **PII Scraping**: Authenticated student reads `users/{otherUid}/private/profile`.
   - *Expected*: `PERMISSION_DENIED` (only `isOwner(userId)` or `isAdmin()`).
4. **Unverified Admin Spoof**: User with `email: 'gargashu148@gmail.com'` and `email_verified: false` attempts to create a `menu_item`.
   - *Expected*: `PERMISSION_DENIED` (`isVerifiedUser()` requires `email_verified == true`).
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
