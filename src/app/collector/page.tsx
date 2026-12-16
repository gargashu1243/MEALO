'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BarChart3, KeyRound, Loader2, LogOut, Recycle } from 'lucide-react';
import { toast } from 'sonner';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { AnnouncementBanner } from '@/components/common/AnnouncementBanner';
import { CollectorWastePickupPanel } from '@/components/collector/CollectorWastePickupPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatAccountStatusLabel,
  getRoleHomePath,
  isAccountPending,
} from '@/lib/domain/auth';
import {
  completeTemporaryPasswordChange,
  fetchRoleProfile,
} from '@/lib/firebase/authService';
import type { CollectorDoc } from '@/types/firestore';

export default function CollectorPortalPage() {
  const router = useRouter();
  const { user, profile, authReady, logout, refreshProfile } = useFirebase();
  const [collectorDoc, setCollectorDoc] = useState<CollectorDoc | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  const authUid = user?.uid;
  const profileUid = profile?.uid;
  const profileRole = profile?.role;
  const profileStatus = profile?.status;

  useEffect(() => {
    if (!authReady) return;
    if (!authUid || !profileUid || !profileRole) {
      router.replace('/login?redirect=/collector');
      return;
    }
    if (profileRole !== 'collector') {
      router.replace(`${getRoleHomePath(profileRole)}?denied=1`);
      return;
    }
    if (profileStatus !== 'approved') {
      router.replace(isAccountPending(profileStatus) ? '/login?pending=1' : '/login?denied=1');
      return;
    }

    let cancelled = false;
    fetchRoleProfile<CollectorDoc>('collectors', profileUid)
      .then((doc) => {
        if (!cancelled) setCollectorDoc(doc);
      })
      .catch(() => {
        if (!cancelled) setCollectorDoc(null);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, authUid, profileUid, profileRole, profileStatus, router]);

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }
    setUpdatingPw(true);
    try {
      await completeTemporaryPasswordChange(newPassword, 'collector');
      await refreshProfile();
      setCollectorDoc((prev) =>
        prev ? { ...prev, mustChangePassword: false } : prev
      );
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Personal password saved.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update password.';
      toast.error('Password update failed', { description: msg });
    } finally {
      setUpdatingPw(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8"
      >
        {!authReady || !profile || profile.role !== 'collector' || profile.status !== 'approved' ? (
          <div className="space-y-6">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : (
          <div className="space-y-6">
            <AnnouncementBanner role="collector" />
            <Card className="p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                    <Recycle className="h-4 w-4" />
                    <span>Eco Collector Portal</span>
                  </div>
                  <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
                    {collectorDoc?.name ?? profile.displayName}
                  </h1>
                  <p className="mt-1 text-sm text-[var(--mealo-muted)]">
                    Collector ID:{' '}
                    <strong className="font-mono text-[var(--mealo-charcoal)]">
                      {collectorDoc?.collectorId ?? profile.collectorCode ?? '—'}
                    </strong>{' '}
                    · {collectorDoc?.zone ?? profile.department ?? 'Waste Station'} · Shift{' '}
                    {collectorDoc?.shift ?? profile.shift ?? 1}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Badge variant="success">{formatAccountStatusLabel(profile.status)}</Badge>
                  <Link href="/sustainability">
                    <Button type="button" variant="outline" size="staff">
                      <BarChart3 className="h-4 w-4 text-[#2F9E44]" />
                      <span>Eco Dashboard</span>
                    </Button>
                  </Link>
                  <Button
                    type="button"
                    variant="outline"
                    size="staff"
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

            {(profile.mustChangePassword || collectorDoc?.mustChangePassword) && (
              <Card className="border-[#FF8A3D]/40 p-6">
                <CardHeader className="p-0 pb-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#FF8A3D]">
                    <KeyRound className="h-4 w-4" />
                    <span>Temporary Password Active</span>
                  </div>
                  <CardTitle className="text-lg">
                    Set your personal collector password
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <form
                    onSubmit={handlePasswordUpdate}
                    className="grid gap-4 sm:grid-cols-3 sm:items-end"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="collector-new-pw">New Password</Label>
                      <Input
                        id="collector-new-pw"
                        type="password"
                        placeholder="Min 8 characters"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="collector-confirm-pw">
                        Confirm Password
                      </Label>
                      <Input
                        id="collector-confirm-pw"
                        type="password"
                        placeholder="Re-enter password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                      />
                    </div>
                    <Button type="submit" size="staff" disabled={updatingPw}>
                      {updatingPw ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <span>Save Password</span>
                      )}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}

            <CollectorWastePickupPanel
              actor={{
                uid: profile.uid,
                name: collectorDoc?.name ?? profile.displayName,
                role: 'collector',
              }}
            />
          </div>
        )}
      </main>
    </div>
  );
}
