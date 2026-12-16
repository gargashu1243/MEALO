'use client';

import { initializeApp, getApps } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, firebaseConfig } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import { emitNotificationEvent } from '@/lib/firebase/notificationService';
import {
  generateSequentialRoleCode,
  generateTemporaryPassword,
  getRoleHomePath,
  normalizeUserProfile,
  PENDING_APPROVAL_MESSAGE,
  resolveLoginEmail,
  validateSelfRegistration,
  validateStaffProvision,
  type CampusShift,
} from '@/lib/domain/auth';
import type {
  AccountStatus,
  AuditLogDoc,
  CollectorDoc,
  SelfRegistrationRole,
  StaffDoc,
  StudentDoc,
  UserDoc,
  UserRole,
} from '@/types/firestore';

function createRandomId(prefix: string): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    ''
  );
  return `${prefix}-${hex}`;
}

let registrationInProgress = false;

export function isRegistrationInProgress(): boolean {
  return registrationInProgress;
}

function isPermissionDeniedError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code?: unknown }).code ?? '');
    if (code === 'permission-denied' || code.endsWith('/permission-denied')) {
      return true;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes('missing or insufficient permissions');
}

function getSecondaryAuth() {
  const existing = getApps().find((a) => a.name === 'mealo-provisioning');
  const secondaryApp =
    existing ?? initializeApp(firebaseConfig, 'mealo-provisioning');
  return getAuth(secondaryApp);
}

export async function syncServerSessionCookie(
  user: FirebaseUser,
  forceRefresh = false
): Promise<{
  authenticated: boolean;
  role?: UserRole;
  status?: string;
  blocked?: boolean;
  pending?: boolean;
  rejected?: boolean;
  rejectionReason?: string;
  needsRegistration?: boolean;
  cookieBlocked?: boolean;
  error?: string;
}> {
  const idToken = await user.getIdToken(forceRefresh);
  const res = await fetch('/api/auth/session', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });

  if (res.status === 403) {
    const errBody = (await res.json().catch(() => ({}))) as {
      blocked?: boolean;
      pending?: boolean;
      rejected?: boolean;
      rejectionReason?: string;
      status?: string;
      error?: string;
    };
    return {
      authenticated: false,
      blocked: Boolean(errBody.blocked),
      pending: Boolean(errBody.pending),
      rejected: Boolean(errBody.rejected),
      rejectionReason: errBody.rejectionReason,
      status: errBody.status,
      error: errBody.error,
    };
  }
  if (res.status === 404) {
    return { authenticated: false, needsRegistration: true };
  }
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errBody.error || `Failed to synchronize verified session (${res.status})`
    );
  }
  const data = (await res.json()) as {
    authenticated: boolean;
    role: UserRole;
    status: string;
  };

  if (data.authenticated) {
    const checkRes = await fetch('/api/auth/session', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    }).catch(() => null);
    if (checkRes && checkRes.ok) {
      const checkJson = (await checkRes.json().catch(() => null)) as {
        valid?: boolean;
      } | null;
      if (checkJson && checkJson.valid === false) {
        return {
          authenticated: false,
          cookieBlocked: true,
          error:
            'Your browser blocked the login cookie in this embedded frame. Open Mealo in a new tab or enable cookies for this site, then sign in again.',
        };
      }
    }
  }

  return data;
}

export async function clearServerSessionCookie(): Promise<void> {
  await fetch('/api/auth/session', {
    method: 'DELETE',
    credentials: 'include',
    cache: 'no-store',
  });
}

