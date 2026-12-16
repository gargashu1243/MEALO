'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Navbar } from '@/components/common/Navbar';
import { AnnouncementBanner } from '@/components/common/AnnouncementBanner';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { StaffDashboard } from '@/components/staff/StaffDashboard';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath, isAccountPending } from '@/lib/domain/auth';
import { fetchRoleProfile } from '@/lib/firebase/authService';
import type { StaffDoc } from '@/types/firestore';

export default function StaffPortalPage() {
  const router = useRouter();
  const { user, profile, authReady, logout, refreshProfile } = useFirebase();
  const [staffDoc, setStaffDoc] = useState<StaffDoc | null>(null);

  const authUid = user?.uid;
  const profileUid = profile?.uid;
  const profileRole = profile?.role;
  const profileStatus = profile?.status;

  useEffect(() => {
    if (!authReady) return;
    if (!authUid || !profileUid || !profileRole) {
      router.replace('/login?redirect=/staff');
      return;
    }
    if (profileRole !== 'staff') {
      router.replace(`${getRoleHomePath(profileRole)}?denied=1`);
      return;
    }
    if (profileStatus !== 'approved') {
      router.replace(isAccountPending(profileStatus) ? '/login?pending=1' : '/login?denied=1');
      return;
    }

    let cancelled = false;
    fetchRoleProfile<StaffDoc>('staff', profileUid)
      .then((doc) => {
        if (!cancelled) setStaffDoc(doc);
      })
      .catch(() => {
        if (!cancelled) setStaffDoc(null);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, authUid, profileUid, profileRole, profileStatus, router]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8"
      >
        {!authReady || !user || !profile || profile.role !== 'staff' || profile.status !== 'approved' ? (
          <div className="space-y-6">
            <Skeleton className="h-36 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        ) : (
          <div className="space-y-4">
            <AnnouncementBanner role="staff" />
            <StaffDashboard
            firebaseUser={user}
            profile={profile}
            staffDoc={staffDoc}
            onLogout={async () => {
              await logout();
              router.push('/login');
            }}
            onRefreshProfile={refreshProfile}
            onStaffPasswordUpdated={() =>
              setStaffDoc((prev) =>
                prev ? { ...prev, mustChangePassword: false } : prev
              )
            }
          />
          </div>
        )}
      </main>
    </div>
  );
}
