import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Mealo - Smart & Sustainable College Canteen',
    short_name: 'Mealo',
    description:
      'Smart campus canteen ordering with live FCFS queue ETAs, Advance Needed-by approvals, and sustainable waste tracking.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#FFF8EF',
    theme_color: '#2F9E44',
    icons: [
      {
        src: '/icons/icon-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
