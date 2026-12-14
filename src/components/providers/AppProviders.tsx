'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/sonner';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { FirebaseProvider } from '@/components/providers/FirebaseProvider';
import enMessages from '../../../messages/en.json';
import hiMessages from '../../../messages/hi.json';

export type Locale = 'en' | 'hi';

interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  isDark: boolean;
  toggleTheme: () => void;
}

const LocaleThemeContext = createContext<LocaleContextValue | undefined>(
  undefined
);

export function AppProviders({
  children,
  initialLocale = 'en',
}: {
  children: React.ReactNode;
  initialLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const [isDark, setIsDark] = useState(false);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  useEffect(() => {
    const savedLocale = window.localStorage.getItem('mealo_locale');
    if (savedLocale === 'hi' || savedLocale === 'en') {
      setLocaleState(savedLocale);
    }
    const savedTheme = window.localStorage.getItem('mealo_theme');
    if (savedTheme === 'dark') {
      document.documentElement.classList.add('dark');
      setIsDark(true);
    }
    if ('serviceWorker' in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      const onControllerChange = () => {
        if (hadController && !window.sessionStorage.getItem('mealo_sw_reloaded_v2')) {
          window.sessionStorage.setItem('mealo_sw_reloaded_v2', '1');
          window.location.reload();
        }
      };
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => undefined))
        .catch(() => undefined);
      return () => {
        navigator.serviceWorker.removeEventListener(
          'controllerchange',
          onControllerChange
        );
      };
    }
  }, []);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    window.localStorage.setItem('mealo_locale', next);
    document.cookie = `MEALO_LOCALE=${next}; path=/; max-age=31536000; SameSite=Lax`;
  };

  const toggleLocale = () => {
    setLocale(locale === 'en' ? 'hi' : 'en');
  };

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    window.localStorage.setItem('mealo_theme', next ? 'dark' : 'light');
  };

  const messages = locale === 'hi' ? hiMessages : enMessages;

  return (
    <LocaleThemeContext.Provider
      value={{ locale, setLocale, toggleLocale, isDark, toggleTheme }}
    >
      <NextIntlClientProvider
        locale={locale}
        timeZone="Asia/Kolkata"
        messages={messages}
      >
        <QueryClientProvider client={queryClient}>
          <FirebaseProvider>
            <ErrorBoundary>{children}</ErrorBoundary>
            <Toaster position="bottom-right" richColors closeButton />
          </FirebaseProvider>
        </QueryClientProvider>
      </NextIntlClientProvider>
    </LocaleThemeContext.Provider>
  );
}

export function useAppPreferences() {
  const ctx = useContext(LocaleThemeContext);
  if (!ctx) {
    throw new Error('useAppPreferences must be used within AppProviders');
  }
  return ctx;
}
