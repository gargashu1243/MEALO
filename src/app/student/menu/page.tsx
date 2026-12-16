'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { StudentMenuCatalog } from '@/components/menu/StudentMenuCatalog';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath, isAccountApproved } from '@/lib/domain/auth';

export default function StudentMenuPage() {
  const router = useRouter();
  const { user, profile, authReady } = useFirebase();

  useEffect(() => {
    if (!authReady) return;
    if (!user || !profile) {
      router.replace('/login?redirect=/student/menu');
      return;
    }
    if (profile.role !== 'student' || !isAccountApproved(profile.status)) {
      router.replace(`${getRoleHomePath(profile.role)}?denied=1`);
    }
  }, [authReady, user, profile, router]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {!authReady || !profile || profile.role !== 'student' || !isAccountApproved(profile.status) ? (
          <div className="space-y-6">
            <Skeleton className="h-28 w-full" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-64" />
              <Skeleton className="h-64" />
              <Skeleton className="h-64" />
              <Skeleton className="h-64" />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <Link
                href="/student"
                className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-[#2F9E44] hover:underline"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back to Student Portal</span>
              </Link>
            </div>
            <StudentMenuCatalog isAuthenticated={Boolean(user)} />
          </div>
        )}
      </main>
    </div>
  );
}
