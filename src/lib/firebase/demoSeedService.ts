import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';
import { MENU_ITEMS, toMenuSeedRecord } from '../../../data/menu';
import { generateTemporaryPassword } from '@/lib/domain/auth';
import { getLocalDateKey } from '@/lib/domain/scheduling';
import { auth, db } from '@/lib/firebase/client';
import { ensureCanteenSettingsInitialized } from '@/lib/firebase/slotService';
import type {
  AuditLogDoc,
  CollectorDoc,
  CounterDisplayDoc,
  DailyEcoSummaryDoc,
  NotificationDoc,
  NotificationEventDoc,
  NotificationTargetRole,
  OrderDoc,
  OrderItemSnapshot,
  PaymentDoc,
  PublicMetricsDoc,
  QueueStateDoc,
  RatingDoc,
  RefundDoc,
  StaffDoc,
  StudentDoc,
  UserDoc,
  WalletDoc,
  WalletTransactionDoc,
  WasteLogDoc,
  WastePickupRequestDoc,
} from '@/types/firestore';

const DEMO_STUDENT_SPEC = {
  email: 'student.demo@college.edu',
  displayName: 'Aarav Sharma',
  code: 'CS23B101',
};

const DEMO_STAFF_SPEC = {
  email: 'stf-demo01@staff.mealo.app',
  displayName: 'Ramesh Verma',
  code: 'STF-DEMO01',
};

const DEMO_COLLECTOR_SPEC = {
  email: 'eco-demo01@collector.mealo.app',
  displayName: 'Suresh Patel',
  code: 'ECO-DEMO01',
};

// Only operational collections can hold isDemo: true records.
// NEVER touches menu_items, users, students, staff, collectors, or canteen_settings.
const DEMO_OPERATIONAL_COLLECTIONS = [
  'orders',
  'payments',
  'refunds',
  'wallet_transactions',
  'counter_display',
  'waste_logs',
  'waste_pickup_requests',
  'daily_eco_summaries',
  'ratings',
  'notifications',
  'notification_events',
  'audit_logs',
] as const;

export interface DemoOperationSummary {
  deletedDocs: number;
  seededOrders: number;
  seededWasteLogs: number;
  seededPickups: number;
  seededRatings: number;
  seededNotifications: number;
}

