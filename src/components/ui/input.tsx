import * as React from 'react';
import { cn } from '@/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex min-h-[44px] w-full rounded-xl border border-[var(--mealo-border)] bg-[var(--mealo-surface)] px-3.5 py-2.5 text-sm text-[var(--mealo-charcoal)] placeholder:text-[var(--mealo-muted)]/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F9E44] focus-visible:border-[#2F9E44] disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

export { Input };