export async function registerAccount(params: {
  role: SelfRegistrationRole;
  name: string;
  email: string;
  phone: string;
  shift: CampusShift;
  collegeId?: string;
  departmentOrZone?: string;
  password?: string;
  preferredLang: 'en' | 'hi';
  existingUser?: FirebaseUser | null;
}): Promise<{ uid: string; role: SelfRegistrationRole; status: AccountStatus }> {
  const rawRole = params.role as string;
  if (rawRole !== 'student' && rawRole !== 'staff' && rawRole !== 'collector') {
    throw new Error('Admin accounts cannot be created from self-registration.');
  }

  const validation = validateSelfRegistration({
    role: params.role,
    name: params.name,
    email: params.email,
    phone: params.phone,
    shift: params.shift,
    collegeId: params.collegeId,
    departmentOrZone: params.departmentOrZone,
    password: params.password,
    requirePassword: !params.existingUser,
  });

  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0];
    throw new Error(firstErr || 'Please check your registration details.');
  }

  const cleanName = params.name.trim();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanPhone = params.phone.trim().replace(/[\s\-()]/g, '');
  const cleanCollegeId = (params.collegeId ?? '').trim();
  const cleanDeptOrZone = (params.departmentOrZone ?? '').trim();

  let firebaseUser = params.existingUser ?? null;
  let createdFreshAuthUser = false;
  registrationInProgress = true;

  try {
    if (!firebaseUser) {
      if (!params.password) {
        throw new Error('Password is required for email registration.');
      }
      const cred = await createUserWithEmailAndPassword(
        auth,
        cleanEmail,
        params.password
      );
      firebaseUser = cred.user;
      createdFreshAuthUser = true;
      await updateProfile(firebaseUser, { displayName: cleanName });
    }

    const uid = firebaseUser.uid;
    const resolvedEmail = firebaseUser.email?.toLowerCase() || cleanEmail;

    if (params.role === 'student') {
      const writeStudentBatch = async (legacyCompatible: boolean) => {
        const batch = writeBatch(db);
        if (legacyCompatible) {
          batch.set(doc(db, 'users', uid), {
            uid,
            role: 'student',
            displayName: cleanName,
            status: 'ACTIVE',
            preferredLang: params.preferredLang,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'students', uid), {
            uid,
            name: cleanName,
            collegeId: cleanCollegeId,
            email: resolvedEmail,
            shift: params.shift,
            phone: cleanPhone,
            status: 'ACTIVE',
            ecoPoints: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'users', uid), {
            uid,
            role: 'student',
            requestedRole: 'student',
            displayName: cleanName,
            email: resolvedEmail,
            phone: cleanPhone,
            status: 'approved',
            preferredLang: params.preferredLang,
            collegeId: cleanCollegeId,
            shift: params.shift,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'students', uid), {
            uid,
            name: cleanName,
            collegeId: cleanCollegeId,
            email: resolvedEmail,
            shift: params.shift,
            phone: cleanPhone,
            status: 'approved',
            ecoPoints: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'users', uid, 'private', 'profile'), {
          uid,
          email: resolvedEmail,
          collegeId: cleanCollegeId,
          phone: cleanPhone,
          fcmTokens: [],
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
      };

      try {
        await writeStudentBatch(false);
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          try {
            await writeStudentBatch(true);
          } catch (fallbackErr) {
            if (createdFreshAuthUser) {
              await firebaseUser.delete().catch(() => undefined);
              await signOut(auth).catch(() => undefined);
            }
            handleFirestoreError(
              fallbackErr,
              OperationType.WRITE,
              `students/${uid}`
            );
          }
        } else {
          if (createdFreshAuthUser) {
            await firebaseUser.delete().catch(() => undefined);
            await signOut(auth).catch(() => undefined);
          }
          handleFirestoreError(err, OperationType.WRITE, `students/${uid}`);
        }
      }

      const synced = await syncServerSessionCookie(firebaseUser);
      if (!synced.authenticated) {
        throw new Error(synced.error || 'Unable to activate student session.');
      }

      return { uid, role: 'student', status: 'approved' };
    }

    // Staff or Eco Collector: created as 'pending' and cannot log in until approved by Admin
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid), {
      uid,
      role: params.role,
      requestedRole: params.role,
      displayName: cleanName,
      email: resolvedEmail,
      phone: cleanPhone,
      status: 'pending',
      preferredLang: params.preferredLang,
      department: cleanDeptOrZone,
      shift: params.shift,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'users', uid, 'private', 'profile'), {
      uid,
      email: resolvedEmail,
      phone: cleanPhone,
      fcmTokens: [],
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
    } catch (err) {
      if (createdFreshAuthUser) {
        await firebaseUser.delete().catch(() => undefined);
        await signOut(auth).catch(() => undefined);
      }
      if (isPermissionDeniedError(err)) {
        throw new Error(
          'Unable to submit your registration right now. Please ask a canteen administrator to create your account.'
        );
      }
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }

    await clearServerSessionCookie().catch(() => undefined);
    await signOut(auth).catch(() => undefined);

    return { uid, role: params.role, status: 'pending' };
  } finally {
    registrationInProgress = false;
  }
}

