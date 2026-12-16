'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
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
  normalizeUserProfile,
  PENDING_APPROVAL_MESSAGE,
  resolveLoginEmail,
} from '@/lib/domain/auth';
import {
  clearServerSessionCookie,
  isRegistrationInProgress,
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
  signInWithCredentials: (params: {
    identifier: string;
    password: string;
    selectedRole: UserRole;
  }) => Promise<UserDoc>;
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
  const inFlightSyncRef = useRef<
    Map<
      string,
      Promise<{
        profile: UserDoc | null;
        gate: AccountGateState;
        sessionError?: string;
      }>
    >
  >(new Map());
  const lastSyncedCookieRef = useRef<{ uid: string; atMs: number } | null>(null);
  const syncGenerationRef = useRef(0);

  const loadAndSyncProfile = useCallback(
    async (
      nextUser: FirebaseUser,
      options?: { forceSessionSync?: boolean }
    ): Promise<{
      profile: UserDoc | null;
      gate: AccountGateState;
      sessionError?: string;
    }> => {
      const existingPromise = !options?.forceSessionSync
        ? inFlightSyncRef.current.get(nextUser.uid)
        : undefined;
      if (existingPromise) {
        return existingPromise;
      }

      const startGeneration = syncGenerationRef.current;
      const task = (async (): Promise<{
        profile: UserDoc | null;
        gate: AccountGateState;
        sessionError?: string;
      }> => {
        const userPath = `users/${nextUser.uid}`;
        const recentlySynced =
          !options?.forceSessionSync &&
          lastSyncedCookieRef.current?.uid === nextUser.uid &&
          Date.now() - lastSyncedCookieRef.current.atMs < 20_000;

        let profileReadError: string | null = null;
        const resolveClientProfile = async (): Promise<UserDoc | null> => {
          try {
            const snap = await getDoc(doc(db, 'users', nextUser.uid));
            if (snap.exists()) {
              return normalizeUserProfile(snap.data(), snap.id, {
                uid: nextUser.uid,
                displayName: nextUser.displayName,
                email: nextUser.email,
              });
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            if (!message.includes('Missing or insufficient permissions')) {
              try {
                handleFirestoreError(err, OperationType.GET, userPath);
              } catch {
                // logged by handleFirestoreError
              }
              profileReadError =
                'Unable to reach the database right now. Check your connection and try again.';
              return null;
            }
          }

          // Fallback for Admin accounts registered via custom claim or admins/{uid}
          try {
            const tokenRes = await nextUser.getIdTokenResult();
            if (tokenRes.claims?.admin === true) {
              return normalizeUserProfile(
                { role: 'admin', status: 'approved' },
                nextUser.uid,
                {
                  uid: nextUser.uid,
                  displayName: nextUser.displayName,
                  email: nextUser.email,
                }
              );
            }
            if (nextUser.emailVerified) {
              const adminSnap = await getDoc(doc(db, 'admins', nextUser.uid));
              if (adminSnap.exists()) {
                return normalizeUserProfile(
                  { role: 'admin', status: 'approved' },
                  nextUser.uid,
                  {
                    uid: nextUser.uid,
                    displayName: nextUser.displayName,
                    email: nextUser.email,
                  }
                );
              }
            }
          } catch {
            // ignore admin fallback lookup errors
          }

          return null;
        };

        const sessionPromise: ReturnType<typeof syncServerSessionCookie> =
          recentlySynced
            ? Promise.resolve({ authenticated: true })
            : syncServerSessionCookie(
                nextUser,
                Boolean(options?.forceSessionSync)
              );

        const [loadedProfile, synced] = await Promise.all([
          resolveClientProfile(),
          sessionPromise,
        ]);

        if (syncGenerationRef.current !== startGeneration) {
          return { profile: null, gate: null };
        }

        if (profileReadError && !loadedProfile) {
          lastSyncedCookieRef.current = null;
          setProfile(null);
          return { profile: null, gate: null, sessionError: profileReadError };
        }

        if (!loadedProfile) {
          lastSyncedCookieRef.current = null;
          setIsBlocked(false);
          setAccountGate(null);
          setProfile(null);
          if (synced.authenticated) {
            await clearServerSessionCookie().catch(() => undefined);
          }
          return {
            profile: null,
            gate: null,
            ...(synced.error ? { sessionError: synced.error } : {}),
          };
        }

        if (isAccountBlocked(loadedProfile.status) || synced.blocked) {
          lastSyncedCookieRef.current = null;
          const gate: AccountGateState = { kind: 'blocked' };
          setIsBlocked(true);
          setAccountGate(gate);
          setProfile(null);
          setUser(null);
          if (synced.authenticated) {
            await clearServerSessionCookie().catch(() => undefined);
          }
          await signOut(auth).catch(() => undefined);
          return { profile: null, gate };
        }

        if (isAccountRejected(loadedProfile.status) || synced.rejected) {
          lastSyncedCookieRef.current = null;
          const gate: AccountGateState = {
            kind: 'rejected',
            reason: loadedProfile.rejectionReason ?? synced.rejectionReason,
          };
          setIsBlocked(false);
          setAccountGate(gate);
          setProfile(null);
          setUser(null);
          if (synced.authenticated) {
            await clearServerSessionCookie().catch(() => undefined);
          }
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
          !isAccountApproved(loadedProfile.status) ||
          synced.pending
        ) {
          lastSyncedCookieRef.current = null;
          const gate: AccountGateState = { kind: 'pending' };
          setIsBlocked(false);
          setAccountGate(gate);
          setProfile(null);
          setUser(null);
          if (synced.authenticated) {
            await clearServerSessionCookie().catch(() => undefined);
          }
          await signOut(auth).catch(() => undefined);
          return { profile: null, gate };
        }

        if (!synced.authenticated) {
          lastSyncedCookieRef.current = null;
          setProfile(null);
          return {
            profile: null,
            gate: null,
            sessionError:
              synced.error ||
              'Unable to activate your session cookie. Please try signing in again.',
          };
        }

        lastSyncedCookieRef.current = { uid: nextUser.uid, atMs: Date.now() };
        setIsBlocked(false);
        setAccountGate(null);
        setUser(nextUser);
        setProfile(loadedProfile);
        return { profile: loadedProfile, gate: null };
      })();

      inFlightSyncRef.current.set(nextUser.uid, task);
      try {
        return await task;
      } finally {
        if (inFlightSyncRef.current.get(nextUser.uid) === task) {
          inFlightSyncRef.current.delete(nextUser.uid);
        }
      }
    },
    []
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      try {
        if (nextUser) {
          if (isRegistrationInProgress()) {
            return;
          }
          setUser(nextUser);
          await loadAndSyncProfile(nextUser);
        } else {
          lastSyncedCookieRef.current = null;
          setUser(null);
          setProfile(null);
        }
      } catch (err) {
        console.error('[Mealo][Auth] Failed to initialize session:', err);
        setProfile(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsubscribe();
  }, [loadAndSyncProfile]);

  const signInWithCredentials = async (params: {
    identifier: string;
    password: string;
    selectedRole: UserRole;
  }): Promise<UserDoc> => {
    setIsBlocked(false);
    setAccountGate(null);
    const resolvedEmail = resolveLoginEmail(
      params.identifier,
      params.selectedRole
    );
    const cred = await signInWithEmailAndPassword(
      auth,
      resolvedEmail,
      params.password
    );
    const {
      profile: loaded,
      gate,
      sessionError,
    } = await loadAndSyncProfile(cred.user, { forceSessionSync: true });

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
    if (!loaded) {
      await signOut(auth).catch(() => undefined);
      throw new Error(
        sessionError ||
          'No Mealo profile found for this account. Please register first.'
      );
    }

    return loaded;
  };

  const signInWithGoogle = async (): Promise<UserDoc | null> => {
    setIsBlocked(false);
    setAccountGate(null);
    const result = await signInWithPopup(auth, googleProvider);
    const {
      profile: loaded,
      gate,
      sessionError,
    } = await loadAndSyncProfile(result.user, { forceSessionSync: true });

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
    if (!loaded && sessionError) {
      throw new Error(sessionError);
    }

    return loaded;
  };

  const logout = async () => {
    syncGenerationRef.current += 1;
    inFlightSyncRef.current.clear();
    lastSyncedCookieRef.current = null;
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
    const { profile: loaded } = await loadAndSyncProfile(current, {
      forceSessionSync: true,
    });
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
        signInWithCredentials,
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
