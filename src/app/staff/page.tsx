'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Clock, KeyRound, Loader2, LogOut, QrCode, Utensils } from 'lucide-react';
import { toast } from 'sonner';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { getRoleHomePath } from '@/lib/domain/auth';
import {
  completeTemporaryPasswordChange,
  fetchRoleProfile,
} from '@/lib/firebase/authService';
import type { StaffDoc } from '@/types/firestore';

export default function StaffPortalPage() {
  const router = useRouter();
  const { user, profile, authReady, logout, refreshProfile } = useFirebase();
  const [staffDoc, setStaffDoc] = useState<StaffDoc | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [updatingPw, setUpdatingPw] = useState(false);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !profile) {
      router.replace('/login?redirect=/staff');
      return;
    }
    if (profile.role !== 'staff') {
      router.replace(`${getRoleHomePath(profile.role)}?denied=1`);
      return;
    }

    fetchRoleProfile<StaffDoc>('staff', profile.uid)
      .then((doc) => setStaffDoc(doc))
      .catch(() => setStaffDoc(null));
  }, [authReady, user, profile, router]);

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
      await completeTemporaryPasswordChange(newPassword, 'staff');
      await refreshProfile();
      setStaffDoc((prev) =>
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
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {!authReady || !profile || profile.role !== 'staff' ? (
          <div className="space-y-6">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        ) : (
          <div className="space-y-6">
            <Card className="p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#FF8A3D]">
                    <Utensils className="h-4 w-4" />
                    <span>Kitchen Staff Portal</span>
                  </div>
                  <h1 className="mt-1 font-heading text-2xl font-bold sm:text-3xl">
                    {staffDoc?.name ?? profile.displayName}
                  </h1>
                  <p className="mt-1 text-sm text-[var(--mealo-muted)]">
                    Staff ID:{' '}
                    <strong className="font-mono text-[var(--mealo-charcoal)]">
                      {staffDoc?.staffId ?? profile.staffCode ?? '—'}
                    </strong>{' '}
                    · {staffDoc?.department ?? profile.department ?? 'Kitchen'} · Shift{' '}
                    {staffDoc?.shift ?? profile.shift ?? 1}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Badge variant="success">{profile.status}</Badge>
                  <Button asChild size="staff">
                    <Link href="/staff/menu">
                      <Utensils className="h-4 w-4" />
                      <span>Menu Availability</span>
                    </Link>
                  </Button>
                  <Button asChild variant="accent" size="staff">
                    <Link href="/staff/slots">
                      <Clock className="h-4 w-4" />
                      <span>Manage Slots</span>
                    </Link>
                  </Button>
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

            {(profile.mustChangePassword || staffDoc?.mustChangePassword) && (
              <Card className="border-[#FF8A3D]/40 p-6">
                <CardHeader className="p-0 pb-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#FF8A3D]">
                    <KeyRound className="h-4 w-4" />
                    <span>Temporary Password Active</span>
                  </div>
                  <CardTitle className="text-lg">
                    Set your personal kitchen password
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <form
                    onSubmit={handlePasswordUpdate}
                    className="grid gap-4 sm:grid-cols-3 sm:items-end"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="staff-new-pw">New Password</Label>
                      <Input
                        id="staff-new-pw"
                        type="password"
                        placeholder="Min 8 characters"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="staff-confirm-pw">Confirm Password</Label>
                      <Input
                        id="staff-confirm-pw"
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

            <Card className="border-dashed p-6">
              <div className="flex items-start gap-3">
                <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-[#2F9E44]" />
                <div>
                  <p className="font-heading text-base font-semibold">
                    Kitchen Staff menu controls active
                  </p>
                  <p className="mt-1 text-sm text-[var(--mealo-muted)]">
                    Toggle item availability (Available, Limited qty, Unavailable) globally or per 10-minute break slot from{' '}
                    <Link href="/staff/menu" className="font-semibold text-[#2F9E44] hover:underline">
                      Menu Availability
                    </Link>{' '}
                    and manually open/close 10-minute slots or record walk-ins in{' '}
                    <Link href="/staff/slots" className="font-semibold text-[#FF8A3D] hover:underline">
                      Manage Slots
                    </Link>
                    .
                  </p>
                </div>
              </div>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
