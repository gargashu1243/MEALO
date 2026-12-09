import { getRequestConfig } from 'next-intl/server';
import { cookies } from 'next/headers';

export type SupportedLocale = 'en' | 'hi';

export default getRequestConfig(async () => {
  const cookieStore = cookies();
  const raw = cookieStore.get('MEALO_LOCALE')?.value;
  const locale: SupportedLocale = raw === 'hi' ? 'hi' : 'en';

  return {
    locale,
    timeZone: 'Asia/Kolkata',
    messages: (await import(`../../../messages/${locale}.json`)).default,
  };
});
