'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Eye,
  EyeOff,
  KeyRound,
  Leaf,
  Loader2,
  Recycle,
  Shield,
  ShieldAlert,
  Utensils,
} from 'lucide-react';
import { toast } from 'sonner';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  getRoleHomePath,
  isRouteAllowedForRole,
  PENDING_APPROVAL_MESSAGE,
} from '@/lib/domain/auth';
import { signInWithIdentifierAndPassword } from '@/lib/firebase/authService';
import type { UserRole } from '@/types/firestore';

const ROLES: {
  id: UserRole;
  label: string;
  desc: string;
  route: string;
  identifierLabel: string;
  identifierPlaceholder: string;
}[] = [
  {
    id: 'student',
    label: 'Student',
    desc: 'Order instantly with live queue ETAs or schedule advance Needed-by meals.',
    route: '/student',
    identifierLabel: 'College Email',
    identifierPlaceholder: 'student@college.edu',
  },
  {
    id: 'staff',
    label: 'Kitchen Staff',
    desc: 'Sign in with your approved Staff ID (STF-001) or registered email.',
    route: '/staff',
    identifierLabel: 'Staff ID or Email',
    identifierPlaceholder: 'STF-001 or staff email',
  },
  {
    id: 'collector',
    label: 'Eco Collector',
    desc: 'Sign in with your approved Collector ID (ECO-001) or registered email.',
    route: '/collector',
    identifierLabel: 'Collector ID or Email',
    identifierPlaceholder: 'ECO-001 or collector email',
  },
  {
    id: 'admin',
    label: 'Admin',
    desc: 'Approve pending Staff & Collector requests, manage IDs, and audit operations.',
    route: '/admin',
    identifierLabel: 'Admin Email',
    identifierPlaceholder: 'admin@college.edu',
  },
];

function sanitizeRedirectPath(
  rawRedirect: string | null,
  role: UserRole
): string {
  if (!rawRedirect) return getRoleHomePath(role);
  const trimmed = rawRedirect.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return getRoleHomePath(role);
  }
  if (!/^\/(student|staff|collector|admin)(\/|$)/.test(trimmed)) {
    return getRoleHomePath(role);
  }
  return isRouteAllowedForRole(role, trimmed)
    ? trimmed
    : getRoleHomePath(role);
}

function extractReadableError(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      // ignore non-JSON
    }
  }
  return raw;
}

