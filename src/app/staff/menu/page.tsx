'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { StaffMenuBoard } from '@/components/menu/StaffMenuBoard';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath, isAccountPending } from '@/lib/domain/auth';

export default function StaffMenuPage() {
  const router = useRouter();
  const { user, profile, authReady } = useFirebase();

  useEffect(() => {
    if (!authReady) return;
    if (!user || !profile) {
      router.replace('/login?redirect=/staff/menu');
      return;
    }
    if (profile.role !== 'staff') {
      router.replace(`${getRoleHomePath(profile.role)}?denied=1`);
      return;
    }
    if (profile.status !== 'approved') {
      router.replace(isAccountPending(profile.status) ? '/login?pending=1' : '/login?denied=1');
    }
  }, [authReady, user, profile, router]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {!authReady || !profile || profile.role !== 'staff' || profile.status !== 'approved' ? (
          <div className="space-y-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <Link
                href="/staff"
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[#2F9E44] hover:underline"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Back to Staff Portal</span>
              </Link>
            </div>
            <StaffMenuBoard
              actor={{
                uid: profile.uid,
                name: profile.displayName,
                role: 'staff',
              }}
            />
          </div>
        )}
      </main>
    </div>
  );
}
