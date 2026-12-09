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
import {
  generateRoleCode,
  generateTemporaryPassword,
  resolveLoginEmail,
  type CampusShift,
} from '@/lib/domain/auth';
import type {
  AuditLogDoc,
  CollectorDoc,
  StaffDoc,
  StudentDoc,
  UserDoc,
  UserRole,
} from '@/types/firestore';

export const BOOTSTRAP_ADMIN_EMAIL = 'gargashu148@gmail.com';

function createRandomId(prefix: string): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
    ''
  );
  return `${prefix}-${hex}`;
}

function getSecondaryAuth() {
  const existing = getApps().find((a) => a.name === 'mealo-provisioning');
  const secondaryApp =
    existing ?? initializeApp(firebaseConfig, 'mealo-provisioning');
  return getAuth(secondaryApp);
}

export async function syncServerSessionCookie(user: FirebaseUser): Promise<{
  authenticated: boolean;
  role?: UserRole;
  status?: string;
  blocked?: boolean;
  needsRegistration?: boolean;
}> {
  const idToken = await user.getIdToken(true);
  const res = await fetch('/api/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });

  if (res.status === 403) {
    return { authenticated: false, blocked: true };
  }
  if (res.status === 404) {
    return { authenticated: false, needsRegistration: true };
  }
  if (!res.ok) {
    throw new Error('Failed to synchronize verified session');
  }
  const data = (await res.json()) as {
    authenticated: boolean;
    role: UserRole;
    status: string;
  };
  return data;
}

export async function clearServerSessionCookie(): Promise<void> {
  await fetch('/api/auth/session', { method: 'DELETE' });
}

export async function bootstrapAdminRecordIfNeeded(
  firebaseUser: FirebaseUser
): Promise<UserDoc | null> {
  if (
    !firebaseUser.emailVerified ||
    firebaseUser.email?.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL
  ) {
    return null;
  }

  const userRef = doc(db, 'users', firebaseUser.uid);
  try {
    const existing = await getDoc(userRef);
    if (existing.exists()) {
      return existing.data() as UserDoc;
    }

    const batch = writeBatch(db);
    batch.set(userRef, {
      uid: firebaseUser.uid,
      role: 'admin',
      displayName: firebaseUser.displayName || 'Canteen Admin',
      status: 'ACTIVE',
      preferredLang: 'en',
      department: 'Administration',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'admins', firebaseUser.uid), {
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      grantedBy: 'system-bootstrap',
      createdAt: serverTimestamp(),
    });
    await batch.commit();

    const createdSnap = await getDoc(userRef);
    return createdSnap.exists() ? (createdSnap.data() as UserDoc) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
  }
}

export async function registerStudentAccount(params: {
  name: string;
  collegeId: string;
  email: string;
  shift: CampusShift;
  phone: string;
  password?: string;
  preferredLang: 'en' | 'hi';
  existingUser?: FirebaseUser | null;
}): Promise<{ uid: string; role: UserRole }> {
  const cleanName = params.name.trim();
  const cleanCollegeId = params.collegeId.trim();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanPhone = params.phone.trim();

  let firebaseUser = params.existingUser ?? null;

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
    await updateProfile(firebaseUser, { displayName: cleanName });
  }

  const uid = firebaseUser.uid;
  const batch = writeBatch(db);

  batch.set(doc(db, 'users', uid), {
    uid,
    role: 'student',
    displayName: cleanName,
    status: 'ACTIVE',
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
    email: firebaseUser.email?.toLowerCase() || cleanEmail,
    shift: params.shift,
    phone: cleanPhone,
    status: 'ACTIVE',
    ecoPoints: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid, 'private', 'profile'), {
    uid,
    email: firebaseUser.email?.toLowerCase() || cleanEmail,
    collegeId: cleanCollegeId,
    phone: cleanPhone,
    fcmTokens: [],
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `students/${uid}`);
  }

  const synced = await syncServerSessionCookie(firebaseUser);
  if (!synced.authenticated) {
    throw new Error('Unable to activate student session.');
  }

  return { uid, role: 'student' };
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
  if (synced.blocked) {
    await signOut(auth);
    throw new Error('Your account has been blocked by an administrator.');
  }
  if (!synced.authenticated || !synced.role) {
    throw new Error(
      'No Mealo profile found for this account. Students should register first.'
    );
  }

  return { user: cred.user, role: synced.role };
}

export async function adminCreateStaffOrCollector(params: {
  role: 'staff' | 'collector';
  name: string;
  departmentOrZone: string;
  shift: CampusShift;
  email?: string;
  actorUid: string;
}): Promise<{
  uid: string;
  generatedId: string;
  loginEmail: string;
  tempPassword: string;
}> {
  const generatedId = generateRoleCode(params.role);
  const tempPassword = generateTemporaryPassword(12);
  const cleanName = params.name.trim();
  const cleanDept = params.departmentOrZone.trim();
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
    displayName: cleanName,
    status: 'ACTIVE',
    preferredLang: 'en',
    ...(params.role === 'staff'
      ? { staffCode: generatedId }
      : { collectorCode: generatedId }),
    shift: params.shift,
    department: cleanDept,
    mustChangePassword: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (params.role === 'staff') {
    batch.set(doc(db, 'staff', newUid), {
      uid: newUid,
      staffId: generatedId,
      name: cleanName,
      email: loginEmail,
      department: cleanDept,
      shift: params.shift,
      status: 'ACTIVE',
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
      zone: cleanDept,
      shift: params.shift,
      status: 'ACTIVE',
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
    summary: `Created ${params.role} account ${generatedId} (${cleanName})`,
    afterStatus: 'ACTIVE',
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

export async function adminToggleUserBlocked(params: {
  targetUser: UserDoc;
  block: boolean;
  actorUid: string;
}): Promise<void> {
  const { targetUser, block, actorUid } = params;
  if (targetUser.uid === actorUid) {
    throw new Error('Administrators cannot block their own active account.');
  }

  const nextStatus = block ? 'BLOCKED' : 'ACTIVE';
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
  try {
    const [usersSnap, studentsSnap, staffSnap, collectorsSnap, logsSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'students'), limit(100))),
        getDocs(query(collection(db, 'staff'), limit(100))),
        getDocs(query(collection(db, 'collectors'), limit(100))),
        getDocs(
          query(
            collection(db, 'audit_logs'),
            orderBy('createdAt', 'desc'),
            limit(30)
          )
        ),
      ]);

    return {
      users: usersSnap.docs.map((d) => d.data() as UserDoc),
      students: studentsSnap.docs.map((d) => d.data() as StudentDoc),
      staff: staffSnap.docs.map((d) => d.data() as StaffDoc),
      collectors: collectorsSnap.docs.map((d) => d.data() as CollectorDoc),
      auditLogs: logsSnap.docs.map((d) => d.data() as AuditLogDoc),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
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
