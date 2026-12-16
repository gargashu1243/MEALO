# Mealo — Smart & Sustainable College Canteen Management System

Mealo is a mobile-first, responsive Progressive Web App (PWA) for college canteens featuring instant ordering with live first-come-first-served (FCFS) queue ETAs, Advance "Needed by" orders with Staff/Admin approval, combined same-item kitchen batch tasks, atomic 15-minute payment holds with idempotent checkout, signed QR pickup handovers, a Campus Wallet with Razorpay Test top-ups and instant cancellation refunds, real-time bilingual notifications (English & Hindi), a live counter display board, and an end-to-end Eco Collector waste-to-compost & wastewater sustainability loop.

---

## Tech Stack

- **Framework & Language**: Next.js 14 (App Router), React 18, TypeScript (strict mode)
- **Styling & UI**: Tailwind CSS v4, Radix UI (`@radix-ui/react-dialog`, `@radix-ui/react-slot`), Framer Motion / Motion, Lucide Icons, Sonner toasts
- **Database, Auth & Functions**: Firebase Authentication, Cloud Firestore (real-time snapshots & atomic transactions), Firebase Cloud Functions (`functions/`), Firebase Cloud Messaging (`public/firebase-messaging-sw.js`)
- **State & Data**: TanStack React Query + Zustand (`cartStore.ts`)
- **Charts, QR & Exports**: Recharts, `qrcode.react`, `jsPDF` (PDF reports), SpreadsheetML `.xls` export
- **Internationalization (i18n)**: `next-intl` (English default + Hindi toggle)
- **PWA**: App Router `src/app/manifest.ts`, root offline Service Worker (`public/sw.js`), maskable/standard icons (`public/icons/`), `PWAInstallButton`, and `OfflineIndicator`

---

## Design System

| Token | Value | Usage |
| :--- | :--- | :--- |
| Primary Leaf Green | `#2F9E44` | Primary CTAs, active navigation, eco indicators |
| Accent Saffron Orange | `#FF8A3D` | Order urgency, warnings, pricing accents |
| Background Cream | `#FFF8EF` (`#0F1512` dark) | Application canvas |
| Surface White | `#FFFFFF` (`#17201B` dark) | Cards, panels, dialogs |
| Text Charcoal | `#1F2937` (`#F3F6F4` dark) | Primary copy & headings |
| Semantic States | `#22C55E` / `#F59E0B` / `#EF4444` / `#3B82F6` | Success / Warning / Danger / Info |
| Typography | `Poppins` (Headings) · `Inter` (Body) | Tabular numerals (`tabular-nums`) for prices, timestamps & weights |

---

## Portals, Roles & Routes

| Role | Routes | Core Capabilities |
| :--- | :--- | :--- |
| **Student** | `/student`, `/student/menu`, `/student/cart`, `/student/orders`, `/student/wallet` | Browse pure-veg menu (EN/HI), instant FCFS queue ETA range, Advance "Needed by" date/time for advance-only items, 15-min payment hold, idempotent checkout (Campus Wallet, Razorpay Test, Pay at Counter), live order stepper + QR pickup token, self-cancel before `PREPARING` (2-min instant grace) or post-`PREPARING` admin request, Campus Wallet recharge & ledger, Green Impact eco-points card, notification bell & preferences |
| **Kitchen Staff** | `/staff`, `/staff/menu` | Tablet-first Kanban board (`New`, `Preparing`, `Ready`) sorted FCFS, Advance "Needed by" Approve / Reject (auto-refund) controls, combined same-item batch cooking tasks, `Accept > Preparing > Ready > Handed Over` with 30-second Undo, QR token handover scanner, walk-in order entry (Cash/UPI), `+5/+10 min` delay propagation, manual `Accepting Orders / Busy` toggle + soft active-order limit warning (zero auto-closure), forward-only menu availability (`AVAILABLE`/`UNAVAILABLE`/`LIMITED`), waste & wastewater logging + Eco Collector pickup requests |
| **Eco Collector** | `/collector`, `/sustainability` | Today's assigned/open waste pickup queue, bin/tank QR code validation, weigh actual food waste (kg) & wastewater (litres) with compressed photo proof, choose destination (`COMPOST`, `VERMICOMPOST`, `GARDEN`), mark `RECEIVED`, automatic `>10%` Staff vs. Collector discrepancy alerts to Staff & Admin, live Recharts sustainability analytics |
| **Admin** | `/admin`, `/admin/menu` | Live order flow, **Pending Approvals** queue (approve Staff/Collector signups with sequential `STF-001` / `ECO-001` IDs or reject with reason), direct **Create Staff / Collector** provisioning with temporary password, user Block / Unblock controls, Advance approvals & manual overrides (`Force Ready`, `Cancel & Refund`), Emergency Bulk Cancel/Refund + pause switch, global Rules Settings, Payments & Daily Collection, Waste vs. Collector reconciliation with photo proofs, Announcements publisher, EN/HI Notification Templates & Delivery Report, Immutable Audit Log viewer, one-click PDF & Excel report exports |
| **Counter Display** | `/display` | Large-format live board displaying `READY` pickup token numbers in real time for canteen counter monitors |
| **Public Sustainability** | `/sustainability` | Campus food waste, compost yield, wastewater treated/reused, and CO2 saved charts |

