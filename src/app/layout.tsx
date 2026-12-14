import type { Metadata, Viewport } from 'next';
import { Poppins, Inter } from 'next/font/google';
import { cookies } from 'next/headers';
import './globals.css';
import { AppProviders, type Locale } from '@/components/providers/AppProviders';

const poppins = Poppins({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-poppins',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#2F9E44',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'Mealo - Smart & Sustainable College Canteen',
  description:
    'Smart & Sustainable College Canteen Management System with live FCFS queue ETAs, Advance Needed-by orders, live kitchen workflow, QR pickup tokens, and eco waste analytics.',
  openGraph: {
    title: 'Mealo - Smart & Sustainable College Canteen',
    description:
      'Smart & Sustainable College Canteen Management System with live FCFS queue ETAs, Advance Needed-by orders, live kitchen workflow, QR pickup tokens, and eco waste analytics.',
    type: 'website',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Mealo',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/icons/apple-touch-icon.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieLocale = cookies().get('MEALO_LOCALE')?.value;
  const initialLocale: Locale = cookieLocale === 'hi' ? 'hi' : 'en';

  return (
    <html
      lang={initialLocale}
      suppressHydrationWarning
      className={`${poppins.variable} ${inter.variable}`}
    >
      <body className="min-h-screen antialiased selection:bg-[#2F9E44]/20 selection:text-[#1F2937] dark:selection:text-white">
        <AppProviders initialLocale={initialLocale}>{children}</AppProviders>
      </body>
    </html>
  );
}
