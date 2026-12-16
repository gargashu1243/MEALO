'use client';

import React, { Suspense, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { StudentOrdersTracker } from '@/components/student/StudentOrdersTracker';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath, isAccountApproved } from '@/lib/domain/auth';

export default function StudentOrdersPage() {
  const router = useRouter();
  const { user, profile, authReady } = useFirebase();

  useEffect(() => {
    if (!authReady) return;
    if (!user || !profile) {
      router.replace('/login?redirect=/student/orders');
      return;
    }
    if (profile.role !== 'student' || !isAccountApproved(profile.status)) {
      router.replace(`${getRoleHomePath(profile.role)}?denied=1`);
    }
  }, [authReady, user, profile, router]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {!authReady || !user || !profile || profile.role !== 'student' || !isAccountApproved(profile.status) ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="space-y-4">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-80 w-full" />
              </div>
            }
          >
            <StudentOrdersTracker
              uid={profile.uid}
              studentName={profile.displayName}
            />
          </Suspense>
        )}
      </main>
    </div>
  );
}
