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
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"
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
            <Card className="p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                    <GraduationCap className="h-4 w-4" />
                    <span>Student Canteen Portal</span>
                  </div>
                  <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
                    Hello, {studentDoc?.name ?? profile.displayName}
                  </h1>
                  <p className="mt-1 text-sm text-[var(--mealo-muted)]">
                    College ID:{' '}
                    <strong className="font-mono text-[var(--mealo-charcoal)]">
                      {studentDoc?.collegeId ?? profile.collegeId ?? '—'}
                    </strong>{' '}
                    · Shift {studentDoc?.shift ?? profile.shift ?? 1} ·{' '}
                    {studentDoc?.email ?? user?.email}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Badge variant="success">{formatAccountStatusLabel(profile.status)}</Badge>
                  <Button asChild>
                    <Link href="/student/menu">
                      <Utensils className="h-4 w-4" />
                      <span>Browse Menu</span>
                    </Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/student/wallet">
                      <Wallet className="h-4 w-4 text-[#2F9E44]" />
                      <span>Wallet · ₹{wallet?.balance ?? 0}</span>
                    </Link>
                  </Button>
                  <Button asChild variant="accent">
                    <Link href="/student/orders">
                      <QrCode className="h-4 w-4" />
                      <span>Track Orders</span>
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
                <Card className="p-5">
                  <CardHeader className="p-0 pb-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                      <Utensils className="h-4 w-4" />
                      <span>Live Canteen Menu</span>
                    </div>
                    <CardTitle className="text-lg">
                      {menuCount > 0
                        ? `${menuCount} Pure Veg Dishes`
                        : 'No menu items yet'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0 space-y-3 text-sm text-[var(--mealo-muted)]">
                    <p>
                      Browse live canteen dishes with honest queue ETAs and real-time availability.
                    </p>
                    <Link
                      href="/student/menu"
                      className="inline-flex text-sm font-semibold text-[#2F9E44] hover:underline"
                    >
                      Open Menu →
                    </Link>
                  </CardContent>
                </Card>

                <Card className="p-5">
                  <CardHeader className="p-0 pb-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                      <QrCode className="h-4 w-4" />
                      <span>My Orders</span>
                    </div>
                    <CardTitle className="text-lg tabular-nums">
                      {orders.length === 0
                        ? '0 orders'
                        : `${orders.length} ${orders.length === 1 ? 'order' : 'orders'}`}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0 space-y-3 text-sm text-[var(--mealo-muted)]">
                    <p>
                      {orders.length === 0
                        ? 'No orders yet. Order now to see your live ETA and signed pickup token.'
                        : `Latest token: #${orders[0].tokenNumber} (${orders[0].status})`}
                    </p>
                    <Link
                      href="/student/orders"
                      className="inline-flex text-sm font-semibold text-[#2F9E44] hover:underline"
                    >
                      {orders.length === 0 ? 'Order Tracker →' : 'Track Live Token →'}
                    </Link>
                  </CardContent>
                </Card>

                <Card className="p-5">
                  <CardHeader className="p-0 pb-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#FF8A3D]">
                      <Clock className="h-4 w-4" />
                      <span>Instant FCFS Queue</span>
                    </div>
                    <CardTitle className="text-lg">Batch-Synced ETAs</CardTitle>
                  </CardHeader>
                  <CardContent className="p-0 space-y-3 text-sm text-[var(--mealo-muted)]">
                    <p>
                      Join the live Shift {studentDoc?.shift ?? profile.shift ?? 1} queue with real-time wait ranges, or pick Needed-by times for advance dishes.
                    </p>
                    <Link
                      href="/student/cart"
                      className="inline-flex text-sm font-semibold text-[#FF8A3D] hover:underline"
                    >
                      Open Cart &amp; Checkout →
                    </Link>
                  </CardContent>
                </Card>

                <Card className="p-5">
                  <CardHeader className="p-0 pb-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                      <Wallet className="h-4 w-4" />
                      <span>Campus Wallet &amp; Eco</span>
                    </div>
                    <CardTitle className="text-lg tabular-nums">
                      ₹{wallet?.balance ?? 0} · {studentDoc?.ecoPoints ?? 0} Eco Pts
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0 space-y-3 text-sm text-[var(--mealo-muted)]">
                    <p>
                      Top up via Razorpay Test, pay quickly, and receive instant cancellation refunds.
                    </p>
                    <Link
                      href="/student/wallet"
                      className="inline-flex text-sm font-semibold text-[#2F9E44] hover:underline"
                    >
                      Open Wallet &amp; Refunds →
                    </Link>
                  </CardContent>
                </Card>
              </div>
            )}

            <Card className="border-dashed p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-[#2F9E44]" />
                  <div>
                    <p className="font-heading text-base font-semibold">
                      Instant FCFS Queue, Advance Needed-By &amp; Signed QR Tokens Active
                    </p>
                    <p className="mt-1 text-sm text-[var(--mealo-muted)]">
                      Reserve a 15-minute checkout hold, view live batch-wait ETAs, request Needed-by times for advance items, and track kitchen status.
                    </p>
                  </div>
                </div>
                <Button asChild variant="outline">
                  <Link href="/student/orders">Open Order Tracker</Link>
                </Button>
              </div>
            </Card>

            <StudentGreenImpactCard
              uid={profile.uid}
              storedEcoPoints={studentDoc?.ecoPoints ?? 0}
            />

            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#FF8A3D]" />
                  <h2 className="font-heading text-lg font-bold">
                    Recent Notifications ({notifications.length})
                  </h2>
                </div>
                <span className="text-xs text-[var(--mealo-muted)]">
                  Order status, pickup alerts &amp; instant wallet refunds
                </span>
              </div>

              {notifications.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--mealo-border)] p-6 text-center text-sm text-[var(--mealo-muted)]">
                  No notifications yet. Order status updates and wallet refunds will appear here.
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
