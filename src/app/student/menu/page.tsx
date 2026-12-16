'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ClipboardList, ShoppingCart, User, Wallet } from 'lucide-react';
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
      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8"
      >
        {!authReady || !profile || profile.role !== 'student' || !isAccountApproved(profile.status) ? (
          <div className="space-y-6">
            <Skeleton className="h-14 w-full" />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-64" />
              <Skeleton className="h-64" />
              <Skeleton className="h-64" />
              <Skeleton className="h-64" />
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
              <Link
                href="/student/orders"
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3.5 text-xs font-semibold text-[var(--mealo-charcoal)] hover:border-[#2F9E44]/50 hover:text-[#2F9E44] transition-colors sm:text-sm"
              >
                <ClipboardList className="h-4 w-4 text-[#2F9E44]" />
                <span>My Orders</span>
              </Link>
              <Link
                href="/student/cart"
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3.5 text-xs font-semibold text-[var(--mealo-charcoal)] hover:border-[#2F9E44]/50 hover:text-[#2F9E44] transition-colors sm:text-sm"
              >
                <ShoppingCart className="h-4 w-4 text-[#FF8A3D]" />
                <span>Cart & Checkout</span>
              </Link>
              <Link
                href="/student/wallet"
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3.5 text-xs font-semibold text-[var(--mealo-charcoal)] hover:border-[#2F9E44]/50 hover:text-[#2F9E44] transition-colors sm:text-sm"
              >
                <Wallet className="h-4 w-4 text-[#2F9E44]" />
                <span>Wallet</span>
              </Link>
              <Link
                href="/student"
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3.5 text-xs font-semibold text-[var(--mealo-charcoal)] hover:border-[#2F9E44]/50 hover:text-[#2F9E44] transition-colors sm:text-sm"
              >
                <User className="h-4 w-4 text-[var(--mealo-muted)]" />
                <span>Account</span>
              </Link>
            </div>

            <StudentMenuCatalog isAuthenticated={Boolean(user)} />
          </div>
        )}
      </main>
    </div>
  );
}
