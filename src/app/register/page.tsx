'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  GraduationCap,
  Leaf,
  Loader2,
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
  validateStudentRegistration,
  type CampusShift,
} from '@/lib/domain/auth';
import { registerStudentAccount } from '@/lib/firebase/authService';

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
          'Email/Password sign-in is disabled in Firebase Console (project utility-rune-4cb1c). Enable Email/Password in Authentication -> Sign-in method, or use Continue with Google below.',
      };
    }
    if (code === 'auth/weak-password') {
      return {
        code,
        message: 'Password is too weak. Use at least 8 characters with letters and numbers.',
      };
    }
    if (code === 'auth/popup-closed-by-user') {
      return {
        code,
        message: 'Google sign-in window was closed before completing.',
      };
    }
  }
  return {
    code: 'unknown',
    message: err instanceof Error ? err.message : 'Unable to register right now.',
  };
}

function RegisterContent() {
  const router = useRouter();
  const { locale } = useAppPreferences();
  const { user, profile, authReady, signInWithGoogle, refreshProfile, logout } =
    useFirebase();

  const [name, setName] = useState('');
  const [collegeId, setCollegeId] = useState('');
  const [email, setEmail] = useState('');
  const [shift, setShift] = useState<CampusShift>(1);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formBanner, setFormBanner] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isGooglePendingOnboarding = Boolean(user && !profile);

  useEffect(() => {
    if (authReady && profile) {
      router.replace(getRoleHomePath(profile.role));
    }
  }, [authReady, profile, router]);

  useEffect(() => {
    if (user && !profile) {
      if (user.displayName && !name) setName(user.displayName);
      if (user.email && !email) setEmail(user.email);
    }
  }, [user, profile, name, email]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormBanner(null);

    const check = validateStudentRegistration({
      name,
      collegeId,
      email,
      shift,
      phone,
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
      await registerStudentAccount({
        name,
        collegeId,
        email,
        shift,
        phone,
        password: isGooglePendingOnboarding ? undefined : password,
        preferredLang: locale,
        existingUser: isGooglePendingOnboarding ? user : null,
      });
      await refreshProfile();
      toast.success('Student account created! Redirecting to your portal.');
      router.replace('/student');
    } catch (err) {
      const parsed = extractAuthError(err);
      setFormBanner(parsed.message);
      toast.error('Registration failed', { description: parsed.message });
    } finally {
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
        router.replace(getRoleHomePath(loaded.role));
      } else {
        toast.info('Google connected. Complete your College ID, Shift, and Phone below.');
      }
    } catch (err) {
      const parsed = extractAuthError(err);
      setFormBanner(parsed.message);
      toast.error('Google Sign-In failed', { description: parsed.message });
    } finally {
      setSubmitting(false);
    }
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

        <Card className="p-6 sm:p-8">
          <CardHeader className="p-0 pb-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#2F9E44]">
              <GraduationCap className="h-4 w-4" />
              <span>Student Self-Registration</span>
            </div>
            <CardTitle className="mt-2 text-2xl sm:text-3xl">
              Create your campus canteen account
            </CardTitle>
            <p className="mt-1.5 text-sm text-[var(--mealo-muted)]">
              Register with your college ID and campus shift for live FCFS queue ETAs and Advance Needed-by orders.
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
                      Add your College ID, Shift, and Phone number to activate your Student portal.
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
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="reg-email">College Email</Label>
                  <Input
                    id="reg-email"
                    name="email"
                    type="email"
                    placeholder="aarav@college.edu"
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
                    <span className="block text-sm font-semibold">Shift 1</span>
                    <span
                      className={`block text-xs ${
                        shift === 1 ? 'text-white/85' : 'text-[var(--mealo-muted)]'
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
                    <span className="block text-sm font-semibold">Shift 2</span>
                    <span
                      className={`block text-xs ${
                        shift === 2 ? 'text-white/85' : 'text-[var(--mealo-muted)]'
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
                    <Input
                      id="reg-password"
                      name="password"
                      type="password"
                      placeholder="Minimum 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.password)}
                    />
                    {fieldErrors.password && (
                      <p className="text-xs font-medium text-[#EF4444]">
                        {fieldErrors.password}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="reg-confirm-password">Confirm Password</Label>
                    <Input
                      id="reg-confirm-password"
                      name="confirmPassword"
                      type="password"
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
                      <span>Creating Account...</span>
                    </>
                  ) : isGooglePendingOnboarding ? (
                    <span>Complete Student Registration</span>
                  ) : (
                    <span>Create Student Account</span>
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
              <span>Already registered or Staff / Collector / Admin? </span>
              <Link
                href="/login"
                className="font-semibold text-[#2F9E44] hover:underline"
              >
                Sign in here
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--mealo-cream)]" />}>
      <RegisterContent />
    </Suspense>
  );
}
