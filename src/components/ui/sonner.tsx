'use client';

import { Toaster as Sonner, type ToasterProps } from 'sonner';

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      style={{ zIndex: 100 }}
      toastOptions={{
        style: {
          borderRadius: '16px',
          border: '1px solid var(--mealo-border)',
          background: 'var(--mealo-surface)',
          color: 'var(--mealo-charcoal)',
          boxShadow: '0 12px 32px -8px rgba(31, 41, 55, 0.18)',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
