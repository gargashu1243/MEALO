'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Leaf } from 'lucide-react';
import { Navbar } from '@/components/common/Navbar';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { SustainabilityDashboard } from '@/components/sustainability/SustainabilityDashboard';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath } from '@/lib/domain/auth';

export default function SustainabilityPage() {
  const router = useRouter();
  const { user, profile, authReady } = useFirebase();

  const authUid = user?.uid;
  const profileUid = profile?.uid;

  useEffect(() => {
    if (!authReady) return;
    if (!authUid || !profileUid) {
      router.replace('/login?redirect=/sustainability');
    }
  }, [authReady, authUid, profileUid, router]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {!authReady || !profile ? (
          <div className="space-y-6">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col gap-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-6 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
                  <Leaf className="h-4 w-4" />
                  <span>Campus Sustainability &amp; Circular Economy</span>
                </div>
                <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
                  Mealo Green Impact Analytics
                </h1>
                <p className="mt-1 text-sm text-[var(--mealo-muted)]">
                  Real-time campus food waste diversion, compost &amp; vermicompost yields, and greywater reuse telemetry.
                </p>
              </div>
              <Button asChild variant="outline">
                <Link href={getRoleHomePath(profile.role)}>
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Portal</span>
                </Link>
              </Button>
            </div>

            <SustainabilityDashboard role={profile.role} />
          </div>
        )}
      </main>
    </div>
  );
}
