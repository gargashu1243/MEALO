'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { AdminMenuManager } from '@/components/menu/AdminMenuManager';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath, isAccountApproved } from '@/lib/domain/auth';

export default function AdminMenuPage() {
  const router = useRouter();
  const { user, profile, authReady } = useFirebase();

  const authUid = user?.uid;
  const profileUid = profile?.uid;
  const profileRole = profile?.role;
  const profileStatus = profile?.status;

  useEffect(() => {
    if (!authReady) return;
    if (!authUid || !profileUid || !profileRole) {
      router.replace('/login?redirect=/admin/menu');
      return;
    }
    if (profileRole !== 'admin' || !isAccountApproved(profileStatus)) {
      router.replace(`${getRoleHomePath(profileRole)}?denied=1`);
    }
  }, [authReady, authUid, profileUid, profileRole, profileStatus, router]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {!authReady || !profile || profile.role !== 'admin' || !isAccountApproved(profile.status) ? (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-72 w-full" />
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <Link
                href="/admin"
                className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-[#2F9E44] hover:underline"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back to Admin Console</span>
              </Link>
            </div>
            <AdminMenuManager
              actor={{
                uid: profile.uid,
                name: profile.displayName,
                role: 'admin',
              }}
            />
          </div>
        )}
      </main>
    </div>
  );
}
