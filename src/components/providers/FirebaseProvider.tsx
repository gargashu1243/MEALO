'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider } from '@/lib/firebase/client';
import { handleFirestoreError, OperationType } from '@/lib/firebase/errors';
import {
  isAccountApproved,
  isAccountBlocked,
  isAccountPending,
  isAccountRejected,
  PENDING_APPROVAL_MESSAGE,
} from '@/lib/domain/auth';
import {
  clearServerSessionCookie,
  syncServerSessionCookie,
} from '@/lib/firebase/authService';
import type { UserDoc, UserRole } from '@/types/firestore';

export type AccountGateState =
  | { kind: 'blocked' }
  | { kind: 'pending' }
  | { kind: 'rejected'; reason?: string }
  | null;

interface FirebaseContextValue {
  user: FirebaseUser | null;
  profile: UserDoc | null;
  role: UserRole | null;
  authReady: boolean;
  isBlocked: boolean;
  accountGate: AccountGateState;
  signInWithGoogle: () => Promise<UserDoc | null>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<UserDoc | null>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(
  undefined
);

export function FirebaseProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserDoc | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [accountGate, setAccountGate] = useState<AccountGateState>(null);

  const loadAndSyncProfile = useCallback(
    async (
      nextUser: FirebaseUser
    ): Promise<{ profile: UserDoc | null; gate: AccountGateState }> => {
      const userPath = `users/${nextUser.uid}`;
      let loadedProfile: UserDoc | null = null;

      try {
        const snap = await getDoc(doc(db, 'users', nextUser.uid));
        if (snap.exists()) {
          loadedProfile = snap.data() as UserDoc;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.GET, userPath);
        }
        loadedProfile = null;
      }

      if (loadedProfile) {
        if (isAccountBlocked(loadedProfile.status)) {
          const gate: AccountGateState = { kind: 'blocked' };
          setIsBlocked(true);
          setAccountGate(gate);
          setProfile(null);
          setUser(null);
          await clearServerSessionCookie().catch(() => undefined);
          await signOut(auth).catch(() => undefined);
          return { profile: null, gate };
        }

        if (isAccountRejected(loadedProfile.status)) {
          const gate: AccountGateState = {
            kind: 'rejected',
            reason: loadedProfile.rejectionReason,
          };
          setIsBlocked(false);
          setAccountGate(gate);
          setProfile(null);
          setUser(null);
          await clearServerSessionCookie().catch(() => undefined);
          await signOut(auth).catch(() => undefined);
          return { profile: null, gate };
        }

        const staffOrCollectorUnapproved =
          (loadedProfile.role === 'staff' ||
            loadedProfile.role === 'collector') &&
          loadedProfile.status !== 'approved';

        if (
          isAccountPending(loadedProfile.status) ||
          staffOrCollectorUnapproved ||
          !isAccountApproved(loadedProfile.status)
        ) {
          const gate: AccountGateState = { kind: 'pending' };
          setIsBlocked(false);
          setAccountGate(gate);
          setProfile(null);
          setUser(null);
          await clearServerSessionCookie().catch(() => undefined);
          await signOut(auth).catch(() => undefined);
          return { profile: null, gate };
        }
      }

      setIsBlocked(false);
      setAccountGate(null);
      setProfile(loadedProfile);

      if (loadedProfile) {
        await syncServerSessionCookie(nextUser).catch(() => undefined);
      }

      return { profile: loadedProfile, gate: null };
    },
    []
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (nextUser) {
        setUser(nextUser);
        await loadAndSyncProfile(nextUser);
      } else {
        setUser(null);
        setProfile(null);
      }
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, [loadAndSyncProfile]);

  const signInWithGoogle = async (): Promise<UserDoc | null> => {
    setIsBlocked(false);
    setAccountGate(null);
    const result = await signInWithPopup(auth, googleProvider);
    const { profile: loaded, gate } = await loadAndSyncProfile(result.user);

    if (gate?.kind === 'pending') {
      throw new Error(PENDING_APPROVAL_MESSAGE);
    }
    if (gate?.kind === 'rejected') {
      throw new Error(
        gate.reason
          ? `Your account request was rejected: ${gate.reason}`
          : 'Your account request was rejected by an administrator.'
      );
    }
    if (gate?.kind === 'blocked') {
      throw new Error('Your account has been blocked by an administrator.');
    }

    return loaded;
  };

  const logout = async () => {
    await clearServerSessionCookie().catch(() => undefined);
    await signOut(auth);
    setProfile(null);
    setUser(null);
    setIsBlocked(false);
    setAccountGate(null);
  };

  const refreshProfile = async (): Promise<UserDoc | null> => {
    const current = auth.currentUser;
    if (!current) return null;
    const { profile: loaded } = await loadAndSyncProfile(current);
    return loaded;
  };

  return (
    <FirebaseContext.Provider
      value={{
        user,
        profile,
        role: profile?.role ?? null,
        authReady,
        isBlocked,
        accountGate,
        signInWithGoogle,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used within FirebaseProvider');
  }
  return ctx;
}
