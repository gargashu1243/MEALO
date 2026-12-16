'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Eye,
  EyeOff,
  GraduationCap,
  Leaf,
  Loader2,
  Recycle,
  Utensils,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { Navbar } from '@/components/common/Navbar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  getRoleHomePath,
  PENDING_APPROVAL_MESSAGE,
  validateSelfRegistration,
  type CampusShift,
} from '@/lib/domain/auth';
import { registerAccount } from '@/lib/firebase/authService';
import type { SelfRegistrationRole } from '@/types/firestore';

const SELF_ROLES: {
  id: SelfRegistrationRole;
  label: string;
  subtitle: string;
  badge: string;
}[] = [
  {
    id: 'student',
    label: 'Student',
    subtitle: 'Instant access after registration',
    badge: 'Active immediately',
  },
  {
    id: 'staff',
    label: 'Kitchen Staff',
    subtitle: 'Prep queue, QR verification & kitchen ops',
    badge: 'Requires Admin approval',
  },
  {
    id: 'collector',
    label: 'Eco Collector',
    subtitle: 'Food waste & water reuse pickup logs',
    badge: 'Requires Admin approval',
  },
];

function extractAuthError(err: unknown): {
  code: string;
  message: string;
} {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code?: unknown }).code ?? '');
    if (code === 'auth/email-already-in-use') {
      return {
        code,
        message: 'This email is already registered. Please sign in instead.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        code,
        message:
          'Email & password sign-up is currently unavailable. Please use Google Sign-In below.',
      };
    }
    if (code === 'auth/weak-password') {
      return {
        code,
        message:
          'Password is too weak. Use at least 8 characters with letters and numbers.',
      };
    }
    if (code === 'auth/popup-closed-by-user') {
      return {
        code,
        message: 'Google sign-in window was closed before completing.',
      };
    }
    if (code === 'auth/popup-blocked') {
      return {
        code,
        message:
          'Your browser blocked the Google sign-in popup. Allow popups for this site or register with email & password.',
      };
    }
    if (code === 'auth/cancelled-popup-request') {
      return {
        code,
        message:
          'A Google sign-in window is already open. Please finish or close it and try again.',
      };
    }
    if (code === 'auth/unauthorized-domain') {
      return {
        code,
        message:
          'Google Sign-In is not authorized for this preview domain yet. Please use email & password registration.',
      };
    }
    if (code === 'auth/network-request-failed') {
      return {
        code,
        message:
          'Network error reaching Firebase Auth. Check your connection and try again.',
      };
    }
    if (code === 'auth/invalid-email') {
      return {
        code,
        message: 'Enter a valid email address.',
      };
    }
  }
  const rawMessage =
    err instanceof Error ? err.message : 'Unable to register right now.';
  let cleanMessage = rawMessage;
  if (rawMessage.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        cleanMessage = parsed.error.trim();
      }
    } catch {
      // ignore non-JSON
    }
  }
  return {
    code: 'unknown',
    message: cleanMessage,
  };
}

function getDefaultPostAuthPath(role: string): string {
  if (role === 'student') return '/student/menu';
  return getRoleHomePath(role as 'staff' | 'collector' | 'admin');
}

