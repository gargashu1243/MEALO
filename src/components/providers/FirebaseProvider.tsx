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
  bootstrapAdminRecordIfNeeded,
  clearServerSessionCookie,
  syncServerSessionCookie,
} from '@/lib/firebase/authService';
import type { UserDoc, UserRole } from '@/types/firestore';

interface FirebaseContextValue {
  user: FirebaseUser | null;
  profile: UserDoc | null;
  role: UserRole | null;
  authReady: boolean;
  isBlocked: boolean;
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

  const loadAndSyncProfile = useCallback(
    async (nextUser: FirebaseUser): Promise<UserDoc | null> => {
      const userPath = `users/${nextUser.uid}`;
      let loadedProfile: UserDoc | null = null;

      try {
        const snap = await getDoc(doc(db, 'users', nextUser.uid));
        if (snap.exists()) {
          loadedProfile = snap.data() as UserDoc;
        } else {
          loadedProfile = await bootstrapAdminRecordIfNeeded(nextUser);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.GET, userPath);
        }
        loadedProfile = null;
      }

      if (
        loadedProfile &&
        (loadedProfile.status === 'BLOCKED' ||
          loadedProfile.status === 'SUSPENDED')
      ) {
        setIsBlocked(true);
        setProfile(null);
        setUser(null);
        await clearServerSessionCookie().catch(() => undefined);
        await signOut(auth).catch(() => undefined);
        return null;
      }

      setIsBlocked(false);
      setProfile(loadedProfile);

      if (loadedProfile) {
        await syncServerSessionCookie(nextUser).catch(() => undefined);
      }

      return loadedProfile;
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
    const result = await signInWithPopup(auth, googleProvider);
    return loadAndSyncProfile(result.user);
  };

  const logout = async () => {
    await clearServerSessionCookie().catch(() => undefined);
    await signOut(auth);
    setProfile(null);
    setUser(null);
    setIsBlocked(false);
  };

  const refreshProfile = async (): Promise<UserDoc | null> => {
    const current = auth.currentUser;
    if (!current) return null;
    return loadAndSyncProfile(current);
  };

  return (
    <FirebaseContext.Provider
      value={{
        user,
        profile,
        role: profile?.role ?? null,
        authReady,
        isBlocked,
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