export async function signInWithIdentifierAndPassword(params: {
  identifier: string;
  password: string;
  selectedRole: UserRole;
}): Promise<{ user: FirebaseUser; role: UserRole }> {
  const resolvedEmail = resolveLoginEmail(
    params.identifier,
    params.selectedRole
  );
  const cred = await signInWithEmailAndPassword(
    auth,
    resolvedEmail,
    params.password
  );

  const synced = await syncServerSessionCookie(cred.user);
  if (synced.pending) {
    await signOut(auth).catch(() => undefined);
    throw new Error(PENDING_APPROVAL_MESSAGE);
  }
  if (synced.rejected) {
    await signOut(auth).catch(() => undefined);
    throw new Error(
      synced.rejectionReason
        ? `Your account request was rejected: ${synced.rejectionReason}`
        : 'Your account request was rejected by an administrator.'
    );
  }
  if (synced.blocked) {
    await signOut(auth).catch(() => undefined);
    throw new Error('Your account has been blocked by an administrator.');
  }
  if (!synced.authenticated || !synced.role) {
    await signOut(auth).catch(() => undefined);
    throw new Error(
      synced.error ||
        'No Mealo profile found for this account. Please register first.'
    );
  }

  return { user: cred.user, role: synced.role };
}

async function getNextSequentialRoleCode(
  role: 'staff' | 'collector'
): Promise<string> {
  const [usersSnap, roleSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), limit(200))),
    getDocs(
      query(
        collection(db, role === 'staff' ? 'staff' : 'collectors'),
        limit(200)
      )
    ),
  ]);

  const codes: Array<string | undefined> = [];
  for (const d of usersSnap.docs) {
    const data = d.data() as Partial<UserDoc>;
    codes.push(role === 'staff' ? data.staffCode : data.collectorCode);
  }
  for (const d of roleSnap.docs) {
    if (role === 'staff') {
      codes.push((d.data() as Partial<StaffDoc>).staffId);
    } else {
      codes.push((d.data() as Partial<CollectorDoc>).collectorId);
    }
  }

  return generateSequentialRoleCode(role, codes);
}