---

## Account Approval System

- **Self-Registration (`/register`)**: Users can register only as **Student**, **Kitchen Staff**, or **Eco Collector** (`admin` is never exposed or accepted from the client).
- **Student Access**: Student accounts are created with `status: "approved"` and become active immediately.
- **Staff & Eco Collector Approval Gate**: Self-registered Staff and Eco Collector accounts are created with `status: "pending"` and cannot sign in until approved by an Admin (`"Your account is waiting for admin approval."`).
- **Admin Controls (`/admin` → Pending Approvals & Users)**:
  - **Approve**: Generates a sequential Staff ID (`STF-001`, `STF-002`, ...) or Collector ID (`ECO-001`, `ECO-002`, ...), sets `status: "approved"`, provisions the matching `staff/{uid}` or `collectors/{uid}` profile, and dispatches an `ACCOUNT_APPROVED` notification.
  - **Reject**: Marks `status: "rejected"` with a mandatory reason and notifies the applicant.
  - **Direct Provisioning**: Admins can directly create an approved Staff or Eco Collector account with an auto-generated ID and temporary password.
  - **Block / Unblock**: Admins can block (`status: "blocked"`) or unblock (`status: "approved"`) any non-self account, enforced across Firebase Auth sessions, Next.js middleware, and Firestore security rules.

---

## Manual Admin Account Setup (One-Time)

Admin credentials are never hardcoded in the application. Provision your Admin account manually before first use:

1. **Create the Admin user in Firebase Authentication**:
   - Open **Firebase Console → Authentication → Users → Add user** (Email/Password or Google sign-in) and note the generated **UID**.
2. **Create the Admin profile document in Cloud Firestore**:
   - In Firestore database `ai-studio-mealosmartsustai-4e4cdbf5-48e1-469f-834d-87b0dfd1aba3`, create `users/{uid}` with:
     ```json
     {
       "uid": "<AUTH_UID>",
       "role": "admin",
       "status": "approved",
       "displayName": "Canteen Admin",
       "email": "<ADMIN_EMAIL>",
       "preferredLang": "en",
       "createdAt": "<SERVER_TIMESTAMP>",
       "updatedAt": "<SERVER_TIMESTAMP>"
     }
     ```
3. **Set the Firebase `{ admin: true }` custom claim (one-time setup script)**:
   - Install Admin SDK dependencies in `functions/`, download a Firebase service account JSON key, and run:
     ```bash
     cd functions && npm install && cd ..
     GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json node scripts/set-admin-claim.mjs --email <ADMIN_EMAIL>
     ```
   - The script sets `{ admin: true, role: "admin" }` on the Firebase Auth user and ensures `users/{uid}` (`status: "approved"`) and `admins/{uid}` exist. Sign out and sign back in after running it so your ID token picks up the custom claim.

> **Resetting Demo Records**: Clicking **Clear demo data** on `/admin` removes only documents tagged `isDemo: true` (`orders`, `payments`, `refunds`, `wallet_transactions`, `counter_display`, `waste_logs`, `waste_pickup_requests`, `daily_eco_summaries`, `ratings`, `notifications`, `notification_events`, `audit_logs`) and recomputes `public_metrics/canteen` and `queue_state/live`. It **never** touches `menu_items`, `users`, or `canteen_settings`.

