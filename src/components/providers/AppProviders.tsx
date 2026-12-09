'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/sonner';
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
            {children}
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