async function ensureDemoAuthUid(email: string): Promise<string> {
  const existingUserQuery = await getDocs(
    query(collection(db, 'users'), where('email', '==', email))
  );
  const existingUid = existingUserQuery.docs[0]?.id;
  if (existingUid) {
    return existingUid;
  }

  const secondaryName = `mealo-demo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  await setPersistence(secondaryAuth, inMemoryPersistence);

  try {
    const ephemeralPw = generateTemporaryPassword(16);
    const created = await createUserWithEmailAndPassword(
      secondaryAuth,
      email,
      ephemeralPw
    );
    return created.user.uid;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}

function buildItemSnapshot(itemId: string, qty: number): OrderItemSnapshot {
  const raw = MENU_ITEMS.find((m) => m.id === itemId);
  if (!raw) {
    throw new Error(`Unknown menu item ${itemId}`);
  }
  const rec = toMenuSeedRecord(raw);
  return {
    itemId: rec.id,
    name: rec.name,
    qty,
    unitPrice: rec.price,
    prepType: rec.prepType,
    batchSize: rec.batchSize,
    batchTimeMinutes: rec.batchTimeMinutes,
    bufferMinutes: rec.bufferMinutes,
    cancelCutoffMinutes: rec.cancelCutoffMinutes,
    cancelCutoffMode: rec.cancelCutoffMode,
  };
}

function sumOrderAmount(items: OrderItemSnapshot[]): number {
  return items.reduce((acc, item) => acc + item.qty * item.unitPrice, 0);
}

export async function clearDemoData(): Promise<{ deletedDocs: number }> {
  let deletedDocs = 0;

  for (const colName of DEMO_OPERATIONAL_COLLECTIONS) {
    const snap = await getDocs(
      query(collection(db, colName), where('isDemo', '==', true))
    );
    if (snap.empty) continue;

    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = snap.docs.slice(i, i + 400);
      for (const docSnap of chunk) {
        batch.delete(docSnap.ref);
        deletedDocs += 1;
      }
      await batch.commit();
    }
  }

  // Recompute public_metrics/canteen from remaining real orders
  const remainingOrdersSnap = await getDocs(collection(db, 'orders'));
  let totalOrders = 0;
  let readyOrdersCount = 0;
  let totalReadyMinutes = 0;
  let activeOrderCount = 0;
  let totalPendingPrepMinutes = 0;
  const pendingQtyByItem: Record<string, number> = {};

  for (const orderSnap of remainingOrdersSnap.docs) {
    const order = orderSnap.data() as OrderDoc;
    totalOrders += 1;
    if (order.readyAt && order.createdAt) {
      const diffMins = Math.max(
        1,
        Math.round((order.readyAt.toMillis() - order.createdAt.toMillis()) / 60000)
      );
      readyOrdersCount += 1;
      totalReadyMinutes += diffMins;
    }
    if (
      order.status === 'PLACED' ||
      order.status === 'ACCEPTED' ||
      order.status === 'PREPARING'
    ) {
      activeOrderCount += 1;
      totalPendingPrepMinutes += order.etaMaxMinutes ?? 10;
      for (const item of order.items) {
        pendingQtyByItem[item.itemId] = (pendingQtyByItem[item.itemId] ?? 0) + item.qty;
      }
    }
  }

  const metricsDoc: PublicMetricsDoc = {
    id: 'canteen',
    totalOrders,
    readyOrdersCount,
    totalReadyMinutes,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  await setDoc(doc(db, 'public_metrics', 'canteen'), metricsDoc);

  const queueDoc: QueueStateDoc = {
    id: 'live',
    activeOrderCount,
    totalPendingPrepMinutes,
    pendingQtyByItem,
    queueStatus: 'ACCEPTING',
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  await setDoc(doc(db, 'queue_state', 'live'), queueDoc);

  // Reset demo student wallet if no non-demo transactions exist for that uid
  const userSnap = await getDocs(
    query(collection(db, 'users'), where('collegeId', '==', DEMO_STUDENT_SPEC.code))
  );
  const demoStudentUid = userSnap.docs[0]?.id;
  if (demoStudentUid) {
    const txSnap = await getDocs(
      query(
        collection(db, 'wallet_transactions'),
        where('userId', '==', demoStudentUid)
      )
    );
    if (txSnap.empty) {
      const cleanWallet: WalletDoc = {
        uid: demoStudentUid,
        balance: 0,
        totalRecharged: 0,
        totalSpent: 0,
        totalRefunded: 0,
        createdAt: serverTimestamp() as unknown as Timestamp,
        updatedAt: serverTimestamp() as unknown as Timestamp,
      };
      await setDoc(doc(db, 'wallets', demoStudentUid), cleanWallet);
    }
  }

  // Cleanup legacy non-isDemo counter_display orphans if remaining orders is 0
  if (remainingOrdersSnap.empty) {
    const displaySnap = await getDocs(collection(db, 'counter_display'));
    for (const d of displaySnap.docs) {
      if (d.data()?.isDemo === true) {
        await deleteDoc(d.ref);
      }
    }
  }

  return { deletedDocs };
}

export async function seedDemoEnvironment(
  adminUid: string,
  adminName = 'Canteen Admin'
): Promise<DemoOperationSummary> {
  // Clean any prior demo dataset first so seeding is idempotent
  const { deletedDocs } = await clearDemoData();

  await ensureCanteenSettingsInitialized(adminUid);

  const studentAcc = DEMO_STUDENT_SPEC;
  const staffAcc = DEMO_STAFF_SPEC;
  const collectorAcc = DEMO_COLLECTOR_SPEC;

  const [studentUid, staffUid, collectorUid] = await Promise.all([
    ensureDemoAuthUid(studentAcc.email),
    ensureDemoAuthUid(staffAcc.email),
    ensureDemoAuthUid(collectorAcc.email),
  ]);

  // Provision the 3 demo role profiles (users + role collections + private profile)
  const provisionBatch = writeBatch(db);

  const studentUserDoc: UserDoc = {
    uid: studentUid,
    role: 'student',
    requestedRole: 'student',
    displayName: studentAcc.displayName,
    email: studentAcc.email,
    phone: '9876501101',
    status: 'approved',
    preferredLang: 'en',
    collegeId: studentAcc.code,
    shift: 1,
    ecoPoints: 85,
    createdAt: serverTimestamp() as unknown as Timestamp,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  provisionBatch.set(doc(db, 'users', studentUid), studentUserDoc);
  provisionBatch.set(doc(db, 'users', studentUid, 'private', 'profile'), {
    uid: studentUid,
    email: studentAcc.email,
    collegeId: studentAcc.code,
    phone: '9876501101',
    fcmTokens: [],
    updatedAt: serverTimestamp(),
  });
  const studentRoleDoc: StudentDoc = {
    uid: studentUid,
    name: studentAcc.displayName,
    collegeId: studentAcc.code,
    email: studentAcc.email,
    shift: 1,
    phone: '9876501101',
    status: 'approved',
    ecoPoints: 85,
    createdAt: serverTimestamp() as unknown as Timestamp,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  provisionBatch.set(doc(db, 'students', studentUid), studentRoleDoc);

  const staffUserDoc: UserDoc = {
    uid: staffUid,
    role: 'staff',
    requestedRole: 'staff',
    displayName: staffAcc.displayName,
    email: staffAcc.email,
    status: 'approved',
    preferredLang: 'en',
    staffCode: staffAcc.code,
    shift: 1,
    department: 'Main Kitchen Counter',
    mustChangePassword: false,
    approvedBy: adminUid,
    approvedAt: serverTimestamp() as unknown as Timestamp,
    createdAt: serverTimestamp() as unknown as Timestamp,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  provisionBatch.set(doc(db, 'users', staffUid), staffUserDoc);
  provisionBatch.set(doc(db, 'users', staffUid, 'private', 'profile'), {
    uid: staffUid,
    email: staffAcc.email,
    fcmTokens: [],
    updatedAt: serverTimestamp(),
  });
  const staffRoleDoc: StaffDoc = {
    uid: staffUid,
    staffId: staffAcc.code,
    name: staffAcc.displayName,
    email: staffAcc.email,
    department: 'Main Kitchen Counter',
    shift: 1,
    status: 'approved',
    mustChangePassword: false,
    createdBy: adminUid,
    createdAt: serverTimestamp() as unknown as Timestamp,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  provisionBatch.set(doc(db, 'staff', staffUid), staffRoleDoc);

  const collectorUserDoc: UserDoc = {
    uid: collectorUid,
    role: 'collector',
    requestedRole: 'collector',
    displayName: collectorAcc.displayName,
    email: collectorAcc.email,
    status: 'approved',
    preferredLang: 'en',
    collectorCode: collectorAcc.code,
    shift: 1,
    department: 'Campus Eco Yard',
    mustChangePassword: false,
    approvedBy: adminUid,
    approvedAt: serverTimestamp() as unknown as Timestamp,
    createdAt: serverTimestamp() as unknown as Timestamp,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  provisionBatch.set(doc(db, 'users', collectorUid), collectorUserDoc);
  provisionBatch.set(doc(db, 'users', collectorUid, 'private', 'profile'), {
    uid: collectorUid,
    email: collectorAcc.email,
    fcmTokens: [],
    updatedAt: serverTimestamp(),
  });
  const collectorRoleDoc: CollectorDoc = {
    uid: collectorUid,
    collectorId: collectorAcc.code,
    name: collectorAcc.displayName,
    email: collectorAcc.email,
    zone: 'North Compost & Greywater Plant',
    shift: 1,
    status: 'approved',
    mustChangePassword: false,
    createdBy: adminUid,
    createdAt: serverTimestamp() as unknown as Timestamp,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  provisionBatch.set(doc(db, 'collectors', collectorUid), collectorRoleDoc);

  await provisionBatch.commit();

  // Build 15 believable today orders across statuses
  const nowMs = Date.now();
  const minMs = 60 * 1000;
  const todayDate = new Date(nowMs);
  const mm = String(todayDate.getMonth() + 1).padStart(2, '0');
  const dd = String(todayDate.getDate()).padStart(2, '0');
  const todayKey = getLocalDateKey(todayDate);

  interface DemoOrderSpec {
    id: string;
    tokenNumber: string;
    studentName: string;
    mode: 'INSTANT' | 'ADVANCE';
    status: OrderDoc['status'];
    items: OrderItemSnapshot[];
    createdAgoMin: number;
    acceptedAgoMin?: number;
    preparingAgoMin?: number;
    readyAgoMin?: number;
    pickedUpAgoMin?: number;
    cancelledAgoMin?: number;
    neededInMin?: number;
    paymentMethod: OrderDoc['paymentMethod'];
    cancelReason?: string;
    channel?: 'ONLINE' | 'WALK_IN';
  }

  const specs: DemoOrderSpec[] = [
    // 3 PLACED
    {
      id: 'ord-demo-01',
      tokenNumber: `ML-${mm}${dd}-D101`,
      studentName: studentAcc.displayName,
      mode: 'INSTANT',
      status: 'PLACED',
      items: [buildItemSnapshot('item-masala-dosa', 1), buildItemSnapshot('item-tea-chai', 1)],
      createdAgoMin: 2,
      paymentMethod: 'CAMPUS_WALLET',
    },
    {
      id: 'ord-demo-02',
      tokenNumber: `ML-${mm}${dd}-D102`,
      studentName: 'Ananya Verma',
      mode: 'INSTANT',
      status: 'PLACED',
      items: [buildItemSnapshot('item-poha', 2)],
      createdAgoMin: 3,
      paymentMethod: 'UPI',
    },
    {
      id: 'ord-demo-03',
      tokenNumber: `ML-${mm}${dd}-D103`,
      studentName: 'Rohan Nair',
      mode: 'INSTANT',
      status: 'PLACED',
      items: [buildItemSnapshot('item-samosa', 2), buildItemSnapshot('item-cold-coffee', 1)],
      createdAgoMin: 4,
      paymentMethod: 'UPI',
      channel: 'WALK_IN',
    },
    // 2 ACCEPTED
    {
      id: 'ord-demo-04',
      tokenNumber: `ML-${mm}${dd}-D104`,
      studentName: studentAcc.displayName,
      mode: 'INSTANT',
      status: 'ACCEPTED',
      items: [buildItemSnapshot('item-grilled-sandwich', 1), buildItemSnapshot('item-cold-coffee', 1)],
      createdAgoMin: 7,
      acceptedAgoMin: 5,
      paymentMethod: 'CAMPUS_WALLET',
    },
    {
      id: 'ord-demo-05',
      tokenNumber: `ML-${mm}${dd}-D105`,
      studentName: 'Meera Iyer',
      mode: 'INSTANT',
      status: 'ACCEPTED',
      items: [buildItemSnapshot('item-idli-sambar-2-pc', 2)],
      createdAgoMin: 9,
      acceptedAgoMin: 7,
      paymentMethod: 'RAZORPAY_TEST',
    },
    // 3 PREPARING
    {
      id: 'ord-demo-06',
      tokenNumber: `ML-${mm}${dd}-D106`,
      studentName: 'Kabir Mehta',
      mode: 'INSTANT',
      status: 'PREPARING',
      items: [buildItemSnapshot('item-chole-bhature', 1)],
      createdAgoMin: 14,
      acceptedAgoMin: 12,
      preparingAgoMin: 8,
      paymentMethod: 'CAMPUS_WALLET',
    },
    {
      id: 'ord-demo-07',
      tokenNumber: `ML-${mm}${dd}-D107`,
      studentName: studentAcc.displayName,
      mode: 'ADVANCE',
      status: 'PREPARING',
      items: [buildItemSnapshot('item-veg-biryani', 1)],
      createdAgoMin: 26,
      acceptedAgoMin: 22,
      preparingAgoMin: 10,
      neededInMin: 20,
      paymentMethod: 'CAMPUS_WALLET',
    },
    {
      id: 'ord-demo-08',
      tokenNumber: `ML-${mm}${dd}-D108`,
      studentName: 'Priya Singh',
      mode: 'INSTANT',
      status: 'PREPARING',
      items: [buildItemSnapshot('item-pav-bhaji', 1), buildItemSnapshot('item-sweet-lassi', 1)],
      createdAgoMin: 16,
      acceptedAgoMin: 13,
      preparingAgoMin: 7,
      paymentMethod: 'UPI',
    },
    // 3 READY
    {
      id: 'ord-demo-09',
      tokenNumber: `ML-${mm}${dd}-D109`,
      studentName: studentAcc.displayName,
      mode: 'INSTANT',
      status: 'READY',
      items: [buildItemSnapshot('item-veg-maggi', 1), buildItemSnapshot('item-tea-chai', 1)],
      createdAgoMin: 18,
      acceptedAgoMin: 16,
      preparingAgoMin: 12,
      readyAgoMin: 3,
      paymentMethod: 'CAMPUS_WALLET',
    },
    {
      id: 'ord-demo-10',
      tokenNumber: `ML-${mm}${dd}-D110`,
      studentName: 'Devansh Joshi',
      mode: 'INSTANT',
      status: 'READY',
      items: [buildItemSnapshot('item-aloo-paratha', 2)],
      createdAgoMin: 20,
      acceptedAgoMin: 18,
      preparingAgoMin: 14,
      readyAgoMin: 4,
      paymentMethod: 'UPI',
    },
    {
      id: 'ord-demo-11',
      tokenNumber: `ML-${mm}${dd}-D111`,
      studentName: 'Sneha Kulkarni',
      mode: 'INSTANT',
      status: 'READY',
      items: [buildItemSnapshot('item-masala-dosa', 1)],
      createdAgoMin: 21,
      acceptedAgoMin: 19,
      preparingAgoMin: 15,
      readyAgoMin: 2,
      paymentMethod: 'CASH',
      channel: 'WALK_IN',
    },
    // 3 PICKED_UP
    {
      id: 'ord-demo-12',
      tokenNumber: `ML-${mm}${dd}-D112`,
      studentName: studentAcc.displayName,
      mode: 'INSTANT',
      status: 'PICKED_UP',
      items: [buildItemSnapshot('item-masala-dosa', 1), buildItemSnapshot('item-sweet-lassi', 1)],
      createdAgoMin: 68,
      acceptedAgoMin: 66,
      preparingAgoMin: 63,
      readyAgoMin: 59,
      pickedUpAgoMin: 54,
      paymentMethod: 'CAMPUS_WALLET',
    },
    {
      id: 'ord-demo-13',
      tokenNumber: `ML-${mm}${dd}-D113`,
      studentName: studentAcc.displayName,
      mode: 'INSTANT',
      status: 'PICKED_UP',
      items: [buildItemSnapshot('item-rajma-chawal', 1)],
      createdAgoMin: 112,
      acceptedAgoMin: 110,
      preparingAgoMin: 106,
      readyAgoMin: 102,
      pickedUpAgoMin: 95,
      paymentMethod: 'CAMPUS_WALLET',
    },
    {
      id: 'ord-demo-14',
      tokenNumber: `ML-${mm}${dd}-D114`,
      studentName: 'Nikhil Rao',
      mode: 'INSTANT',
      status: 'PICKED_UP',
      items: [buildItemSnapshot('item-veg-thali', 1)],
      createdAgoMin: 145,
      acceptedAgoMin: 143,
      preparingAgoMin: 138,
      readyAgoMin: 132,
      pickedUpAgoMin: 126,
      paymentMethod: 'RAZORPAY_TEST',
    },
    // 1 CANCELLED with refund
    {
      id: 'ord-demo-15',
      tokenNumber: `ML-${mm}${dd}-D115`,
      studentName: studentAcc.displayName,
      mode: 'INSTANT',
      status: 'CANCELLED',
      items: [buildItemSnapshot('item-paneer-combo-meal', 1)],
      createdAgoMin: 48,
      acceptedAgoMin: 46,
      cancelledAgoMin: 42,
      paymentMethod: 'CAMPUS_WALLET',
      cancelReason: 'Lab session rescheduled by faculty; student cancelled before prep',
    },
  ];

  // Fetch HMAC-signed QR tokens from server API for all 15 orders
  const currentIdToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
  const signResp = await fetch('/api/orders/sign-demo-tokens', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(currentIdToken ? { Authorization: `Bearer ${currentIdToken}` } : {}),
    },
    body: JSON.stringify({
      orders: specs.map((spec) => ({
        orderId: spec.id,
        userId: studentUid,
        tokenNumber: spec.tokenNumber,
        mode: spec.mode,
      })),
    }),
  });

  if (!signResp.ok) {
    const errPayload = (await signResp.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || 'Failed to sign demo QR tokens.');
  }

  const { tokens } = (await signResp.json()) as {
    tokens: Array<{ orderId: string; qrToken: string }>;
  };
  const qrMap = new Map(tokens.map((t) => [t.orderId, t.qrToken]));

  // Write orders, payments, refund, wallet + ledger, counter_display
  const opsBatch = writeBatch(db);
  let totalReadyMinutes = 0;
  let readyOrdersCount = 0;
  let activeOrderCount = 0;
  let totalPendingPrepMinutes = 0;
  const pendingQtyByItem: Record<string, number> = {};

  let walletSpent = 0;
  let walletRefunded = 0;
  const walletRecharge = 1000;

  // Initial wallet recharge payment + transaction
  const rechargePaymentId = 'pay-demo-recharge-01';
  const rechargeCreatedTs = Timestamp.fromMillis(nowMs - 240 * minMs);
  const rechargePayDoc: PaymentDoc = {
    id: rechargePaymentId,
    userId: studentUid,
    userName: studentAcc.displayName,
    purpose: 'WALLET_RECHARGE',
    method: 'RAZORPAY_TEST',
    status: 'PAID',
    amount: walletRecharge,
    gatewayOrderId: 'rzp_demo_order_01',
    gatewayPaymentId: 'rzp_demo_pay_01',
    isDemo: true,
    createdAt: rechargeCreatedTs,
    updatedAt: rechargeCreatedTs,
  };
  opsBatch.set(doc(db, 'payments', rechargePaymentId), rechargePayDoc);

  let runningBalance = walletRecharge;
  const rechargeTx: WalletTransactionDoc = {
    id: 'wtx-demo-recharge-01',
    userId: studentUid,
    type: 'RECHARGE',
    amount: walletRecharge,
    balanceAfter: runningBalance,
    referenceId: rechargePaymentId,
    description: 'Campus Wallet recharge via Razorpay Test',
    isDemo: true,
    createdAt: rechargeCreatedTs,
  };
  opsBatch.set(doc(db, 'wallet_transactions', rechargeTx.id), rechargeTx);

  for (let idx = 0; idx < specs.length; idx += 1) {
    const spec = specs[idx];
    const totalAmount = sumOrderAmount(spec.items);
    const createdAt = Timestamp.fromMillis(nowMs - spec.createdAgoMin * minMs);
    const updatedAt = Timestamp.fromMillis(
      nowMs -
        (spec.cancelledAgoMin ??
          spec.pickedUpAgoMin ??
          spec.readyAgoMin ??
          spec.preparingAgoMin ??
          spec.acceptedAgoMin ??
          spec.createdAgoMin) *
          minMs
    );

    const maxEta = spec.mode === 'ADVANCE' ? 30 : 12;
    const minEta = spec.mode === 'ADVANCE' ? 20 : 6;
    const paymentId = `pay-demo-${String(idx + 1).padStart(2, '0')}`;

    const orderDoc: OrderDoc = {
      id: spec.id,
      userId: studentUid,
      studentName: spec.studentName,
      tokenNumber: spec.tokenNumber,
      qrToken: qrMap.get(spec.id) ?? `DEMO-QR-${spec.tokenNumber}`,
      mode: spec.mode,
      orderChannel: spec.channel ?? 'ONLINE',
      items: spec.items,
      totalAmount,
      status: spec.status,
      shift: 1,
      paymentId,
      paymentMethod: spec.paymentMethod,
      paymentStatus: spec.paymentMethod === 'CASH' ? 'HOLD_CONFIRMED' : 'PAID',
      etaMinMinutes: minEta,
      etaMaxMinutes: maxEta,
      readyByTime: Timestamp.fromMillis(
        nowMs - spec.createdAgoMin * minMs + maxEta * minMs
      ),
      createdAt,
      updatedAt,
      isDemo: true,
      ...(spec.neededInMin !== undefined
        ? {
            neededByTime: Timestamp.fromMillis(nowMs + spec.neededInMin * minMs),
            advanceApprovalStatus: 'APPROVED',
            advanceApprovedBy: staffUid,
            advanceApprovedAt: Timestamp.fromMillis(
              nowMs - (spec.acceptedAgoMin ?? 20) * minMs
            ),
          }
        : {}),
      ...(spec.acceptedAgoMin !== undefined
        ? { acceptedAt: Timestamp.fromMillis(nowMs - spec.acceptedAgoMin * minMs) }
        : {}),
      ...(spec.preparingAgoMin !== undefined
        ? { preparingAt: Timestamp.fromMillis(nowMs - spec.preparingAgoMin * minMs) }
        : {}),
      ...(spec.readyAgoMin !== undefined
        ? {
            readyAt: Timestamp.fromMillis(nowMs - spec.readyAgoMin * minMs),
            expiresAt: Timestamp.fromMillis(
              nowMs - spec.readyAgoMin * minMs + 20 * minMs
            ),
          }
        : {}),
      ...(spec.pickedUpAgoMin !== undefined
        ? { pickedUpAt: Timestamp.fromMillis(nowMs - spec.pickedUpAgoMin * minMs) }
        : {}),
      ...(spec.cancelledAgoMin !== undefined
        ? {
            cancelledAt: Timestamp.fromMillis(nowMs - spec.cancelledAgoMin * minMs),
            cancelledBy: studentUid,
            cancelReason: spec.cancelReason ?? 'Student cancelled before preparation',
            refundId: 'ref-demo-01',
            refundStatus: 'REFUNDED',
          }
        : { refundStatus: 'NONE' }),
      ...(spec.status !== 'PLACED' ? { lastStatusChangedBy: staffUid } : {}),
    };

    opsBatch.set(doc(db, 'orders', spec.id), orderDoc);

    // Matching payment record
    const paymentDoc: PaymentDoc = {
      id: paymentId,
      userId: studentUid,
      userName: spec.studentName,
      purpose: 'ORDER_PAYMENT',
      method: spec.paymentMethod ?? 'CAMPUS_WALLET',
      status: spec.status === 'CANCELLED' ? 'REFUNDED' : 'PAID',
      amount: totalAmount,
      orderId: spec.id,
      tokenNumber: spec.tokenNumber,
      isDemo: true,
      createdAt,
      updatedAt,
    };
    opsBatch.set(doc(db, 'payments', paymentId), paymentDoc);

    // Track wallet ledger for orders assigned to demo student via CAMPUS_WALLET
    if (spec.paymentMethod === 'CAMPUS_WALLET') {
      walletSpent += totalAmount;
      runningBalance = Math.max(0, runningBalance - totalAmount);
      const debitTx: WalletTransactionDoc = {
        id: `wtx-demo-pay-${String(idx + 1).padStart(2, '0')}`,
        userId: studentUid,
        type: 'ORDER_PAYMENT',
        amount: totalAmount,
        balanceAfter: runningBalance,
        referenceId: spec.id,
        description: `Order payment ${spec.tokenNumber}`,
        isDemo: true,
        createdAt,
      };
      opsBatch.set(doc(db, 'wallet_transactions', debitTx.id), debitTx);
    }

    if (spec.status === 'CANCELLED') {
      walletRefunded += totalAmount;
      runningBalance += totalAmount;
      const refundTs = Timestamp.fromMillis(
        nowMs - (spec.cancelledAgoMin ?? 40) * minMs
      );
      const refundDoc: RefundDoc = {
        id: 'ref-demo-01',
        orderId: spec.id,
        tokenNumber: spec.tokenNumber,
        userId: studentUid,
        studentName: spec.studentName,
        paymentId,
        originalMethod: 'CAMPUS_WALLET',
        refundMethod: 'CAMPUS_WALLET',
        amount: totalAmount,
        reason: spec.cancelReason ?? 'Student cancelled before preparation',
        status: 'COMPLETED',
        processedBy: adminUid,
        processedByRole: 'admin',
        isDemo: true,
        createdAt: refundTs,
        updatedAt: refundTs,
      };
      opsBatch.set(doc(db, 'refunds', 'ref-demo-01'), refundDoc);

      const refundTx: WalletTransactionDoc = {
        id: 'wtx-demo-refund-01',
        userId: studentUid,
        type: 'REFUND',
        amount: totalAmount,
        balanceAfter: runningBalance,
        referenceId: 'ref-demo-01',
        description: `Instant refund for ${spec.tokenNumber}`,
        isDemo: true,
        createdAt: refundTs,
      };
      opsBatch.set(doc(db, 'wallet_transactions', refundTx.id), refundTx);
    }

    if (spec.status === 'READY') {
      const readyTs = Timestamp.fromMillis(nowMs - (spec.readyAgoMin ?? 2) * minMs);
      const displayDoc: CounterDisplayDoc = {
        orderId: spec.id,
        tokenNumber: spec.tokenNumber,
        mode: spec.mode,
        status: 'READY',
        readyAt: readyTs,
        expiresAt: Timestamp.fromMillis(
          nowMs - (spec.readyAgoMin ?? 2) * minMs + 20 * minMs
        ),
        isDemo: true,
        updatedAt: serverTimestamp() as unknown as Timestamp,
      };
      opsBatch.set(doc(db, 'counter_display', spec.id), displayDoc);
    }

    if (spec.readyAgoMin !== undefined) {
      readyOrdersCount += 1;
      totalReadyMinutes += Math.max(2, spec.createdAgoMin - spec.readyAgoMin);
    }

    if (
      spec.status === 'PLACED' ||
      spec.status === 'ACCEPTED' ||
      spec.status === 'PREPARING'
    ) {
      activeOrderCount += 1;
      totalPendingPrepMinutes += spec.items.reduce(
        (acc, item) => acc + Math.max(3, item.batchTimeMinutes || 4),
        0
      );
      for (const item of spec.items) {
        pendingQtyByItem[item.itemId] =
          (pendingQtyByItem[item.itemId] ?? 0) + item.qty;
      }
    }
  }

  // Demo student wallet snapshot
  const walletDoc: WalletDoc = {
    uid: studentUid,
    balance: runningBalance,
    totalRecharged: walletRecharge,
    totalSpent: walletSpent,
    totalRefunded: walletRefunded,
    lastPaymentId: rechargePaymentId,
    lastOrderId: 'ord-demo-15',
    lastRefundId: 'ref-demo-01',
    createdAt: serverTimestamp() as unknown as Timestamp,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  opsBatch.set(doc(db, 'wallets', studentUid), walletDoc);

  // 6 Food Waste entries (~18.0 kg total) + 4 Wastewater logs (320 L total)
  const wasteLogs: WasteLogDoc[] = [
    {
      id: 'wl-demo-food-01',
      date: todayKey,
      mealPeriod: 'BREAKFAST',
      category: 'PREP_WASTE',
      weightKg: 4.2,
      compostProducedKg: 1.5,
      destination: 'COMPOST',
      binTankCode: 'BIN-C1',
      co2SavedKg: Number((4.2 * 2.5).toFixed(1)),
      reason: 'Vegetable peels & potato trimmings from dosa masala prep',
      loggedBy: staffUid,
      loggedByName: staffAcc.displayName,
      loggedByRole: 'staff',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 190 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 190 * minMs),
    },
    {
      id: 'wl-demo-food-02',
      date: todayKey,
      mealPeriod: 'BREAKFAST',
      category: 'PREP_WASTE',
      weightKg: 3.5,
      compostProducedKg: 1.3,
      destination: 'COMPOST',
      binTankCode: 'BIN-C1',
      co2SavedKg: Number((3.5 * 2.5).toFixed(1)),
      reason: 'Steamed rice & idli batter station prep trimmings',
      loggedBy: staffUid,
      loggedByName: staffAcc.displayName,
      loggedByRole: 'staff',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 165 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 165 * minMs),
    },
    {
      id: 'wl-demo-food-03',
      date: todayKey,
      mealPeriod: 'BREAKFAST',
      category: 'PLATE_WASTE',
      weightKg: 2.8,
      compostProducedKg: 1.0,
      destination: 'VERMICOMPOST',
      binTankCode: 'BIN-C2',
      co2SavedKg: Number((2.8 * 2.5).toFixed(1)),
      reason: 'Morning student plate waste return bin',
      loggedBy: staffUid,
      loggedByName: staffAcc.displayName,
      loggedByRole: 'staff',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 140 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 140 * minMs),
    },
    {
      id: 'wl-demo-food-04',
      date: todayKey,
      mealPeriod: 'LUNCH',
      category: 'PLATE_WASTE',
      weightKg: 3.1,
      compostProducedKg: 1.1,
      destination: 'GARDEN',
      binTankCode: 'BIN-C2',
      co2SavedKg: Number((3.1 * 2.5).toFixed(1)),
      reason: 'Lunch thali rice & curry plate waste',
      loggedBy: staffUid,
      loggedByName: staffAcc.displayName,
      loggedByRole: 'staff',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 95 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 95 * minMs),
    },
    {
      id: 'wl-demo-food-05',
      date: todayKey,
      mealPeriod: 'LUNCH',
      category: 'SURPLUS_DONATED',
      weightKg: 2.6,
      compostProducedKg: 0.9,
      destination: 'COMPOST',
      binTankCode: 'BIN-C3',
      co2SavedKg: Number((2.6 * 2.8).toFixed(1)),
      reason: 'Unused cooked rice & dal redirected cleanly',
      loggedBy: staffUid,
      loggedByName: staffAcc.displayName,
      loggedByRole: 'staff',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 70 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 70 * minMs),
    },
    {
      id: 'wl-demo-food-06',
      date: todayKey,
      mealPeriod: 'SNACKS',
      category: 'PREP_WASTE',
      weightKg: 1.8,
      compostProducedKg: 0.8,
      destination: 'GARDEN',
      binTankCode: 'BIN-C3',
      co2SavedKg: Number((1.8 * 2.5).toFixed(1)),
      reason: 'Onion, tomato & coriander vegetable peels',
      loggedBy: staffUid,
      loggedByName: staffAcc.displayName,
      loggedByRole: 'staff',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 35 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 35 * minMs),
    },
    // 4 Wastewater Logs = 320 Litres total
    {
      id: 'wl-demo-water-01',
      date: todayKey,
      mealPeriod: 'BREAKFAST',
      category: 'OTHER',
      weightKg: 0,
      wastewaterLitres: 85,
      wastewaterTreatedLitres: 75,
      wastewaterReusedLitres: 70,
      destination: 'GARDEN',
      binTankCode: 'TANK-W1',
      co2SavedKg: 1.2,
      reason: 'Morning prep & steam vessel greywater metered',
      loggedBy: collectorUid,
      loggedByName: collectorAcc.displayName,
      loggedByRole: 'collector',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 175 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 175 * minMs),
    },
    {
      id: 'wl-demo-water-02',
      date: todayKey,
      mealPeriod: 'BREAKFAST',
      category: 'OTHER',
      weightKg: 0,
      wastewaterLitres: 95,
      wastewaterTreatedLitres: 85,
      wastewaterReusedLitres: 80,
      destination: 'GARDEN',
      binTankCode: 'TANK-W1',
      co2SavedKg: 1.4,
      reason: 'Vegetable wash & rice soak greywater filtration',
      loggedBy: collectorUid,
      loggedByName: collectorAcc.displayName,
      loggedByRole: 'collector',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 130 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 130 * minMs),
    },
    {
      id: 'wl-demo-water-03',
      date: todayKey,
      mealPeriod: 'LUNCH',
      category: 'OTHER',
      weightKg: 0,
      wastewaterLitres: 75,
      wastewaterTreatedLitres: 68,
      wastewaterReusedLitres: 64,
      destination: 'GARDEN',
      binTankCode: 'TANK-W2',
      co2SavedKg: 1.1,
      reason: 'Lunch dishwash line greywater recovery',
      loggedBy: collectorUid,
      loggedByName: collectorAcc.displayName,
      loggedByRole: 'collector',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 85 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 85 * minMs),
    },
    {
      id: 'wl-demo-water-04',
      date: todayKey,
      mealPeriod: 'SNACKS',
      category: 'OTHER',
      weightKg: 0,
      wastewaterLitres: 65,
      wastewaterTreatedLitres: 60,
      wastewaterReusedLitres: 56,
      destination: 'GARDEN',
      binTankCode: 'TANK-W2',
      co2SavedKg: 0.9,
      reason: 'Afternoon beverage counter rinse water recovery',
      loggedBy: collectorUid,
      loggedByName: collectorAcc.displayName,
      loggedByRole: 'collector',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 30 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 30 * minMs),
    },
  ];

  for (const log of wasteLogs) {
    opsBatch.set(doc(db, 'waste_logs', log.id), log);
  }

  // 2 RECEIVED collector pickups + 1 PENDING pickup task
  const pickups: WastePickupRequestDoc[] = [
    {
      id: 'wpr-demo-01',
      date: todayKey,
      requestedBy: staffUid,
      requestedByName: staffAcc.displayName,
      requestedByRole: 'staff',
      shift: 1,
      estimatedFoodWasteKg: 9.5,
      estimatedWastewaterLitres: 180,
      notes: 'Breakfast rice, vegetable peels & dishwash greywater tank',
      status: 'RECEIVED',
      assignedCollectorId: collectorUid,
      assignedCollectorName: collectorAcc.displayName,
      binTankCode: 'BIN-C1 / TANK-W1',
      destination: 'COMPOST',
      collectedFoodWasteKg: 9.2,
      collectedWastewaterLitres: 180,
      compostProducedKg: 3.4,
      wastewaterTreatedLitres: 160,
      wastewaterReusedLitres: 150,
      weightVarianceKg: 0.3,
      weightVariancePercent: 3.2,
      weightMismatchFlag: false,
      receivedAt: Timestamp.fromMillis(nowMs - 115 * minMs),
      collectedAt: Timestamp.fromMillis(nowMs - 115 * minMs),
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 150 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 115 * minMs),
    },
    {
      id: 'wpr-demo-02',
      date: todayKey,
      requestedBy: staffUid,
      requestedByName: staffAcc.displayName,
      requestedByRole: 'staff',
      shift: 1,
      estimatedFoodWasteKg: 8.5,
      estimatedWastewaterLitres: 140,
      notes: 'Lunch plate leftovers & second rinse tank',
      status: 'RECEIVED',
      assignedCollectorId: collectorUid,
      assignedCollectorName: collectorAcc.displayName,
      binTankCode: 'BIN-C2 / TANK-W2',
      destination: 'GARDEN',
      collectedFoodWasteKg: 8.8,
      collectedWastewaterLitres: 140,
      compostProducedKg: 3.2,
      wastewaterTreatedLitres: 128,
      wastewaterReusedLitres: 120,
      weightVarianceKg: 0.3,
      weightVariancePercent: 3.5,
      weightMismatchFlag: false,
      receivedAt: Timestamp.fromMillis(nowMs - 45 * minMs),
      collectedAt: Timestamp.fromMillis(nowMs - 45 * minMs),
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 80 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 45 * minMs),
    },
    {
      id: 'wpr-demo-03',
      date: todayKey,
      requestedBy: staffUid,
      requestedByName: staffAcc.displayName,
      requestedByRole: 'staff',
      shift: 1,
      estimatedFoodWasteKg: 3.2,
      estimatedWastewaterLitres: 45,
      notes: 'Evening snack prep bin staged at service bay',
      status: 'PENDING',
      binTankCode: 'BIN-C3',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 12 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 12 * minMs),
    },
  ];

  for (const pickup of pickups) {
    opsBatch.set(doc(db, 'waste_pickup_requests', pickup.id), pickup);
  }

  // Daily eco summary synced to the demo waste & orders
  const ecoSummary: DailyEcoSummaryDoc = {
    date: todayKey,
    totalWasteKg: 18,
    compostProducedKg: 3.4,
    vermicompostKg: 1.0,
    gardenMulchKg: 2.2,
    wastewaterCollectedLitres: 320,
    wastewaterTreatedLitres: 288,
    wastewaterReusedLitres: 270,
    surplusDonatedKg: 2.6,
    co2SavedKg: 50.4,
    totalOrdersCompleted: 3,
    zeroWasteBonusCount: 3,
    isDemo: true,
    updatedAt: Timestamp.fromMillis(nowMs - 10 * minMs),
  };
  opsBatch.set(doc(db, 'daily_eco_summaries', todayKey), ecoSummary);

  // Student ratings (4 believable ratings)
  const ratings: RatingDoc[] = [
    {
      id: 'rat-ord-demo-12',
      orderId: 'ord-demo-12',
      tokenNumber: `ML-${mm}${dd}-D112`,
      userId: studentUid,
      studentName: studentAcc.displayName,
      itemIds: ['item-masala-dosa', 'item-sweet-lassi'],
      itemNames: ['Masala Dosa', 'Sweet Lassi'],
      stars: 5,
      comment: 'Crisp masala dosa and chilled lassi ready in 9 minutes.',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 50 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 50 * minMs),
    },
    {
      id: 'rat-ord-demo-13',
      orderId: 'ord-demo-13',
      tokenNumber: `ML-${mm}${dd}-D113`,
      userId: studentUid,
      studentName: studentAcc.displayName,
      itemIds: ['item-rajma-chawal'],
      itemNames: ['Rajma Chawal'],
      stars: 4,
      comment: 'Hot and filling lunch portion, fast counter scan.',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 90 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 90 * minMs),
    },
    {
      id: 'rat-demo-poha',
      orderId: 'ord-demo-14',
      tokenNumber: `ML-${mm}${dd}-D114`,
      userId: studentUid,
      studentName: 'Nikhil Rao',
      itemIds: ['item-veg-thali'],
      itemNames: ['Veg Thali'],
      stars: 5,
      comment: 'Fresh rotis and zero wait with QR token.',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 120 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 120 * minMs),
    },
    {
      id: 'rat-demo-chai',
      orderId: 'ord-demo-09',
      tokenNumber: `ML-${mm}${dd}-D109`,
      userId: studentUid,
      studentName: 'Ananya Verma',
      itemIds: ['item-tea-chai', 'item-veg-maggi'],
      itemNames: ['Tea (Chai)', 'Veg Maggi'],
      stars: 5,
      comment: 'Best masala chai between lectures.',
      isDemo: true,
      createdAt: Timestamp.fromMillis(nowMs - 30 * minMs),
      updatedAt: Timestamp.fromMillis(nowMs - 30 * minMs),
    },
  ];

  for (const rating of ratings) {
    opsBatch.set(doc(db, 'ratings', rating.id), rating);
  }

  // 3 notifications per role (student, staff, collector, admin = 12 notifications)
  const notifSpecs: Array<{
    id: string;
    targetRole: NotificationTargetRole;
    recipientUid: string;
    eventType: NotificationDoc['eventType'];
    titleEn: string;
    titleHi: string;
    bodyEn: string;
    bodyHi: string;
    linkPath: string;
    agoMin: number;
    tokenNumber?: string;
    orderId?: string;
  }> = [
    // Student (3)
    {
      id: 'notif-demo-stu-01',
      targetRole: 'user',
      recipientUid: studentUid,
      eventType: 'READY',
      titleEn: `Token ML-${mm}${dd}-D109 is READY`,
      titleHi: `टोकन ML-${mm}${dd}-D109 तैयार है`,
      bodyEn: 'Collect your Veg Maggi & Tea (Chai) at Counter 1 within 20 min.',
      bodyHi: '20 मिनट में काउंटर 1 से अपना ऑर्डर प्राप्त करें।',
      linkPath: '/student/orders',
      agoMin: 3,
      tokenNumber: `ML-${mm}${dd}-D109`,
      orderId: 'ord-demo-09',
    },
    {
      id: 'notif-demo-stu-02',
      targetRole: 'user',
      recipientUid: studentUid,
      eventType: 'PREPARING',
      titleEn: `Advance Veg Biryani is Cooking`,
      titleHi: `एडवांस वेज बिरयानी बन रही है`,
      bodyEn: `Kitchen approved and started Token ML-${mm}${dd}-D107.`,
      bodyHi: `किचन ने टोकन ML-${mm}${dd}-D107 को स्वीकार कर लिया है।`,
      linkPath: '/student/orders',
      agoMin: 10,
      tokenNumber: `ML-${mm}${dd}-D107`,
      orderId: 'ord-demo-07',
    },
    {
      id: 'notif-demo-stu-03',
      targetRole: 'user',
      recipientUid: studentUid,
      eventType: 'CANCELLED_REFUND',
      titleEn: `₹120 Refunded to Campus Wallet`,
      titleHi: `₹120 कैंपस वॉलेट में वापस किए गए`,
      bodyEn: `Order ML-${mm}${dd}-D115 cancelled and credited instantly.`,
      bodyHi: `ऑर्डर ML-${mm}${dd}-D115 रद्द कर रिफंड कर दिया गया है।`,
      linkPath: '/student/wallet',
      agoMin: 42,
      tokenNumber: `ML-${mm}${dd}-D115`,
      orderId: 'ord-demo-15',
    },
    // Staff (3)
    {
      id: 'notif-demo-stf-01',
      targetRole: 'staff',
      recipientUid: staffUid,
      eventType: 'PLACED',
      titleEn: `New Order ML-${mm}${dd}-D101`,
      titleHi: `नया ऑर्डर ML-${mm}${dd}-D101`,
      bodyEn: 'Masala Dosa + Tea (Chai) queued at Counter 1.',
      bodyHi: 'मसाला डोसा और चाय कतार में है।',
      linkPath: '/staff',
      agoMin: 2,
      tokenNumber: `ML-${mm}${dd}-D101`,
      orderId: 'ord-demo-01',
    },
    {
      id: 'notif-demo-stf-02',
      targetRole: 'staff',
      recipientUid: staffUid,
      eventType: 'ACCEPTED',
      titleEn: `Advance Order ML-${mm}${dd}-D107 Approved`,
      titleHi: `एडवांस ऑर्डर ML-${mm}${dd}-D107 स्वीकृत`,
      bodyEn: 'Veg Biryani prep batch active for midday pickup.',
      bodyHi: 'वेज बिरयानी का बैच शुरू हो गया है।',
      linkPath: '/staff',
      agoMin: 22,
      tokenNumber: `ML-${mm}${dd}-D107`,
      orderId: 'ord-demo-07',
    },
    {
      id: 'notif-demo-stf-03',
      targetRole: 'staff',
      recipientUid: staffUid,
      eventType: 'WASTE_RECEIVED',
      titleEn: 'Collector Received Lunch Compost Bin',
      titleHi: 'कलेक्टर ने लंच कंपोस्ट बिन प्राप्त किया',
      bodyEn: '8.8 kg food waste & 140 L greywater verified at eco yard.',
      bodyHi: '8.8 किग्रा भोजन अपशिष्ट और 140 ली ग्रेवाटर सत्यापित।',
      linkPath: '/staff',
      agoMin: 45,
    },
    // Collector (3)
    {
      id: 'notif-demo-col-01',
      targetRole: 'collector',
      recipientUid: collectorUid,
      eventType: 'WASTE_PICKUP',
      titleEn: 'New Pickup Task: BIN-C3',
      titleHi: 'नया पिकअप कार्य: BIN-C3',
      bodyEn: 'Evening snack prep waste (3.2 kg + 45 L) ready at service bay.',
      bodyHi: 'सर्विस बे पर 3.2 किग्रा और 45 ली अपशिष्ट तैयार है।',
      linkPath: '/collector',
      agoMin: 12,
    },
    {
      id: 'notif-demo-col-02',
      targetRole: 'collector',
      recipientUid: collectorUid,
      eventType: 'WASTE_RECEIVED',
      titleEn: 'Pickup #2 Logged to Garden Mulch',
      titleHi: 'पिकअप #2 गार्डन मल्च में दर्ज',
      bodyEn: '120 L treated greywater routed to campus botanical beds.',
      bodyHi: '120 लीटर उपचारित जल कैंपस बगीचे में भेजा गया।',
      linkPath: '/collector',
      agoMin: 45,
    },
    {
      id: 'notif-demo-col-03',
      targetRole: 'collector',
      recipientUid: collectorUid,
      eventType: 'WASTE_RECEIVED',
      titleEn: 'Morning Compost Cycle Verified',
      titleHi: 'सुबह का कंपोस्ट चक्र सत्यापित',
      bodyEn: '9.2 kg prep peels added to Pit #1.',
      bodyHi: '9.2 किग्रा छिलके कंपोस्ट पिट #1 में डाले गए।',
      linkPath: '/collector',
      agoMin: 115,
    },
    // Admin (3)
    {
      id: 'notif-demo-adm-01',
      targetRole: 'admin',
      recipientUid: adminUid,
      eventType: 'CANCELLED_REFUND',
      titleEn: `Auto-Refund Processed (ML-${mm}${dd}-D115)`,
      titleHi: `ऑटो-रिफंड पूर्ण (ML-${mm}${dd}-D115)`,
      bodyEn: '₹120 credited back to Aarav Sharma campus wallet.',
      bodyHi: '₹120 छात्र के कैंपस वॉलेट में वापस किए गए।',
      linkPath: '/admin',
      agoMin: 42,
      tokenNumber: `ML-${mm}${dd}-D115`,
      orderId: 'ord-demo-15',
    },
    {
      id: 'notif-demo-adm-02',
      targetRole: 'admin',
      recipientUid: adminUid,
      eventType: 'WASTE_RECEIVED',
      titleEn: 'Daily Sustainability Target On Track',
      titleHi: 'दैनिक स्थिरता लक्ष्य प्रगति पर',
      bodyEn: '18.0 kg food composted and 270 L water reused today.',
      bodyHi: 'आज 18.0 किग्रा कंपोस्ट और 270 ली जल पुनर्चक्रित।',
      linkPath: '/sustainability',
      agoMin: 45,
    },
    {
      id: 'notif-demo-adm-03',
      targetRole: 'admin',
      recipientUid: adminUid,
      eventType: 'WASTE_PICKUP',
      titleEn: 'Evening Service Bay Bin Queued',
      titleHi: 'शाम का सर्विस बे बिन कतार में',
      bodyEn: 'Collector notified for BIN-C3 pickup.',
      bodyHi: 'BIN-C3 पिकअप के लिए कलेक्टर को सूचित किया गया।',
      linkPath: '/admin',
      agoMin: 12,
    },
  ];

  for (const n of notifSpecs) {
    const ts = Timestamp.fromMillis(nowMs - n.agoMin * minMs);
    const eventId = `evt-${n.id}`;
    const eventDoc: NotificationEventDoc = {
      id: eventId,
      dedupeKey: `demo-${n.id}`,
      eventType: n.eventType,
      targetRole: n.targetRole,
      recipientUid: n.recipientUid,
      ...(n.orderId ? { orderId: n.orderId } : {}),
      ...(n.tokenNumber ? { tokenNumber: n.tokenNumber } : {}),
      linkPath: n.linkPath,
      titleEn: n.titleEn,
      titleHi: n.titleHi,
      bodyEn: n.bodyEn,
      bodyHi: n.bodyHi,
      deliveryStatus: 'SENT',
      retryCount: 0,
      maxRetries: 3,
      createdBy: adminUid,
      isDemo: true,
      createdAt: ts,
      updatedAt: ts,
    };
    opsBatch.set(doc(db, 'notification_events', eventId), eventDoc);

    const notifDoc: NotificationDoc = {
      id: n.id,
      eventId,
      eventType: n.eventType,
      targetRole: n.targetRole,
      userId: n.recipientUid,
      ...(n.orderId ? { orderId: n.orderId } : {}),
      ...(n.tokenNumber ? { tokenNumber: n.tokenNumber } : {}),
      linkPath: n.linkPath,
      titleEn: n.titleEn,
      titleHi: n.titleHi,
      bodyEn: n.bodyEn,
      bodyHi: n.bodyHi,
      isRead: false,
      isDemo: true,
      createdAt: ts,
    };
    opsBatch.set(doc(db, 'notifications', n.id), notifDoc);
  }

  // Seed audit log entry
  const auditDoc: AuditLogDoc = {
    id: 'aud-demo-01',
    actorId: adminUid,
    actorName: adminName,
    actorRole: 'admin',
    action: 'SETTINGS_UPDATED',
    targetCollection: 'orders',
    targetId: 'demo-seed',
    summary: 'Seeded faculty demo dataset (15 today orders, 18 kg food waste, 320 L wastewater)',
    isDemo: true,
    createdAt: Timestamp.fromMillis(nowMs - 1 * minMs),
  };
  opsBatch.set(doc(db, 'audit_logs', auditDoc.id), auditDoc);

  // Update public_metrics & queue_state
  const metricsDoc: PublicMetricsDoc = {
    id: 'canteen',
    totalOrders: specs.length,
    readyOrdersCount,
    totalReadyMinutes,
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  opsBatch.set(doc(db, 'public_metrics', 'canteen'), metricsDoc);

  const queueDoc: QueueStateDoc = {
    id: 'live',
    activeOrderCount,
    totalPendingPrepMinutes,
    pendingQtyByItem,
    queueStatus: 'ACCEPTING',
    updatedAt: serverTimestamp() as unknown as Timestamp,
  };
  opsBatch.set(doc(db, 'queue_state', 'live'), queueDoc);

  await opsBatch.commit();

  return {
    deletedDocs,
    seededOrders: specs.length,
    seededWasteLogs: wasteLogs.length,
    seededPickups: pickups.length,
    seededRatings: ratings.length,
    seededNotifications: notifSpecs.length,
  };
}
