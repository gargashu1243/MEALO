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
import type { UserRole } from '@/types/firestore';

const ROLES: {
  id: UserRole;
  label: string;
  desc: string;
  identifierLabel: string;
  identifierPlaceholder: string;
}[] = [
  {
    id: 'student',
    label: 'Student',
    desc: 'Browse today’s menu, place instant or advance orders, and track pickup passes.',
    identifierLabel: 'College Email',
    identifierPlaceholder: 'student@college.edu',
  },
  {
    id: 'staff',
    label: 'Kitchen Staff',
    desc: 'Sign in with your approved Staff ID (e.g. STF-001) or registered email.',
    identifierLabel: 'Staff ID or Email',
    identifierPlaceholder: 'STF-001 or staff email',
  },
  {
    id: 'collector',
    label: 'Eco Collector',
    desc: 'Sign in with your approved Collector ID (e.g. ECO-001) or registered email.',
    identifierLabel: 'Collector ID or Email',
    identifierPlaceholder: 'ECO-001 or collector email',
  },
  {
    id: 'admin',
    label: 'Admin',
    desc: 'Manage approvals, staff accounts, live orders, menu items, and reports.',
    identifierLabel: 'Admin Email',
    identifierPlaceholder: 'admin@college.edu',
  },
];

function getDefaultPostLoginPath(role: UserRole): string {
  return role === 'student' ? '/student/menu' : getRoleHomePath(role);
}

function sanitizeRedirectPath(
  rawRedirect: string | null,
  role: UserRole
): string {
  const defaultPath = getDefaultPostLoginPath(role);
  if (!rawRedirect) return defaultPath;
  const trimmed = rawRedirect.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return defaultPath;
  }
  if (!/^\/(student|staff|collector|admin)(\/|$)/.test(trimmed)) {
    return defaultPath;
  }
  if (role === 'student' && trimmed === '/student') {
    return '/student/menu';
  }
  return isRouteAllowedForRole(role, trimmed) ? trimmed : defaultPath;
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

function mapLoginError(
  err: unknown,
  selectedRole?: UserRole,
  identifier?: string
): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code?: unknown }).code ?? '');
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      const trimmedId = (identifier ?? '').trim();
      if (
        (selectedRole === 'staff' || selectedRole === 'collector') &&
        trimmedId &&
        !trimmedId.includes('@')
      ) {
        return 'Invalid credentials. If you self-registered or use a personal email, sign in with that email address (or Continue with Google) instead of your STF/ECO code.';
      }
      return 'Invalid credentials. Check your ID/email and password.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Email & password sign-in is currently unavailable. Please use Continue with Google.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many login attempts. Wait a moment before trying again.';
    }
    if (code === 'auth/popup-closed-by-user') {
      return 'Google sign-in popup was closed before completing.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site or sign in with your email and password.';
    }
    if (code === 'auth/cancelled-popup-request') {
      return 'A Google sign-in window is already open. Please finish or close it and try again.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'Google Sign-In is not yet authorized for this preview domain in Firebase Auth. Use email & password or add this domain under Firebase Auth Authorized Domains.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error while reaching Firebase Auth. Check your connection and try again.';
    }
    if (code === 'auth/user-disabled') {
      return 'This account has been disabled in Firebase Authentication.';
    }
    if (code === 'auth/account-exists-with-different-credential') {
      return 'An account already exists with this email using a different sign-in method. Sign in with your email and password.';
    }
  }
  return err instanceof Error
    ? extractReadableError(err.message)
    : 'Unable to sign in.';
}

