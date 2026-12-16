'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ClipboardList,
  Globe,
  LogOut,
  Menu,
  Moon,
  Sun,
  User,
  UserCheck,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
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
  const pathname = usePathname();
  const { locale, toggleLocale, isDark, toggleTheme } = useAppPreferences();
  const { user, profile, authReady, logout } = useFirebase();
  const [mobileOpen, setMobileOpen] = useState(false);
  const effectiveUid = profile?.uid || user?.uid || '';

  const navItems = useMemo(() => {
    if (profile?.role === 'student') {
      return [
        {
          href: '/student/menu',
          label: t('menu'),
          icon: UtensilsCrossed,
          active: pathname?.startsWith('/student/menu') ?? false,
        },
        {
          href: '/student/orders',
          label: locale === 'hi' ? 'मेरे ऑर्डर' : 'Orders',
          icon: ClipboardList,
          active: pathname?.startsWith('/student/orders') ?? false,
        },
        {
          href: '/student/wallet',
          label: locale === 'hi' ? 'वॉलेट' : 'Wallet',
          icon: Wallet,
          active: pathname?.startsWith('/student/wallet') ?? false,
        },
        {
          href: '/student',
          label: locale === 'hi' ? 'खाता' : 'Account',
          icon: User,
          active: pathname === '/student',
        },
      ];
    }

    if (profile?.role === 'staff') {
      return [
        {
          href: '/staff',
          label: locale === 'hi' ? 'किचन बोर्ड' : 'Kitchen Board',
          icon: ClipboardList,
          active: pathname === '/staff',
        },
        {
          href: '/staff/menu',
          label: t('menu'),
          icon: UtensilsCrossed,
          active: pathname?.startsWith('/staff/menu') ?? false,
        },
      ];
    }

    if (profile?.role === 'admin') {
      return [
        {
          href: '/admin',
          label: locale === 'hi' ? 'कंसोल' : 'Console',
          icon: UserCheck,
          active: pathname === '/admin',
        },
        {
          href: '/admin/menu',
          label: t('menu'),
          icon: UtensilsCrossed,
          active: pathname?.startsWith('/admin/menu') ?? false,
        },
        {
          href: '/sustainability',
          label: t('greenCampus'),
          icon: Globe,
          active: pathname?.startsWith('/sustainability') ?? false,
        },
      ];
    }

    if (profile?.role === 'collector') {
      return [
        {
          href: '/collector',
          label: locale === 'hi' ? 'कलेक्टर' : 'Pickups',
          icon: ClipboardList,
          active: pathname === '/collector',
        },
        {
          href: '/sustainability',
          label: t('greenCampus'),
          icon: Globe,
          active: pathname?.startsWith('/sustainability') ?? false,
        },
      ];
    }

    return [
      { href: '/#menu', label: t('menu'), icon: UtensilsCrossed, active: false },
      { href: '/#live-status', label: t('orderFlow'), icon: ClipboardList, active: false },
      { href: '/#green-campus', label: t('greenCampus'), icon: Globe, active: false },
    ];
  }, [profile?.role, pathname, t, locale]);

  const primaryHref =
    profile?.role === 'student'
      ? '/student/menu'
      : profile
        ? getRoleHomePath(profile.role)
        : '/login';

  const primaryLabel =
    profile?.role === 'student' ? t('menu') : t('portal');

  const handleSignOut = async () => {
    setMobileOpen(false);
    await logout();
    router.push('/login');
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[var(--mealo-border)] bg-[var(--mealo-cream)]/95 backdrop-blur-md">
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
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-6 lg:gap-8 lg:px-8">
        <Link
          href="/"
          className="font-heading text-2xl font-bold tracking-tight text-[#2F9E44] whitespace-nowrap shrink-0"
        >
          Mealo
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-5 text-sm font-medium text-[var(--mealo-muted)]"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-lg px-2.5 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                item.active
                  ? 'bg-[#2F9E44]/10 text-[#2F9E44] font-semibold'
                  : 'hover:text-[var(--mealo-charcoal)] hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleLocale}
            aria-label={
              locale === 'en' ? 'Switch language to Hindi' : 'Switch language to English'
            }
            className="inline-flex min-h-[38px] sm:min-h-[42px] items-center gap-1 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-2.5 sm:px-3 text-xs font-semibold text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/8 transition-colors whitespace-nowrap shrink-0"
          >
            <Globe className="h-3.5 w-3.5 text-[#2F9E44]" />
            <span className="hidden xs:inline sm:inline">
              {locale === 'en' ? 'EN / हिं' : 'हिं / EN'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="hidden sm:inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/8 transition-colors shrink-0"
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
            <>
              <Button
                asChild
                size="sm"
                className="min-h-[38px] sm:min-h-[42px] px-3 sm:px-4 text-xs sm:text-sm"
              >
                <Link href={primaryHref}>
                  {profile.role === 'student' ? (
                    <UtensilsCrossed className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  ) : (
                    <UserCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  )}
                  <span>{primaryLabel}</span>
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleSignOut}
                aria-label={t('signOut')}
                title={t('signOut')}
                className="hidden sm:inline-flex min-h-[42px] min-w-[42px]"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                href="/register"
                className="hidden sm:inline-flex px-3 py-2 text-sm font-semibold text-[var(--mealo-charcoal)] hover:text-[#2F9E44] whitespace-nowrap"
              >
                {t('register')}
              </Link>
              <Button
                asChild
                size="sm"
                className="min-h-[38px] sm:min-h-[42px] px-3 sm:px-4 text-xs sm:text-sm"
              >
                <Link href="/login">{t('signIn')}</Link>
              </Button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            className="inline-flex md:hidden min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] text-[var(--mealo-charcoal)]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-4 py-4 md:hidden">
          <nav className="grid grid-cols-2 gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors ${
                    item.active
                      ? 'border-[#2F9E44]/40 bg-[#2F9E44]/10 text-[#2F9E44] font-semibold'
                      : 'border-[var(--mealo-border)] bg-[var(--mealo-cream)]/60 text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/8'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 text-[#2F9E44]" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--mealo-border)] pt-3">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-cream)] px-3 text-xs font-semibold text-[var(--mealo-charcoal)]"
            >
              {isDark ? (
                <>
                  <Sun className="h-4 w-4 text-[#FF8A3D]" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4 text-[var(--mealo-muted)]" />
                  <span>Dark</span>
                </>
              )}
            </button>
            <PWAInstallButton />
            {profile ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSignOut}
                className="ml-auto min-h-[42px]"
              >
                <LogOut className="h-4 w-4" />
                <span>{t('signOut')}</span>
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm" className="ml-auto min-h-[42px]">
                <Link href="/register" onClick={() => setMobileOpen(false)}>
                  {t('register')}
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