function RegisterContent() {
  const router = useRouter();
  const { locale } = useAppPreferences();
  const { user, profile, authReady, signInWithGoogle, refreshProfile, logout } =
    useFirebase();

  const [role, setRole] = useState<SelfRegistrationRole>('student');
  const [name, setName] = useState('');
  const [collegeId, setCollegeId] = useState('');
  const [departmentOrZone, setDepartmentOrZone] = useState('');
  const [email, setEmail] = useState('');
  const [shift, setShift] = useState<CampusShift>(1);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formBanner, setFormBanner] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingSubmitted, setPendingSubmitted] = useState<{
    name: string;
    role: 'staff' | 'collector';
    email: string;
  } | null>(null);

  const isGooglePendingOnboarding = Boolean(
    authReady &&
      user &&
      !profile &&
      !submitting &&
      user.providerData.some((p) => p.providerId === 'google.com')
  );

  useEffect(() => {
    router.prefetch('/student/menu');
  }, [router]);

  useEffect(() => {
    if (authReady && profile && !submitting) {
      router.replace(getDefaultPostAuthPath(profile.role));
    }
  }, [authReady, profile, submitting, router]);

  useEffect(() => {
    if (isGooglePendingOnboarding && user) {
      if (user.displayName && !name) setName(user.displayName);
      if (user.email && !email) setEmail(user.email);
    }
  }, [isGooglePendingOnboarding, user, name, email]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormBanner(null);

    const check = validateSelfRegistration({
      role,
      name,
      email,
      phone,
      shift,
      collegeId,
      departmentOrZone,
      password,
      requirePassword: !isGooglePendingOnboarding,
    });

    const nextErrors = { ...check.errors };
    if (!isGooglePendingOnboarding && password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);

    try {
      const result = await registerAccount({
        role,
        name,
        email,
        phone,
        shift,
        collegeId: role === 'student' ? collegeId : undefined,
        departmentOrZone: role !== 'student' ? departmentOrZone : undefined,
        password: isGooglePendingOnboarding ? undefined : password,
        preferredLang: locale,
        existingUser: isGooglePendingOnboarding ? user : null,
      });

      if (result.status === 'pending') {
        setPendingSubmitted({
          name: name.trim(),
          role: role === 'collector' ? 'collector' : 'staff',
          email: email.trim().toLowerCase(),
        });
        toast.info(PENDING_APPROVAL_MESSAGE);
        setSubmitting(false);
        return;
      }

      await refreshProfile();
      toast.success('Account ready! Opening today’s menu.');
      router.replace('/student/menu');
    } catch (err) {
      const parsed = extractAuthError(err);
      setFormBanner(parsed.message);
      toast.error('Registration failed', { description: parsed.message });
      setSubmitting(false);
    }
  };

  const handleGooglePrefill = async () => {
    setFormBanner(null);
    setSubmitting(true);
    try {
      const loaded = await signInWithGoogle();
      if (loaded) {
        toast.success(`Welcome back, ${loaded.displayName}`);
        router.replace(getDefaultPostAuthPath(loaded.role));
      } else {
        toast.info('Google connected. Complete your registration fields below.');
        setSubmitting(false);
      }
    } catch (err) {
      const parsed = extractAuthError(err);
      setFormBanner(parsed.message);
      toast.error('Google Sign-In blocked', { description: parsed.message });
      setSubmitting(false);
    }
  };

  const renderRoleIcon = (roleId: SelfRegistrationRole) => {
    if (roleId === 'collector') {
      return <Recycle className="h-4 w-4 text-[#2F9E44]" />;
    }
    if (roleId === 'staff') {
      return <Utensils className="h-4 w-4 text-[#FF8A3D]" />;
    }
    return <GraduationCap className="h-4 w-4 text-[#2F9E44]" />;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]">
      <Navbar />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <Link
          href="/login"
          className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-[var(--mealo-muted)] hover:text-[#2F9E44]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Sign In</span>
        </Link>

        {pendingSubmitted ? (
          <Card className="p-6 sm:p-8">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F59E0B]/15 text-[#B45309] dark:text-[#FCD34D]">
                <Clock3 className="h-6 w-6" />
              </div>
              <div>
                <h1 className="font-heading text-2xl font-bold">
                  Registration Submitted
                </h1>
                <p className="mt-1.5 text-sm font-semibold text-[#B45309] dark:text-[#FCD34D]">
                  {PENDING_APPROVAL_MESSAGE}
                </p>
                <p className="mt-2 text-sm text-[var(--mealo-muted)]">
                  Your{' '}
                  <strong>
                    {pendingSubmitted.role === 'staff'
                      ? 'Kitchen Staff'
                      : 'Eco Collector'}
                  </strong>{' '}
                  request for <strong>{pendingSubmitted.name}</strong> (
                  {pendingSubmitted.email}) has been queued for the canteen
                  administrator. Once approved, your official{' '}
                  {pendingSubmitted.role === 'staff' ? 'STF' : 'ECO'} ID will be
                  assigned and you can sign in using your registered email (or
                  Google).
                </p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Button asChild>
                    <Link href="/login?pending=1">Go to Sign In</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link href="/">Back to Home</Link>
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        ) : (
          <Card className="p-6 sm:p-8">
            <CardHeader className="p-0 pb-6">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
                {renderRoleIcon(role)}
                <span>Mealo Account Registration</span>
              </div>
              <CardTitle className="mt-2 text-2xl sm:text-3xl">
                Create your campus canteen account
              </CardTitle>
              <p className="mt-1.5 text-sm text-[var(--mealo-muted)]">
                Student accounts activate right away. Kitchen Staff and Eco
                Collector accounts stay pending until approved by Admin.
              </p>
            </CardHeader>

            <CardContent className="p-0">
              {isGooglePendingOnboarding && (
                <div className="mb-6 flex flex-col gap-2 rounded-2xl border border-[#2F9E44]/30 bg-[#2F9E44]/8 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#2F9E44]" />
                    <div className="text-sm">
                      <p className="font-semibold">
                        Google signed in ({user?.email})
                      </p>
                      <p className="text-xs text-[var(--mealo-muted)]">
                        Choose your role and finish your profile details below.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => logout()}
                  >
                    Use Different Email
                  </Button>
                </div>
              )}

              {formBanner && (
                <div
                  role="alert"
                  className="mb-6 flex items-start gap-2.5 rounded-2xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-4 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
                >
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
                  <span>{formBanner}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Select Account Role</Label>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {SELF_ROLES.map((item) => {
                      const active = role === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setRole(item.id);
                            setFieldErrors({});
                            setFormBanner(null);
                          }}
                          aria-pressed={active}
                          className={`rounded-xl border p-3 text-left transition-colors ${
                            active
                              ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                              : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
                          }`}
                        >
                          <span className="block text-sm font-bold">
                            {item.label}
                          </span>
                          <span
                            className={`mt-0.5 block text-[11px] ${
                              active ? 'text-white/90' : 'text-[var(--mealo-muted)]'
                            }`}
                          >
                            {item.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {role !== 'student' && (
                    <p className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-3 py-2 text-xs font-medium text-[#B45309] dark:text-[#FCD34D]">
                      {role === 'staff' ? 'Kitchen Staff' : 'Eco Collector'}{' '}
                      registrations start with status <strong>Pending</strong>{' '}
                      and require admin approval before sign-in.
                    </p>
                  )}
                  {fieldErrors.role && (
                    <p className="text-xs font-medium text-[#EF4444]">
                      {fieldErrors.role}
                    </p>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-name">Full Name</Label>
                    <Input
                      id="reg-name"
                      name="name"
                      type="text"
                      placeholder="e.g. Aarav Sharma"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.name)}
                    />
                    {fieldErrors.name && (
                      <p className="text-xs font-medium text-[#EF4444]">
                        {fieldErrors.name}
                      </p>
                    )}
                  </div>

                  {role === 'student' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-college-id">College ID</Label>
                      <Input
                        id="reg-college-id"
                        name="collegeId"
                        type="text"
                        placeholder="e.g. CS2026-042"
                        value={collegeId}
                        onChange={(e) => setCollegeId(e.target.value)}
                        aria-invalid={Boolean(fieldErrors.collegeId)}
                      />
                      {fieldErrors.collegeId && (
                        <p className="text-xs font-medium text-[#EF4444]">
                          {fieldErrors.collegeId}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-dept-zone">
                        {role === 'staff'
                          ? 'Kitchen Counter / Section'
                          : 'Collection Zone'}
                      </Label>
                      <Input
                        id="reg-dept-zone"
                        name="departmentOrZone"
                        type="text"
                        placeholder={
                          role === 'staff'
                            ? 'e.g. Main Hot Counter'
                            : 'e.g. North Compost Yard'
                        }
                        value={departmentOrZone}
                        onChange={(e) => setDepartmentOrZone(e.target.value)}
                        aria-invalid={Boolean(fieldErrors.departmentOrZone)}
                      />
                      {fieldErrors.departmentOrZone && (
                        <p className="text-xs font-medium text-[#EF4444]">
                          {fieldErrors.departmentOrZone}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-email">
                      {role === 'student' ? 'College Email' : 'Work Email'}
                    </Label>
                    <Input
                      id="reg-email"
                      name="email"
                      type="email"
                      placeholder="name@college.edu"
                      value={email}
                      disabled={isGooglePendingOnboarding}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.email)}
                    />
                    {fieldErrors.email && (
                      <p className="text-xs font-medium text-[#EF4444]">
                        {fieldErrors.email}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-phone">Phone Number</Label>
                    <Input
                      id="reg-phone"
                      name="phone"
                      type="tel"
                      placeholder="9876543210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.phone)}
                    />
                    {fieldErrors.phone && (
                      <p className="text-xs font-medium text-[#EF4444]">
                        {fieldErrors.phone}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Campus Shift</Label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setShift(1)}
                      aria-pressed={shift === 1}
                      className={`min-h-[48px] rounded-xl border px-4 py-2.5 text-left transition-colors ${
                        shift === 1
                          ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                          : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
                      }`}
                    >
                      <span className="block text-sm font-semibold">
                        Shift 1
                      </span>
                      <span
                        className={`block text-xs ${
                          shift === 1
                            ? 'text-white/85'
                            : 'text-[var(--mealo-muted)]'
                        }`}
                      >
                        Morning · 7:30 AM – 2:30 PM
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShift(2)}
                      aria-pressed={shift === 2}
                      className={`min-h-[48px] rounded-xl border px-4 py-2.5 text-left transition-colors ${
                        shift === 2
                          ? 'border-[#2F9E44] bg-[#2F9E44] text-white'
                          : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/10'
                      }`}
                    >
                      <span className="block text-sm font-semibold">
                        Shift 2
                      </span>
                      <span
                        className={`block text-xs ${
                          shift === 2
                            ? 'text-white/85'
                            : 'text-[var(--mealo-muted)]'
                        }`}
                      >
                        Afternoon · 1:30 PM – 8:30 PM
                      </span>
                    </button>
                  </div>
                  {fieldErrors.shift && (
                    <p className="text-xs font-medium text-[#EF4444]">
                      {fieldErrors.shift}
                    </p>
                  )}
                </div>

                {!isGooglePendingOnboarding && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="reg-password">Password</Label>
                      <div className="relative">
                        <Input
                          id="reg-password"
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          placeholder="Minimum 8 characters"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          aria-invalid={Boolean(fieldErrors.password)}
                          className="pr-11"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={
                            showPassword ? 'Hide password' : 'Show password'
                          }
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--mealo-muted)] hover:text-[var(--mealo-charcoal)]"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      {fieldErrors.password && (
                        <p className="text-xs font-medium text-[#EF4444]">
                          {fieldErrors.password}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="reg-confirm-password">
                        Confirm Password
                      </Label>
                      <Input
                        id="reg-confirm-password"
                        name="confirmPassword"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Re-enter password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        aria-invalid={Boolean(fieldErrors.confirmPassword)}
                      />
                      {fieldErrors.confirmPassword && (
                        <p className="text-xs font-medium text-[#EF4444]">
                          {fieldErrors.confirmPassword}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-2 flex flex-col gap-3 sm:flex-row">
                  <Button
                    type="submit"
                    size="lg"
                    disabled={submitting}
                    className="flex-1"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Submitting...</span>
                      </>
                    ) : role === 'student' ? (
                      <span>
                        {isGooglePendingOnboarding
                          ? 'Complete Student Registration'
                          : 'Create Student Account'}
                      </span>
                    ) : (
                      <span>
                        Submit{' '}
                        {role === 'staff' ? 'Kitchen Staff' : 'Eco Collector'}{' '}
                        Request
                      </span>
                    )}
                  </Button>

                  {!isGooglePendingOnboarding && (
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      disabled={submitting}
                      onClick={handleGooglePrefill}
                    >
                      <Leaf className="h-4 w-4 text-[#2F9E44]" />
                      <span>Use Google Account</span>
                    </Button>
                  )}
                </div>
              </form>

              <div className="mt-6 border-t border-[var(--mealo-border)] pt-4 text-center text-sm text-[var(--mealo-muted)]">
                <span>Already have an approved account? </span>
                <Link
                  href="/login"
                  className="font-semibold text-[#2F9E44] hover:underline"
                >
                  Sign in here
                </Link>
              </div>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={<div className="min-h-screen bg-[var(--mealo-cream)]" />}
    >
      <RegisterContent />
    </Suspense>
  );
}
