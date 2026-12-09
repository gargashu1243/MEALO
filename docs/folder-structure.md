# Mealo — Project Folder Structure (Next.js 14 App Router + Firebase)

This structure separates UI routes by role (`/student`, `/staff`, `/collector`, `/admin`), isolates domain business logic in pure TypeScript modules, centralizes Firebase client/server utilities, and keeps Firebase Cloud Functions in a dedicated TypeScript workspace.

```text
mealo/
├── .env.example                          # Public Firebase web config + FCM VAPID key template (no secrets)
├── firebase.json                         # Firebase hosting, Firestore rules/indexes, and Functions config
├── firebase-blueprint.json               # Intermediate Representation (IR) for Firestore entities & paths
├── firestore.rules                       # Hardened role-based Firestore security rules
├── firestore.indexes.json                # Composite indexes for role & status queries
├── security_spec.md                      # Payload-first security invariants & Dirty Dozen audit cases
├── next.config.mjs                       # Next.js 14 config + next-intl plugin + Serwist PWA wrapper
├── tailwind.config.ts                    # Mealo palette (#2F9E44, #FF8A3D, #FFF8EF), Poppins/Inter, dark mode
├── components.json                       # shadcn/ui configuration
├── package.json
├── README.md
│
├── public/
│   ├── icons/
│   │   ├── icon-192x192.png              # Standard PWA icon
│   │   ├── icon-512x512.png              # Splash PWA icon
│   │   ├── icon-maskable-512x512.png     # Maskable icon (10-15% safe zone padding)
│   │   └── apple-touch-icon.png          # 180x180 iOS Safari home-screen icon
│   ├── firebase-messaging-sw.js          # FCM background push notification service worker
│   └── offline.html                      # Graceful offline fallback page
│
├── messages/                             # next-intl localization dictionaries
│   ├── en.json                           # English UI strings (default)
│   └── hi.json                           # Hindi UI strings (Devanagari)
│
├── src/
│   ├── middleware.ts                     # Role route protection & next-intl locale resolution
│   │
│   ├── app/
│   │   ├── layout.tsx                    # Root layout: Poppins/Inter fonts, QueryClient, Theme, Intl, AuthGate
│   │   ├── globals.css                   # Tailwind CSS v4 + semantic theme tokens & dark mode variables
│   │   ├── manifest.ts                   # Next.js App Router native PWA Web App Manifest
│   │   ├── sw.ts                         # Serwist service worker entry (offline shell & caching)
│   │   ├── page.tsx                      # Landing / Smart Canteen entry & role redirect
│   │   │
│   │   ├── (auth)/
│   │   │   ├── login/page.tsx            # Unified login (Student self-login, Staff/Collector/Admin ID login)
│   │   │   └── register/page.tsx         # Student self-registration (College ID + verified email)
│   │   │
│   │   ├── student/                      # Role: Student (/student/*)
│   │   │   ├── layout.tsx                # Student shell (bottom nav on mobile, top bar on desktop, live bell)
│   │   │   ├── page.tsx                  # Menu discovery, Instant vs Pre-Order toggle, 10-min slot picker
│   │   │   ├── cart/page.tsx             # Checkout, kitchen start preview, ETA range, cancel cutoff notice
│   │   │   ├── orders/page.tsx           # Live order tracker, QR token (qrcode.react), cancel before cutoff
│   │   │   └── eco/page.tsx              # Campus sustainability impact & personal green streak
│   │   │
│   │   ├── staff/                        # Role: Kitchen Staff (/staff/*) — big tap targets
│   │   │   ├── layout.tsx                # Staff KDS shell + 30-second Undo floating toast bar
│   │   │   ├── page.tsx                  # Live kitchen queue: PLACED -> ACCEPTED -> PREPARING -> READY -> PICKED_UP
│   │   │   ├── scan/page.tsx             # QR pickup scanner (html5-qrcode) for instant handover verification
│   │   │   ├── menu/page.tsx             # Manual item status toggle (AVAILABLE / UNAVAILABLE / LIMITED)
│   │   │   └── slots/page.tsx            # Manual 10-min slot open/close, 80%/100% capacity alerts, walk-in counter
│   │   │
│   │   ├── collector/                    # Role: Eco Collector (/collector/*)
│   │   │   ├── layout.tsx                # Eco Collector mobile-first shell
│   │   │   ├── page.tsx                  # Quick waste log entry (Prep / Plate / Surplus / Packaging in kg)
│   │   │   └── history/page.tsx          # Daily collection logs & CO2 saved summary
│   │   │
│   │   └── admin/                        # Role: Admin (/admin/*)
│   │       ├── layout.tsx                # Admin analytics sidebar + global live notification feed
│   │       ├── page.tsx                  # Overview KPIs, slot utilization & waste Recharts graphs
│   │       ├── users/page.tsx            # Create Staff IDs & Collector IDs, suspend/activate accounts
│   │       ├── menu/page.tsx             # Full CRUD for prepType (A/B/C/D), batchSize, batchTime, buffer, cutoff
│   │       ├── orders/page.tsx           # Read-only view of all orders & live status notifications
│   │       └── audit/page.tsx            # Immutable audit_log explorer (filter by actor, action, collection)
│   │
│   ├── components/
│   │   ├── ui/                           # shadcn/ui primitives (button, card, dialog, sheet, skeleton, etc.)
│   │   ├── common/
│   │   │   ├── Navbar.tsx                # Responsive header with LanguageToggle (EN/HI), PWAInstallButton, ThemeToggle
│   │   │   ├── LanguageToggle.tsx        # English / Hindi switcher (next-intl)
│   │   │   ├── PWAInstallButton.tsx      # beforeinstallprompt + iOS Safari install guide
│   │   │   ├── OfflineIndicator.tsx      # Non-intrusive connectivity banner
│   │   │   ├── NotificationBell.tsx      # Real-time Firestore notification drawer + FCM registration
│   │   │   └── RoleGuard.tsx             # Client-side route gate synced with Firestore user role
│   │   ├── student/
│   │   │   ├── MenuCard.tsx              # Food photo card with hover zoom, availability label, prep badge
│   │   │   ├── SlotPicker.tsx            # 10-min slot selector showing walk-in 20% reserve & 80%/100% alerts
│   │   │   ├── OrderQRCard.tsx           # QR generator (qrcode.react) + tokenNumber + 20-min expiry countdown
│   │   │   └── OrderStatusTimeline.tsx   # PLACED > ACCEPTED > PREPARING > READY > PICKED_UP stepper
│   │   ├── staff/
│   │   │   ├── KitchenOrderCard.tsx      # Oversized tap-friendly action card + kitchenStartTime badge
│   │   │   ├── UndoActionBar.tsx         # 30-second countdown Undo button for the last status transition
│   │   │   └── QRScannerModal.tsx        # html5-qrcode camera wrapper with manual token fallback
│   │   ├── collector/
│   │   │   └── WasteLogForm.tsx          # Tap-friendly category & weight logger
│   │   └── admin/
│   │       ├── AnalyticsCharts.tsx       # Recharts wrappers (slot load, order volume, waste reduction)
│   │       ├── StaffInviteModal.tsx      # Create Staff ID or Collector ID invite
│   │       └── MenuItemEditorModal.tsx   # Configure prepType A/B/C/D, batch, buffer, cutoff, capacity
│   │
│   ├── lib/
│   │   ├── firebase/
│   │   │   ├── client.ts                 # Firebase Web SDK init (Auth, Firestore, Messaging)
│   │   │   ├── admin.ts                  # Firebase Admin SDK (server-side / Route Handlers only)
│   │   │   ├── errors.ts                 # Structured FirestoreErrorInfo & handleFirestoreError
│   │   │   └── fcm.ts                    # Foreground & background push token registration
│   │   ├── domain/                       # Pure TypeScript business logic (unit-tested with node:test / vitest)
│   │   │   ├── scheduling.ts             # kitchenStartTime = slotStart - ceil(qty/batchSize)*batchTime - buffer
│   │   │   ├── eta.ts                    # Instant ETA range = now + queueWait + ownPrepTime
│   │   │   ├── slots.ts                  # 10-min slot generation, 20% walk-in reserve, 80%/100% alert levels
│   │   │   ├── orderStateMachine.ts      # Forward-only transition guards, cancel cutoff, 30s undo eligibility
│   │   │   └── ecoMetrics.ts             # CO2 & waste reduction calculations
│   │   ├── i18n/
│   │   │   └── request.ts                # next-intl server request configuration
│   │   └── utils.ts                      # cn(), currency formatting (INR), date/time helpers
│   │
│   ├── hooks/
│   │   ├── useAuth.ts                    # Firebase Auth + Firestore role profile listener
│   │   ├── useMenu.ts                    # React Query + Firestore realtime menu items
│   │   ├── useOrders.ts                  # Role-scoped realtime orders listener
│   │   ├── useSlots.ts                   # Realtime 10-min slots listener
│   │   ├── useNotifications.ts           # Live notifications listener + unread count
│   │   └── usePWAInstall.ts              # Install prompt & standalone mode detection
│   │
│   ├── store/
│   │   ├── cartStore.ts                  # Zustand cart state (mode: INSTANT | PRE_ORDER, slotId, items)
│   │   └── staffUndoStore.ts             # Zustand 30-second undo timer state synced with Firestore undoDeadlineAt
│   │
│   └── types/
│       └── firestore.ts                  # Canonical TypeScript interfaces matching firebase-blueprint.json
│
└── functions/                            # Firebase Cloud Functions (TypeScript)
    ├── package.json
    ├── tsconfig.json
    └── src/
        ├── index.ts                      # Function exports
        ├── triggers/
        │   ├── onOrderWrite.ts           # Sends in-app notification + FCM push on every status change; writes audit_log
        │   └── onWasteLogWrite.ts        # Aggregates daily_eco_summaries & updates student ecoPoints
        ├── callables/
        │   ├── placeOrder.ts             # Atomic transaction: validates item/slot, reserves capacity (80% online), sets kitchenStartTime
        │   ├── claimStaffInvite.ts       # Validates Staff/Collector ID invite and provisions role on users/{uid}
        │   └── createStaffInvite.ts      # Admin-only Staff/Collector ID creation + audit_log
        └── scheduled/
            └── expireReadyOrders.ts      # Scheduled job (every 1 min): marks READY orders > 20 min old as EXPIRED + notifies student & admin
```
