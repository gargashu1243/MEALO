'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Globe, LogOut, Menu, Moon, Sun, UserCheck, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { useFirebase } from '@/components/providers/FirebaseProvider';
import { PWAInstallButton } from '@/components/common/PWAInstallButton';
import { NotificationBell } from '@/components/common/NotificationBell';
import { Button } from '@/components/ui/button';
import { getRoleHomePath } from '@/lib/domain/auth';

export function Navbar() {
  const t = useTranslations('nav');
  const router = useRouter();
  const { locale, toggleLocale, isDark, toggleTheme } = useAppPreferences();
  const { user, profile, authReady, logout } = useFirebase();
  const [mobileOpen, setMobileOpen] = useState(false);
  const effectiveUid = profile?.uid || user?.uid || '';

  const menuHref =
    profile?.role === 'student'
      ? '/student/menu'
      : profile?.role === 'staff'
        ? '/staff/menu'
        : profile?.role === 'admin'
          ? '/admin/menu'
          : '/#menu';

  const navItems = [
    { href: menuHref, label: t('menu') },
    { href: '/#live-eta', label: t('liveEta') },
    { href: '/#live-status', label: t('orderFlow') },
    { href: '/#green-campus', label: t('greenCampus') },
  ];

  const handleSignOut = async () => {
    setMobileOpen(false);
    await logout();
    router.push('/login');
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[var(--mealo-border)] bg-[var(--mealo-cream)]/90 backdrop-blur-md">
      <a
        href="#main-content"
        className="skip-link"
        onClick={(e) => {
          const target =
            document.getElementById('main-content') ??
            document.querySelector('main');
          if (target) {
            e.preventDefault();
            if (!target.hasAttribute('tabindex')) {
              target.setAttribute('tabindex', '-1');
            }
            target.focus();
          }
        }}
      >
        Skip to main content
      </a>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8 lg:px-8">
        {/* Zone 1: Wordmark */}
        <Link
          href="/"
          className="font-heading text-2xl font-bold tracking-tight text-[#2F9E44] whitespace-nowrap shrink-0"
        >
          Mealo
        </Link>

        {/* Zone 2: Concise single-line nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--mealo-muted)]"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="hover:text-[var(--mealo-charcoal)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        {/* Zone 3: Language toggle, theme toggle, PWA install, and auth actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={
              locale === 'en' ? 'Switch language to Hindi' : 'Switch language to English'
            }
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3 py-2 text-xs font-semibold text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/8 transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="h-3.5 w-3.5 text-[#2F9E44]" />
            <span>{locale === 'en' ? 'EN / हिंदी' : 'हिंदी / EN'}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="hidden sm:inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/8 transition-colors shrink-0"
          >
            {isDark ? (
              <Sun className="h-4 w-4 text-[#FF8A3D]" />
            ) : (
              <Moon className="h-4 w-4 text-[var(--mealo-muted)]" />
            )}
          </button>

          <div className="hidden lg:block">
            <PWAInstallButton />
          </div>

          {authReady && profile && effectiveUid && profile.role && (
            <NotificationBell uid={effectiveUid} role={profile.role} />
          )}

          {authReady && profile ? (
            <div className="hidden sm:flex items-center gap-2">
              <Button asChild size="default">
                <Link href={getRoleHomePath(profile.role)}>
                  <UserCheck className="h-4 w-4" />
                  <span>{t('portal')}</span>
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleSignOut}
                aria-label={t('signOut')}
                title={t('signOut')}
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <Link
                href="/register"
                className="px-3 py-2 text-sm font-semibold text-[var(--mealo-charcoal)] hover:text-[#2F9E44] whitespace-nowrap"
              >
                {t('register')}
              </Link>
              <Button asChild size="default">
                <Link href="/login">{t('signIn')}</Link>
              </Button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            className="inline-flex md:hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] text-[var(--mealo-charcoal)]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-4 py-4 md:hidden">
          <nav className="flex flex-col gap-1">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="flex min-h-[44px] items-center rounded-xl px-3 text-sm font-medium text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/8"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--mealo-border)] pt-3">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] text-[var(--mealo-charcoal)]"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-[#FF8A3D]" />
              ) : (
                <Moon className="h-4 w-4 text-[var(--mealo-muted)]" />
              )}
            </button>
            <PWAInstallButton />
            {profile ? (
              <>
                <Button asChild className="flex-1">
                  <Link
                    href={getRoleHomePath(profile.role)}
                    onClick={() => setMobileOpen(false)}
                  >
                    {t('portal')}
                  </Link>
                </Button>
                <Button type="button" variant="outline" onClick={handleSignOut}>
                  {t('signOut')}
                </Button>
              </>
            ) : (
              <>
                <Button asChild variant="outline" className="flex-1">
                  <Link href="/register" onClick={() => setMobileOpen(false)}>
                    {t('register')}
                  </Link>
                </Button>
                <Button asChild className="flex-1">
                  <Link href="/login" onClick={() => setMobileOpen(false)}>
                    {t('signIn')}
                  </Link>
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