export async function adminCreateStaffOrCollector(params: {
  role: 'staff' | 'collector';
  name: string;
  departmentOrZone: string;
  shift: CampusShift;
  email?: string;
  phone?: string;
  tempPassword?: string;
  actorUid: string;
}): Promise<{
  uid: string;
  generatedId: string;
  loginEmail: string;
  tempPassword: string;
}> {
  const validation = validateStaffProvision({
    role: params.role,
    name: params.name,
    departmentOrZone: params.departmentOrZone,
    shift: params.shift,
    email: params.email,
    phone: params.phone,
    tempPassword: params.tempPassword,
  });

  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0];
    throw new Error(firstErr || 'Invalid staff/collector details.');
  }

  const generatedId = await getNextSequentialRoleCode(params.role);
  const tempPassword =
    params.tempPassword && params.tempPassword.trim().length >= 8
      ? params.tempPassword.trim()
      : generateTemporaryPassword(12);
  const cleanName = params.name.trim();
  const cleanDept = params.departmentOrZone.trim();
  const cleanPhone = params.phone?.trim().replace(/[\s\-()]/g, '') || '';
  const loginEmail = params.email?.trim()
    ? params.email.trim().toLowerCase()
    : resolveLoginEmail(generatedId, params.role);

  const secondaryAuth = getSecondaryAuth();
  await setPersistence(secondaryAuth, inMemoryPersistence);

  const cred = await createUserWithEmailAndPassword(
    secondaryAuth,
    loginEmail,
    tempPassword
  );
  const newUid = cred.user.uid;
  await updateProfile(cred.user, { displayName: cleanName });
  await signOut(secondaryAuth);

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', newUid), {
    uid: newUid,
    role: params.role,
    requestedRole: params.role,
    displayName: cleanName,
    email: loginEmail,
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    status: 'approved',
    preferredLang: 'en',
    ...(params.role === 'staff'
      ? { staffCode: generatedId }
      : { collectorCode: generatedId }),
    shift: params.shift,
    department: cleanDept,
    mustChangePassword: true,
    approvedBy: params.actorUid,
    approvedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', newUid, 'private', 'profile'), {
    uid: newUid,
    email: loginEmail,
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    fcmTokens: [],
    updatedAt: serverTimestamp(),
  });

  if (params.role === 'staff') {
    batch.set(doc(db, 'staff', newUid), {
      uid: newUid,
      staffId: generatedId,
      name: cleanName,
      email: loginEmail,
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      department: cleanDept,
      shift: params.shift,
      status: 'approved',
      mustChangePassword: true,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'collectors', newUid), {
      uid: newUid,
      collectorId: generatedId,
      name: cleanName,
      email: loginEmail,
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      zone: cleanDept,
      shift: params.shift,
      status: 'approved',
      mustChangePassword: true,
      createdBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const logId = createRandomId('aud');
  batch.set(doc(db, 'audit_logs', logId), {
    id: logId,
    actorId: params.actorUid,
    actorRole: 'admin',
    action:
      params.role === 'staff'
        ? 'STAFF_ACCOUNT_CREATED'
        : 'COLLECTOR_ACCOUNT_CREATED',
    targetCollection: params.role === 'staff' ? 'staff' : 'collectors',
    targetId: newUid,
    summary: `Created approved ${params.role} account ${generatedId} (${cleanName})`,
    afterStatus: 'approved',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      params.role === 'staff' ? `staff/${newUid}` : `collectors/${newUid}`
    );
  }

  return {
    uid: newUid,
    generatedId,
    loginEmail,
    tempPassword,
  };
}

export async function adminApprovePendingUser(params: {
  targetUser: UserDoc;
  actorUid: string;
}): Promise<{ generatedId: string }> {
  const { targetUser, actorUid } = params;
  const targetRole =
    targetUser.requestedRole === 'collector' || targetUser.role === 'collector'
      ? 'collector'
      : targetUser.requestedRole === 'staff' || targetUser.role === 'staff'
        ? 'staff'
        : null;

  if (!targetRole) {
    throw new Error('Only pending Staff or Eco Collector accounts can be approved here.');
  }

  const generatedId =
    targetRole === 'staff'
      ? targetUser.staffCode || (await getNextSequentialRoleCode('staff'))
      : targetUser.collectorCode ||
        (await getNextSequentialRoleCode('collector'));

  const cleanEmail =
    targetUser.email?.trim().toLowerCase() ||
    resolveLoginEmail(generatedId, targetRole);
  const cleanDept =
    targetUser.department?.trim() ||
    (targetRole === 'staff' ? 'Main Counter' : 'Campus Zone');
  const shift: CampusShift = targetUser.shift === 2 ? 2 : 1;

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    role: targetRole,
    status: 'approved',
    ...(targetRole === 'staff'
      ? { staffCode: generatedId }
      : { collectorCode: generatedId }),
    approvedAt: serverTimestamp(),
    approvedBy: actorUid,
    updatedAt: serverTimestamp(),
  });

  if (targetRole === 'staff') {
    batch.set(
      doc(db, 'staff', targetUser.uid),
      {
        uid: targetUser.uid,
        staffId: generatedId,
        name: targetUser.displayName,
        email: cleanEmail,
        ...(targetUser.phone ? { phone: targetUser.phone } : {}),
        department: cleanDept,
        shift,
        status: 'approved',
        mustChangePassword: false,
        createdBy: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } else {
    batch.set(
      doc(db, 'collectors', targetUser.uid),
      {
        uid: targetUser.uid,
        collectorId: generatedId,
        name: targetUser.displayName,
        email: cleanEmail,
        ...(targetUser.phone ? { phone: targetUser.phone } : {}),
        zone: cleanDept,
        shift,
        status: 'approved',
        mustChangePassword: false,
        createdBy: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  const logId = createRandomId('aud');
  batch.set(doc(db, 'audit_logs', logId), {
    id: logId,
    actorId: actorUid,
    actorRole: 'admin',
    action: 'ACCOUNT_APPROVED',
    targetCollection: 'users',
    targetId: targetUser.uid,
    summary: `Approved ${targetRole} ${targetUser.displayName} with ID ${generatedId}`,
    beforeStatus: targetUser.status,
    afterStatus: 'approved',
    newValue: generatedId,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }

  await emitNotificationEvent({
    eventType: 'ACCOUNT_APPROVED',
    actorUid,
    recipientUid: targetUser.uid,
    targetRole: 'user',
    variables: {
      name: targetUser.displayName,
      roleLabel: targetRole === 'staff' ? 'Kitchen Staff' : 'Eco Collector',
      roleCode: generatedId,
    },
    linkPath: getRoleHomePath(targetRole),
  });

  return { generatedId };
}

export async function adminRejectPendingUser(params: {
  targetUser: UserDoc;
  reason: string;
  actorUid: string;
}): Promise<void> {
  const { targetUser, reason, actorUid } = params;
  const cleanReason = reason.trim();
  if (cleanReason.length < 3 || cleanReason.length > 240) {
    throw new Error('Provide a rejection reason (3–240 characters).');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    status: 'rejected',
    rejectionReason: cleanReason,
    rejectedAt: serverTimestamp(),
    rejectedBy: actorUid,
    updatedAt: serverTimestamp(),
  });

  const logId = createRandomId('aud');
  batch.set(doc(db, 'audit_logs', logId), {
    id: logId,
    actorId: actorUid,
    actorRole: 'admin',
    action: 'ACCOUNT_REJECTED',
    targetCollection: 'users',
    targetId: targetUser.uid,
    summary: `Rejected ${targetUser.role} signup for ${targetUser.displayName}`,
    beforeStatus: targetUser.status,
    afterStatus: 'rejected',
    reason: cleanReason,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }

  await emitNotificationEvent({
    eventType: 'ACCOUNT_REJECTED',
    actorUid,
    recipientUid: targetUser.uid,
    targetRole: 'user',
    variables: {
      name: targetUser.displayName,
      reason: cleanReason,
    },
    linkPath: '/login',
  });
}

export async function adminToggleUserBlocked(params: {
  targetUser: UserDoc;
  block: boolean;
  actorUid: string;
}): Promise<void> {
  const { targetUser, block, actorUid } = params;
  if (targetUser.uid === actorUid) {
    throw new Error('Administrators cannot block their own active account.');
  }

  const nextStatus: AccountStatus = block ? 'blocked' : 'approved';
  const prevStatus = targetUser.status;

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', targetUser.uid), {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });

  if (targetUser.role === 'student') {
    const ref = doc(db, 'students', targetUser.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      batch.update(ref, { status: nextStatus, updatedAt: serverTimestamp() });
    }
  } else if (targetUser.role === 'staff') {
    const ref = doc(db, 'staff', targetUser.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      batch.update(ref, { status: nextStatus, updatedAt: serverTimestamp() });
    }
  } else if (targetUser.role === 'collector') {
    const ref = doc(db, 'collectors', targetUser.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      batch.update(ref, { status: nextStatus, updatedAt: serverTimestamp() });
    }
  }

  const logId = createRandomId('aud');
  batch.set(doc(db, 'audit_logs', logId), {
    id: logId,
    actorId: actorUid,
    actorRole: 'admin',
    action: 'USER_STATUS_CHANGED',
    targetCollection: 'users',
    targetId: targetUser.uid,
    summary: `${block ? 'Blocked' : 'Unblocked'} ${targetUser.role} ${targetUser.displayName}`,
    beforeStatus: prevStatus,
    afterStatus: nextStatus,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function fetchAdminDirectory(): Promise<{
  users: UserDoc[];
  students: StudentDoc[];
  staff: StaffDoc[];
  collectors: CollectorDoc[];
  auditLogs: AuditLogDoc[];
}> {
  const listWithPath = async <T>(
    colName: 'users' | 'students' | 'staff' | 'collectors' | 'audit_logs',
    q: ReturnType<typeof query>,
    mapper: (docSnap: { id: string; data: () => unknown }) => T
  ): Promise<T[]> => {
    try {
      const snap = await getDocs(q);
      return snap.docs.map((d) => mapper({ id: d.id, data: () => d.data() }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
  };

  const [users, students, staff, collectors, auditLogs] = await Promise.all([
    listWithPath('users', query(collection(db, 'users'), limit(150)), (d) =>
      normalizeUserProfile(d.data() as Record<string, unknown>, d.id)
    ),
    listWithPath(
      'students',
      query(collection(db, 'students'), limit(150)),
      (d) => d.data() as StudentDoc
    ),
    listWithPath('staff', query(collection(db, 'staff'), limit(150)), (d) =>
      d.data() as StaffDoc
    ),
    listWithPath(
      'collectors',
      query(collection(db, 'collectors'), limit(150)),
      (d) => d.data() as CollectorDoc
    ),
    listWithPath(
      'audit_logs',
      query(
        collection(db, 'audit_logs'),
        orderBy('createdAt', 'desc'),
        limit(40)
      ),
      (d) => d.data() as AuditLogDoc
    ),
  ]);

  return { users, students, staff, collectors, auditLogs };
}

export async function fetchRoleProfile<T>(
  collectionName: 'students' | 'staff' | 'collectors',
  uid: string
): Promise<T | null> {
  try {
    const snap = await getDoc(doc(db, collectionName, uid));
    return snap.exists() ? (snap.data() as T) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${collectionName}/${uid}`);
  }
}

export async function completeTemporaryPasswordChange(
  newPassword: string,
  role: 'staff' | 'collector'
): Promise<void> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('No authenticated user session.');
  }
  await updatePassword(current, newPassword);

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', current.uid), {
    mustChangePassword: false,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, role === 'staff' ? 'staff' : 'collectors', current.uid), {
    mustChangePassword: false,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${current.uid}`);
  }
}
