'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Clock, LogOut, Shield, Utensils } from 'lucide-react';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { AdminUsersPanel } from '@/components/admin/AdminUsersPanel';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath } from '@/lib/domain/auth';

export default function AdminPortalPage() {
  const router = useRouter();
  const { user, profile, authReady, logout } = useFirebase();

  useEffect(() => {
    if (!authReady) return;
    if (!user || !profile) {
      router.replace('/login?redirect=/admin');
    } else if (profile.role !== 'admin') {
      router.replace(`${getRoleHomePath(profile.role)}?denied=1`);
    }
  }, [authReady, user, profile, router]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {!authReady || !profile || profile.role !== 'admin' ? (
          <div className="space-y-6">
            <Skeleton className="h-16 w-full" />
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </div>
            <Skeleton className="h-96 w-full" />
          </div>
        ) : (
          <div className="space-y-8">
            <div className="flex flex-col gap-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] p-6 mealo-card-shadow sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                  <Shield className="h-4 w-4" />
                  <span>Admin Control Console</span>
                </div>
                <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
                  Welcome, {profile.displayName}
                </h1>
                <p className="mt-1 text-sm text-[var(--mealo-muted)]">
                  Signed in as {user?.email} · Manage Staff & Collector IDs, user access rules, and canteen menu catalog.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant="success">{profile.status}</Badge>
                <Button asChild variant="default">
                  <Link href="/admin/slots">
                    <Clock className="h-4 w-4" />
                    <span>Slot Windows</span>
                  </Link>
                </Button>
                <Button asChild variant="accent">
                  <Link href="/admin/menu">
                    <Utensils className="h-4 w-4" />
                    <span>Manage Menu</span>
                  </Link>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    await logout();
                    router.push('/login');
                  }}
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </Button>
              </div>
            </div>

            <AdminUsersPanel actorUid={profile.uid} />
          </div>
        )}
      </main>
    </div>
  );
}
