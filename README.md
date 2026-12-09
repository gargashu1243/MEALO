# Mealo — Smart & Sustainable College Canteen Management System

Mealo is a mobile-first, responsive Progressive Web App (PWA) for college canteens featuring instant ordering with live queue-aware ETAs, 10-minute pre-order pickup slots with batch kitchen scheduling, QR-verified handovers, real-time bilingual notifications (English & Hindi), and sustainability waste-tracking analytics.

---

## Tech Stack

- **Language**: TypeScript (strict mode everywhere)
- **Framework**: Next.js 14 (App Router) + React 18
- **Styling & UI**: Tailwind CSS + shadcn/ui + Framer Motion + Lucide Icons
- **Backend & Database**: Firebase Authentication, Cloud Firestore (real-time listeners), Firebase Cloud Functions (TypeScript), Firebase Cloud Messaging (push notifications)
- **State & Data Fetching**: TanStack React Query + Zustand
- **Charts & QR**: Recharts, `qrcode.react` (token generation), `html5-qrcode` (staff handover scanner)
- **Internationalization (i18n)**: `next-intl` (English default + Hindi toggle)
- **PWA**: App Router `manifest.ts` + `@serwist/next` service worker + custom `firebase-messaging-sw.js`

---

## Design System

| Token | Hex | Usage |
| :--- | :--- | :--- |
| Primary Leaf Green | `#2F9E44` | Primary CTAs, active tabs, eco highlights |
| Accent Saffron Orange | `#FF8A3D` | Order urgency, batch alerts, hero gradient stop |
| Background Cream | `#FFF8EF` | Main light-mode canvas |
| Surface White | `#FFFFFF` | Cards, sheets, modals |
| Text Charcoal | `#1F2937` | Primary typography |
| Muted Slate | `#6B7280` | Secondary labels & metadata |
| Semantic States | `#22C55E` / `#F59E0B` / `#EF4444` / `#3B82F6` | Success / Warning / Danger / Info |
| Typography | `Poppins` (Headings) · `Inter` (Body) | Rounded-2xl cards, soft shadows, skeleton loaders |

---

## Roles & Routes

| Role | Route | Provisioning | Core Responsibilities |
| :--- | :--- | :--- | :--- |
| **Student** | `/student` | Self-registers with college ID & verified email | Browse menu, place Instant or 10-min Pre-Orders, view live ETA/QR token, cancel before cutoff, track eco impact |
| **Staff** | `/staff` | Admin creates Staff ID (`staff_invites`) | Manage live kitchen queue (big tap targets), mark `ACCEPTED -> PREPARING -> READY -> PICKED_UP`, 30s Undo, QR scan handover, manually toggle item availability & open/close slots |
| **Eco Collector** | `/collector` | Admin creates Collector ID (`staff_invites`) | Log daily prep waste, plate waste, surplus donated, and packaging weights (`waste_logs`) |
| **Admin** | `/admin` | Authoritative Admin registry (`admins`) | Create Staff/Collector IDs, full Menu CRUD (prep types A/B/C/D, batch, buffer, cutoff), view all orders & notifications, inspect `audit_logs`, view Recharts analytics |

---

## Core Business Rules

1. **Two Ordering Modes**:
   - **Instant Order**: Live ETA range (`etaMinMinutes`–`etaMaxMinutes`) computed from `now + queueWaitMinutes + ownPrepTimeMinutes` (e.g., `10-14 min`).
   - **Pre-Order**: Fixed **10-minute slots** (`time_slots`). **20% of each slot's capacity is reserved for walk-ins** (`walkInReserveCount = ceil(totalCapacity * 0.20)`).
2. **Menu Item Scheduling Parameters**:
   - `prepType`: `A` (Ready), `B` (Fresh), `C` (Batch), `D` (Advance)
   - `batchSize`, `batchTimeMinutes`, `bufferMinutes`, `slotCapacity`, `cancelCutoffMinutes`, `preBookingRequired`
   - **Kitchen Start Time**:
     `kitchenStartTime = slotStart - ceil(qty / batchSize) * batchTimeMinutes - bufferMinutes`
3. **Human-Controlled Operations (No Auto-Ready / No Auto-Close)**:
   - Only **Staff** transitions orders through `ACCEPTED -> PREPARING -> READY -> PICKED_UP`. Nothing becomes ready automatically.
   - Slots and menu items are **never automatically closed or hidden**. `slotCapacity` is a reference counter triggering visual alerts at **80%** (`WARNING_80`) and **100%** (`FULL_100`). Only Staff/Admin manually open/close slots or set items `AVAILABLE` / `UNAVAILABLE` / `LIMITED`.
   - Marking an item `UNAVAILABLE` is **forward-only**: existing orders and tokens are never deleted or modified.
4. **Order Immutability & Lifecycle**:
   - Orders are immutable after creation; only `status` and status timestamps change.
   - Strict forward-only flow: `PLACED > ACCEPTED > PREPARING > READY > PICKED_UP` (plus `CANCELLED` and `EXPIRED`, triggered 20 minutes after `READY`).
   - **30-Second Staff Undo**: Staff can undo the most recent status tap within 30 seconds (`request.time <= undoDeadlineAt`).
5. **Notifications & Audit Log**:
   - Every order status change emits an in-app real-time notification (`notifications`) and an FCM push notification to the student; Admin views all notifications.
   - Every system mutation is recorded in an immutable, append-only `audit_logs` collection.

---

## Architecture Documents

- **Folder Structure**: [`docs/folder-structure.md`](docs/folder-structure.md)
- **Firestore Schema & Formulas**: [`docs/firestore-schema.md`](docs/firestore-schema.md)
- **Firestore Blueprint IR**: [`firebase-blueprint.json`](firebase-blueprint.json)
- **Security Rules by Role**: [`firestore.rules`](firestore.rules)
- **Security Specification (Dirty Dozen TDD)**: [`security_spec.md`](security_spec.md)
- **Composite Indexes**: [`firestore.indexes.json`](firestore.indexes.json)

---

## Build Phases

1. **Phase 0 (Current)**: Folder structure, Firestore schema, role-based security rules, composite indexes, security spec, and README.
2. **Phase 1**: Next.js 14 + Tailwind + shadcn/ui + `next-intl` (EN/HI) + Firebase Auth & role routing shell.
3. **Phase 2**: Menu management (Admin), Staff/Collector ID provisioning, and Student ordering (`INSTANT` + 10-min `PRE_ORDER` slots).
4. **Phase 3**: Staff Kitchen Display System (big tap targets, 30s Undo, QR handover scanner, manual slot/item controls).
5. **Phase 4**: Cloud Functions (notifications + FCM push, `EXPIRED` scheduler, atomic `placeOrder`), Eco Collector dashboard, Admin Recharts analytics, and PWA polish.
