'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { StudentWalletPanel } from '@/components/student/StudentWalletPanel';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath, isAccountApproved } from '@/lib/domain/auth';

export default function StudentWalletPage() {
  const router = useRouter();
  const { user, profile, authReady } = useFirebase();

  useEffect(() => {
    if (!authReady) return;
    if (!user || !profile) {
      router.replace('/login?redirect=/student/wallet');
      return;
    }
    if (profile.role !== 'student' || !isAccountApproved(profile.status)) {
      router.replace(`${getRoleHomePath(profile.role)}?denied=1`);
    }
  }, [authReady, user, profile, router]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {!authReady || !user || !profile || profile.role !== 'student' || !isAccountApproved(profile.status) ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <StudentWalletPanel
            firebaseUser={user}
            uid={profile.uid}
            studentName={profile.displayName}
          />
        )}
      </main>
    </div>
  );
}
