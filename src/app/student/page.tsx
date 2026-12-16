'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Clock, GraduationCap, LogOut, QrCode, Utensils, Wallet } from 'lucide-react';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { AnnouncementBanner } from '@/components/common/AnnouncementBanner';
import { NotificationPreferencesPanel } from '@/components/common/NotificationPreferencesPanel';
import { StudentGreenImpactCard } from '@/components/student/StudentGreenImpactCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatAccountStatusLabel,
  getRoleHomePath,
  isAccountApproved,
} from '@/lib/domain/auth';
import { fetchRoleProfile } from '@/lib/firebase/authService';
import { subscribeMenuItems } from '@/lib/firebase/menuService';
import {
  isNotificationUnreadForUser,
  markNotificationRead,
  subscribeNotificationsForUser,
} from '@/lib/firebase/notificationService';
import { subscribeStudentOrders } from '@/lib/firebase/orderService';
import { subscribeStudentWallet } from '@/lib/firebase/walletService';
import type {
  NotificationDoc,
  OrderDoc,
  StudentDoc,
  WalletDoc,
} from '@/types/firestore';

export default function StudentPortalPage() {
  const router = useRouter();
  const { user, profile, authReady, logout } = useFirebase();
  const [studentDoc, setStudentDoc] = useState<StudentDoc | null>(null);
  const [wallet, setWallet] = useState<WalletDoc | null>(null);
  const [menuCount, setMenuCount] = useState<number>(0);
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [notifications, setNotifications] = useState<NotificationDoc[]>([]);
  const [loadingDoc, setLoadingDoc] = useState(true);

  const authUid = user?.uid;
  const profileUid = profile?.uid;
  const profileRole = profile?.role;
  const profileStatus = profile?.status;

  useEffect(() => {
    if (!authReady) return;
    if (!authUid || !profileUid || !profileRole) {
      router.replace('/login?redirect=/student');
      return;
    }
    if (profileRole !== 'student' || !isAccountApproved(profileStatus)) {
      router.replace(`${getRoleHomePath(profileRole)}?denied=1`);
    }
  }, [authReady, authUid, profileUid, profileRole, profileStatus, router]);

  useEffect(() => {
    if (!profileUid || profileRole !== 'student' || !isAccountApproved(profileStatus)) {
      return;
    }

    let cancelled = false;
    fetchRoleProfile<StudentDoc>('students', profileUid)
      .then((doc) => {
        if (!cancelled) setStudentDoc(doc);
      })
      .catch(() => {
        if (!cancelled) setStudentDoc(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDoc(false);
      });

    const unsubWallet = subscribeStudentWallet(
      profileUid,
      setWallet,
      () => {}
    );
    const unsubMenu = subscribeMenuItems(
      (items) => setMenuCount(items.length),
      () => {}
    );
    const unsubOrders = subscribeStudentOrders(
      profileUid,
      setOrders,
      () => {}
    );
    const unsubNotifs = subscribeNotificationsForUser(
      profileUid,
      'student',
      setNotifications
    );
    return () => {
      cancelled = true;
      unsubWallet();
      unsubMenu();
      unsubOrders();
      unsubNotifs();
    };
  }, [profileUid, profileRole, profileStatus]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8"
      >
        {!authReady || !profile || profile.role !== 'student' || !isAccountApproved(profile.status) ? (
          <div className="space-y-6">
            <Skeleton className="h-28 w-full" />
            <div className="grid gap-4 sm:grid-cols-3">
              <Skeleton className="h-32" />
              <Skeleton className="h-32" />
              <Skeleton className="h-32" />
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <AnnouncementBanner role="student" />
            <Card className="p-5 sm:p-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#2F9E44]">
                    <GraduationCap className="h-4 w-4" />
                    <span>Student Account</span>
                    <Badge variant="success">{formatAccountStatusLabel(profile.status)}</Badge>
                  </div>
                  <h1 className="mt-1.5 font-heading text-2xl font-bold sm:text-3xl">
                    Hello, {studentDoc?.name ?? profile.displayName}
                  </h1>
                  <p className="mt-1 text-xs sm:text-sm text-[var(--mealo-muted)]">
                    College ID:{' '}
                    <strong className="font-mono text-[var(--mealo-charcoal)]">
                      {studentDoc?.collegeId ?? profile.collegeId ?? '—'}
                    </strong>{' '}
                    · Shift {studentDoc?.shift ?? profile.shift ?? 1} ·{' '}
                    {studentDoc?.email ?? user?.email}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                  <Button asChild size="sm" className="min-h-[42px]">
                    <Link href="/student/menu">
                      <Utensils className="h-4 w-4" />
                      <span>Browse Menu</span>
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className="min-h-[42px]">
                    <Link href="/student/wallet">
                      <Wallet className="h-4 w-4 text-[#2F9E44]" />
                      <span>Wallet · ₹{wallet?.balance ?? 0}</span>
                    </Link>
                  </Button>
                  <Button asChild variant="accent" size="sm" className="min-h-[42px]">
                    <Link href="/student/orders">
                      <QrCode className="h-4 w-4" />
                      <span>Track Orders</span>
                    </Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[42px]"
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
            </Card>

            {loadingDoc ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Skeleton className="h-36" />
                <Skeleton className="h-36" />
                <Skeleton className="h-36" />
                <Skeleton className="h-36" />
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Card className="flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                      <Utensils className="h-4 w-4" />
                      <span>Today&apos;s Menu</span>
                    </div>
                    <p className="mt-2 font-heading text-lg font-bold">
                      {menuCount > 0 ? `${menuCount} Fresh Dishes` : 'Menu Opening Soon'}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--mealo-muted)]">
                      Browse live canteen dishes and real-time ready estimates.
                    </p>
                  </div>
                  <Link
                    href="/student/menu"
                    className="mt-4 inline-flex text-sm font-semibold text-[#2F9E44] hover:underline"
                  >
                    Open Menu →
                  </Link>
                </Card>

                <Card className="flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                      <QrCode className="h-4 w-4" />
                      <span>My Orders</span>
                    </div>
                    <p className="mt-2 font-heading text-lg font-bold tabular-nums">
                      {orders.length === 0
                        ? 'No active orders'
                        : `${orders.length} ${orders.length === 1 ? 'order' : 'orders'}`}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--mealo-muted)]">
                      {orders.length === 0
                        ? 'Order now to track prep status and get your QR pickup pass.'
                        : `Latest token: #${orders[0].tokenNumber}`}
                    </p>
                  </div>
                  <Link
                    href="/student/orders"
                    className="mt-4 inline-flex text-sm font-semibold text-[#2F9E44] hover:underline"
                  >
                    {orders.length === 0 ? 'Order Tracker →' : 'Track Live Order →'}
                  </Link>
                </Card>

                <Card className="flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#FF8A3D]">
                      <Clock className="h-4 w-4" />
                      <span>Quick Checkout</span>
                    </div>
                    <p className="mt-2 font-heading text-lg font-bold">Fast Counter Pickup</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--mealo-muted)]">
                      Order instantly for Shift {studentDoc?.shift ?? profile.shift ?? 1} or schedule a pre-order.
                    </p>
                  </div>
                  <Link
                    href="/student/cart"
                    className="mt-4 inline-flex text-sm font-semibold text-[#FF8A3D] hover:underline"
                  >
                    Open Cart →
                  </Link>
                </Card>

                <Card className="flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                      <Wallet className="h-4 w-4" />
                      <span>Campus Wallet</span>
                    </div>
                    <p className="mt-2 font-heading text-lg font-bold tabular-nums">
                      ₹{wallet?.balance ?? 0} · {studentDoc?.ecoPoints ?? 0} Eco Pts
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--mealo-muted)]">
                      Top up your wallet, pay in one tap, and get instant refunds.
                    </p>
                  </div>
                  <Link
                    href="/student/wallet"
                    className="mt-4 inline-flex text-sm font-semibold text-[#2F9E44] hover:underline"
                  >
                    Open Wallet →
                  </Link>
                </Card>
              </div>
            )}

            <StudentGreenImpactCard
              uid={profile.uid}
              storedEcoPoints={studentDoc?.ecoPoints ?? 0}
            />

            <Card className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#FF8A3D]" />
                  <h2 className="font-heading text-lg font-bold">
                    Recent Notifications ({notifications.length})
                  </h2>
                </div>
                <span className="text-xs text-[var(--mealo-muted)]">
                  Order updates &amp; wallet activity
                </span>
              </div>

              {notifications.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--mealo-border)] p-6 text-center text-sm text-[var(--mealo-muted)]">
                  No notifications yet. Order updates and wallet alerts will appear here.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {notifications.slice(0, 5).map((notif) => {
                    const unread = isNotificationUnreadForUser(notif, profile.uid);
                    return (
                      <button
                        key={notif.id}
                        type="button"
                        onClick={async () => {
                          await markNotificationRead(notif, profile.uid);
                          if (notif.linkPath) router.push(notif.linkPath);
                        }}
                        className={`flex w-full items-start justify-between gap-3 rounded-xl border border-[var(--mealo-border)] p-3.5 text-left transition-colors ${
                          unread
                            ? 'bg-[#2F9E44]/8 hover:bg-[#2F9E44]/12'
                            : 'bg-[var(--mealo-cream)] hover:bg-[var(--mealo-surface)]'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-bold text-[var(--mealo-charcoal)]">
                            {notif.titleEn}
                          </p>
                          <p className="text-xs text-[var(--mealo-muted)]">
                            {notif.bodyEn}
                          </p>
                        </div>
                        {unread && (
                          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-[#FF8A3D]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </Card>

            <NotificationPreferencesPanel uid={profile.uid} role="student" />
          </div>
        )}
      </main>
    </div>
  );
}