---

## Core Business Rules & Formulas

1. **Instant FCFS Queue & Live ETA Range**:
   - Instant orders enter a first-come-first-served (FCFS) queue (`createdAt` ascending); same-item active orders combine into one-tap batch prep tasks.
   - Instant ETA range formula: `now + (pendingSameItemBatches × batchTime) + ceil(qty / batchSize) × batchTime + buffer`.
2. **Advance "Needed by" & Manual Kitchen Controls (No Slots)**:
   - Advance-only items (e.g., biryani, bulk trays) capture a student `"Needed by"` date/time at checkout and wait in `PENDING_APPROVAL` until Staff or Admin approves; rejections cancel and refund paid wallet amounts atomically.
   - Kitchen Staff controls queue intake manually via `Accepting Orders / Busy` (`queue_state/live`) and a non-blocking soft active-order limit—nothing ever auto-closes.
3. **Immutability, Cancellation & Expiry**:
   - Orders transition forward-only: `PLACED > ACCEPTED > PREPARING > READY > PICKED_UP` (or `CANCELLED` / `EXPIRED`, 20 min after `READY`).
   - Orders & tokens (including historical records) are never deleted on cancellation; Campus Wallet refunds credit atomically and active queue counters release safely.
   - Self-cancellation is permitted until Staff taps `PREPARING` (with a 2-minute grace window on instant orders); post-`PREPARING` requests route to Admin Approval (`cancellation_requests`).
4. **Eco Discrepancy Guard**:
   - Comparing Staff estimated vs. Collector weighed quantities flags `>10%` variances (`weightMismatchFlag`) and triggers `WEIGHT_MISMATCH` alerts to Admin and Staff.

---

## Environment Setup & Installation

### 1. Prerequisites
- Node.js `>= 20` and `npm`
- A Firebase project configured in `firebase-applet-config.json` (with Firestore & Email/Password Authentication enabled)

### 2. Environment Variables (`.env.example`)
Copy `.env.example` to `.env.local` if using Web Push (FCM VAPID):

```env
NEXT_PUBLIC_FIREBASE_VAPID_KEY=
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Local Development

```bash
npm run dev
```

The app runs on `http://localhost:3000`.

---

## Firebase Deployment & Security Rules

1. **Lint Firestore Security Rules locally** (validates `@firebase/eslint-plugin-security-rules`):
   ```bash
   npx eslint firestore.rules
   ```
2. **Deploy Security Rules & Indexes**:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
3. **Deploy Cloud Functions** (located in `functions/`):
   ```bash
   cd functions && npm install && npm run build
   firebase deploy --only functions
   ```
4. **Grant Admin Custom Claim**:
   Follow [Manual Admin Account Setup](#manual-admin-account-setup-one-time) above and run `node scripts/set-admin-claim.mjs --email <ADMIN_EMAIL>` so the admin account holds `{ admin: true }` before managing pending approvals, staff/collector provisioning, or menu rules from `/admin`.

---

## Verification Commands

- **Unit Tests (Domain Scheduling, Slots, Cancellation, Sustainability, Notifications, Auth Tokens)**:
  ```bash
  npx tsx --test src/lib/domain/*.test.ts src/lib/auth/*.test.ts
  ```
- **TypeScript Typecheck**:
  ```bash
  npm run lint
  ```
- **Production Build**:
  ```bash
  npm run build
  ```
- **Security Rules Check**:
  ```bash
  npx eslint firestore.rules
  ```

---

## Architecture & Spec References

- Folder layout: [`docs/folder-structure.md`](docs/folder-structure.md)
- Firestore schema & formulas: [`docs/firestore-schema.md`](docs/firestore-schema.md)
- Blueprint schema: [`firebase-blueprint.json`](firebase-blueprint.json)
- Security specification: [`security_spec.md`](security_spec.md)
- Firestore rules & indexes: [`firestore.rules`](firestore.rules), [`firestore.indexes.json`](firestore.indexes.json)
