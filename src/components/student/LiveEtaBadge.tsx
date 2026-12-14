'use client';

import React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

export function LiveEtaBadge({
  label,
  unavailable = false,
  className,
  size = 'sm',
}: {
  label: string;
  unavailable?: boolean;
  className?: string;
  size?: 'xs' | 'sm' | 'md';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg font-semibold tabular-nums whitespace-nowrap',
        unavailable
          ? 'bg-[#1F2937]/10 text-[var(--mealo-muted)] dark:bg-white/10'
          : 'bg-[#DCFCE7] text-[#15803D] dark:bg-[#22C55E]/20 dark:text-[#86EFAC]',
        size === 'xs'
          ? 'px-2 py-0.5 text-[11px]'
          : size === 'md'
            ? 'px-3 py-1.5 text-sm'
            : 'px-2.5 py-1 text-xs',
        className
      )}
    >
      <Clock
        className={cn(
          'shrink-0',
          size === 'xs' ? 'h-3 w-3' : size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'
        )}
      />
      <span>{label}</span>
    </span>
  );
}