function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'Admin';
    case 'staff':
      return 'Kitchen Staff';
    case 'collector':
      return 'Eco Collector';
    case 'student':
    default:
      return 'Student';
  }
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
    signInWithCredentials,
    signInWithGoogle,
    refreshProfile,
    logout,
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
    router.prefetch('/student/menu');
  }, [router]);

  useEffect(() => {
    if (!authReady || !profile || busy) return;
    let cancelled = false;
    const target = sanitizeRedirectPath(redirectParam, profile.role);

    const navigateIfSessionReady = async () => {
      if (redirectParam) {
        try {
          const check = await fetch('/api/auth/session', {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
          });
          const data = (await check.json().catch(() => null)) as {
            valid?: boolean;
          } | null;
          if (!data?.valid) {
            const refreshed = await refreshProfile().catch(() => null);
            if (!refreshed || cancelled) return;
            const retry = await fetch('/api/auth/session', {
              method: 'GET',
              credentials: 'include',
              cache: 'no-store',
            });
            const retryData = (await retry.json().catch(() => null)) as {
              valid?: boolean;
            } | null;
            if (!retryData?.valid) {
              if (!cancelled) {
                setFormError(
                  'Your browser blocked the login cookie in this embedded frame. Open Mealo in a new tab or allow cookies, then sign in.'
                );
              }
              return;
            }
          }
        } catch {
          return;
        }
      }
      if (!cancelled) {
        router.replace(target);
      }
    };

    void navigateIfSessionReady();
    return () => {
      cancelled = true;
    };
  }, [authReady, profile, busy, redirectParam, refreshProfile, router]);

  const handleCredentialSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier || !password) {
      setFormError('Enter both your ID / email and password.');
      return;
    }

    const lowerId = cleanIdentifier.toLowerCase();
    const looksLikeRoleCode =
      lowerId.startsWith('stf-') ||
      lowerId.startsWith('eco-') ||
      lowerId.startsWith('col-');
    if (
      (selectedRole === 'student' || selectedRole === 'admin') &&
      !cleanIdentifier.includes('@') &&
      !looksLikeRoleCode
    ) {
      setFormError(
        `Enter your registered ${selectedRole === 'admin' ? 'admin' : 'college'} email address (e.g. name@college.edu) or use Continue with Google.`
      );
      return;
    }

    setBusy(true);
    try {
      const loaded = await signInWithCredentials({
        identifier: cleanIdentifier,
        password,
        selectedRole,
      });
      if (loaded.role !== selectedRole) {
        toast.success(
          `Signed in as ${getRoleLabel(loaded.role)} (${loaded.displayName})`
        );
      } else {
        toast.success(`Welcome back, ${loaded.displayName}`);
      }
      router.replace(sanitizeRedirectPath(redirectParam, loaded.role));
    } catch (err) {
      const msg = mapLoginError(err, selectedRole, cleanIdentifier);
      setFormError(msg);
      toast.error('Sign in failed', { description: msg });
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setFormError(null);
    setBusy(true);
    try {
      const loaded = await signInWithGoogle();
      if (loaded) {
        if (loaded.role !== selectedRole) {
          toast.success(
            `Signed in as ${getRoleLabel(loaded.role)} (${loaded.displayName})`
          );
        } else {
          toast.success(`Signed in as ${loaded.displayName}`);
        }
        router.replace(sanitizeRedirectPath(redirectParam, loaded.role));
      } else {
        toast.info('Complete your registration details to continue.');
        router.push('/register');
      }
    } catch (err) {
      const msg = mapLoginError(err, selectedRole);
      setFormError(msg);
      toast.error('Sign in blocked', { description: msg });
      setBusy(false);
    }
  };

  const renderRoleIcon = (roleId: UserRole) => {
    if (roleId === 'admin') {
      return <Shield className="mt-0.5 h-5 w-5 shrink-0 text-[#2F9E44]" />;
    }
    if (roleId === 'collector') {
      return <Recycle className="mt-0.5 h-5 w-5 shrink-0 text-[#2F9E44]" />;
    }
    return <Utensils className="mt-0.5 h-5 w-5 shrink-0 text-[#FF8A3D]" />;
  };

  const showPendingBanner = pendingParam || accountGate?.kind === 'pending';
  const showRejectedBanner = rejectedParam || accountGate?.kind === 'rejected';
  const showBlockedBanner = blockedParam || isBlocked || accountGate?.kind === 'blocked';

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-10">
        <Link
          href="/"
          className="mb-5 inline-flex w-fit items-center gap-2 text-sm font-medium text-[var(--mealo-muted)] hover:text-[#2F9E44]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Home</span>
        </Link>

        <Card className="p-5 sm:p-8">
          <CardHeader className="p-0 pb-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2F9E44]">
              <Leaf className="h-4 w-4" />
              <span>Mealo Campus Dining</span>
            </div>
            <CardTitle className="mt-2 text-2xl sm:text-3xl">
              Sign in to continue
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
                  Please sign in with the matching account role to view that section.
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
                  className="mb-5 flex items-center gap-2.5 rounded-2xl border border-[#2F9E44]/30 bg-[#2F9E44]/8 p-3.5 text-sm text-[var(--mealo-charcoal)]"
                >
                  <KeyRound className="h-4 w-4 shrink-0 text-[#2F9E44]" />
                  <span>Sign in below to go straight to your dashboard.</span>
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
                  className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold sm:text-sm transition-colors ${
                    selectedRole === r.id
                      ? 'border-[#2F9E44] bg-[#2F9E44] text-white shadow-sm'
                      : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <div className="mt-4 rounded-2xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] p-4">
              <div className="flex items-start gap-3">
                {renderRoleIcon(selectedRole)}
                <div className="min-w-0">
                  <p className="font-heading text-sm font-semibold sm:text-base">
                    {activeRoleMeta.label} Sign In
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--mealo-muted)] sm:text-sm">
                    {activeRoleMeta.desc}
                  </p>
                </div>
              </div>
            </div>

            {isGooglePendingOnboarding && (
              <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-[#FF8A3D]/35 bg-[#FF8A3D]/10 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#2F9E44]" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">
                      Google signed in as {user?.email}
                    </p>
                    <p className="text-xs text-[var(--mealo-muted)]">
                      Finish registration to activate your Mealo account.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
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
              className="mt-5 space-y-4"
            >
              {formError && (
                <div
                  role="alert"
                  className="flex flex-col gap-2 rounded-2xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3.5 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                    <span>{formError}</span>
                  </div>
                  {formError.toLowerCase().includes('cookie') && (
                    <div>
                      <a
                        href="/login"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center rounded-lg border border-current px-3 py-1 text-xs font-semibold hover:bg-[#EF4444]/10"
                      >
                        Open Mealo in New Tab
                      </a>
                    </div>
                  )}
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

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={busy}
                  onClick={handleGoogleSignIn}
                  className="sm:w-auto"
                >
                  Continue with Google
                </Button>
              </div>
            </form>

            <div className="mt-6 flex flex-col items-center justify-between gap-2 border-t border-[var(--mealo-border)] pt-4 text-center text-sm text-[var(--mealo-muted)] sm:flex-row sm:text-left">
              <span>
                New here?{' '}
                <Link
                  href="/register"
                  className="font-semibold text-[#2F9E44] hover:underline"
                >
                  Create an account
                </Link>
              </span>
              <span className="text-xs">
                Students get instant menu access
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