function mapLoginError(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code?: unknown }).code ?? '');
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      return 'Invalid credentials. Check your ID/email and password.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Email/Password authentication is not yet enabled in Firebase Console. Enable Email/Password in Authentication -> Sign-in method, or use Continue with Google.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many login attempts. Wait a moment before trying again.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Google sign-in popup was closed before completing.';
    }
  }
  return err instanceof Error
    ? extractReadableError(err.message)
    : 'Unable to sign in.';
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialRole = (searchParams.get('role') as UserRole) || 'student';
  const redirectParam = searchParams.get('redirect');
  const blockedParam = searchParams.get('blocked') === '1';
  const pendingParam = searchParams.get('pending') === '1';
  const rejectedParam = searchParams.get('rejected') === '1';
  const deniedParam = searchParams.get('denied') === '1';

  const [selectedRole, setSelectedRole] = useState<UserRole>(
    ROLES.some((r) => r.id === initialRole) ? initialRole : 'student'
  );
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const {
    user,
    profile,
    authReady,
    isBlocked,
    accountGate,
    signInWithGoogle,
    logout,
    refreshProfile,
  } = useFirebase();

  const activeRoleMeta =
    ROLES.find((r) => r.id === selectedRole) ?? ROLES[0];

  const isGooglePendingOnboarding = Boolean(
    authReady &&
      user &&
      !profile &&
      user.providerData.some((p) => p.providerId === 'google.com')
  );

  useEffect(() => {
    if (authReady && profile && !busy) {
      const target = sanitizeRedirectPath(redirectParam, profile.role);
      router.replace(target);
    }
  }, [authReady, profile, busy, redirectParam, router]);

  const handleCredentialSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!identifier.trim() || !password) {
      setFormError('Enter both your ID / email and password.');
      return;
    }

    setBusy(true);
    try {
      const result = await signInWithIdentifierAndPassword({
        identifier,
        password,
        selectedRole,
      });
      await refreshProfile();
      toast.success('Signed in successfully');
      router.replace(sanitizeRedirectPath(redirectParam, result.role));
    } catch (err) {
      const msg = mapLoginError(err);
      setFormError(msg);
      toast.error('Sign in blocked', { description: msg });
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setFormError(null);
    setBusy(true);
    try {
      const loaded = await signInWithGoogle();
      if (loaded) {
        toast.success(`Signed in as ${loaded.displayName}`);
        router.replace(sanitizeRedirectPath(redirectParam, loaded.role));
      } else {
        toast.info('Complete your registration details to continue.');
        router.push('/register');
      }
    } catch (err) {
      const msg = mapLoginError(err);
      setFormError(msg);
      toast.error('Authentication blocked', { description: msg });
    } finally {
      setBusy(false);
    }
  };

  const renderRoleIcon = (roleId: UserRole) => {
    if (roleId === 'admin') {
      return <Shield className="mt-0.5 h-5 w-5 text-[#2F9E44]" />;
    }
    if (roleId === 'collector') {
      return <Recycle className="mt-0.5 h-5 w-5 text-[#2F9E44]" />;
    }
    return <Utensils className="mt-0.5 h-5 w-5 text-[#FF8A3D]" />;
  };

  const showPendingBanner = pendingParam || accountGate?.kind === 'pending';
  const showRejectedBanner = rejectedParam || accountGate?.kind === 'rejected';
  const showBlockedBanner = blockedParam || isBlocked || accountGate?.kind === 'blocked';

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-[var(--mealo-muted)] hover:text-[#2F9E44]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Mealo Home</span>
        </Link>

        <Card className="p-6 sm:p-8">
          <CardHeader className="p-0 pb-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
              <Leaf className="h-4 w-4" />
              <span>Mealo Role Access</span>
            </div>
            <CardTitle className="mt-2 text-2xl sm:text-3xl">
              Sign in to your canteen portal
            </CardTitle>
          </CardHeader>

          <CardContent className="p-0">
            {showPendingBanner && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4 text-sm text-[#B45309] dark:text-[#FCD34D]"
              >
                <Clock3 className="mt-0.5 h-5 w-5 shrink-0" />
                <span>{PENDING_APPROVAL_MESSAGE}</span>
              </div>
            )}

            {showRejectedBanner && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#EF4444]/35 bg-[#EF4444]/10 p-4 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
                <span>
                  {accountGate?.kind === 'rejected' && accountGate.reason
                    ? `Your account request was rejected: ${accountGate.reason}`
                    : 'Your account request was rejected by a canteen administrator.'}
                </span>
              </div>
            )}

            {showBlockedBanner && (
              <div
                role="alert"
                className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#EF4444]/35 bg-[#EF4444]/10 p-4 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
                <span>
                  Your account has been blocked by a canteen administrator. Please contact the Admin desk to restore access.
                </span>
              </div>
            )}

            {deniedParam && (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4 text-sm text-[#B45309] dark:text-[#FCD34D]"
              >
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                <span>
                  That portal is restricted to an approved account of a different role. Sign in with the appropriate account below.
                </span>
              </div>
            )}

            {redirectParam &&
              !showBlockedBanner &&
              !showPendingBanner &&
              !showRejectedBanner &&
              !deniedParam && (
                <div
                  role="status"
                  className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#3B82F6]/30 bg-[#3B82F6]/10 p-4 text-sm text-[#1D4ED8] dark:text-[#93C5FD]"
                >
                  <KeyRound className="mt-0.5 h-5 w-5 shrink-0" />
                  <span>
                    Please sign in to continue to <strong>{redirectParam}</strong>.
                  </span>
                </div>
              )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ROLES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setSelectedRole(r.id);
                    setFormError(null);
                  }}
                  aria-pressed={selectedRole === r.id}
                  className={`min-h-[44px] rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                    selectedRole === r.id
                      ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                      : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <div className="mt-5 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
              <div className="flex items-start gap-3">
                {renderRoleIcon(selectedRole)}
                <div>
                  <p className="font-heading text-base font-semibold">
                    {activeRoleMeta.label} Portal ({activeRoleMeta.route})
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--mealo-muted)]">
                    {activeRoleMeta.desc}
                  </p>
                </div>
              </div>
            </div>

            {isGooglePendingOnboarding && (
              <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-[#FF8A3D]/35 bg-[#FF8A3D]/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#2F9E44]" />
                  <div>
                    <p className="text-sm font-semibold">
                      Google signed in as {user?.email}
                    </p>
                    <p className="text-xs text-[var(--mealo-muted)]">
                      Finish registration to activate your Mealo account, or sign out to use another account.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button asChild size="sm">
                    <Link href="/register">Complete Registration</Link>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={logout}
                  >
                    Sign Out
                  </Button>
                </div>
              </div>
            )}

            <form
              onSubmit={handleCredentialSignIn}
              noValidate
              className="mt-6 space-y-4"
            >
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3.5 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="login-identifier">
                  {activeRoleMeta.identifierLabel}
                </Label>
                <Input
                  id="login-identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  placeholder={activeRoleMeta.identifierPlaceholder}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="login-password">Password</Label>
                <div className="relative">
                  <Input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--mealo-muted)] hover:text-[var(--mealo-charcoal)]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

                <div className="flex flex-col gap-3 pt-1 sm:flex-row">
                  <Button
                    type="submit"
                    size="lg"
                    disabled={busy}
                    className="flex-1"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Signing in...</span>
                      </>
                    ) : (
                      <span>Sign In as {activeRoleMeta.label}</span>
                    )}
                  </Button>

                  {(selectedRole === 'student' || selectedRole === 'admin') && (
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      disabled={busy}
                      onClick={handleGoogleSignIn}
                    >
                      Continue with Google
                    </Button>
                  )}
                </div>
              </form>

            <div className="mt-6 flex flex-col items-center justify-between gap-2 border-t border-[var(--mealo-border)] pt-4 text-sm text-[var(--mealo-muted)] sm:flex-row">
              <span>
                Need an account?{' '}
                <Link
                  href="/register"
                  className="font-semibold text-[#2F9E44] hover:underline"
                >
                  Register as Student, Staff, or Eco Collector
                </Link>
              </span>
              <span className="text-xs">
                Staff &amp; Collector accounts require Admin approval
              </span>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={<div className="min-h-screen bg-[var(--mealo-cream)]" />}
    >
      <LoginContent />
    </Suspense>
  );
}
