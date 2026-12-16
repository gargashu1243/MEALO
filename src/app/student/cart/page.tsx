'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { StudentCheckout } from '@/components/student/StudentCheckout';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath, isAccountApproved } from '@/lib/domain/auth';
import type { CampusShiftNum } from '@/lib/domain/slots';
import { fetchRoleProfile } from '@/lib/firebase/authService';
import type { StudentDoc } from '@/types/firestore';

export default function StudentCartPage() {
  const router = useRouter();
  const { user, profile, authReady } = useFirebase();
  const [studentDoc, setStudentDoc] = useState<StudentDoc | null>(null);
  const [loadingStudent, setLoadingStudent] = useState(true);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !profile) {
      router.replace('/login?redirect=/student/cart');
      return;
    }
    if (profile.role !== 'student' || !isAccountApproved(profile.status)) {
      router.replace(`${getRoleHomePath(profile.role)}?denied=1`);
      return;
    }

    fetchRoleProfile<StudentDoc>('students', profile.uid)
      .then((doc) => setStudentDoc(doc))
      .catch(() => setStudentDoc(null))
      .finally(() => setLoadingStudent(false));
  }, [authReady, user, profile, router]);

  const effectiveShift: CampusShiftNum =
    (studentDoc?.shift ?? profile?.shift ?? 1) === 2 ? 2 : 1;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {!authReady || !user || !profile || profile.role !== 'student' || !isAccountApproved(profile.status) || loadingStudent ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <div className="grid gap-6 lg:grid-cols-12">
              <Skeleton className="h-96 lg:col-span-7" />
              <Skeleton className="h-96 lg:col-span-5" />
            </div>
          </div>
        ) : (
          <StudentCheckout
            firebaseUser={user}
            uid={profile.uid}
            studentName={studentDoc?.name ?? profile.displayName}
            shift={effectiveShift}
          />
        )}
      </main>
    </div>
  );
}
