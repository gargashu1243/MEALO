import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0',
  {
    variants: {
      variant: {
        success: 'bg-[#22C55E]/15 text-[#15803D] dark:text-[#4ADE80]',
        warning: 'bg-[#F59E0B]/15 text-[#B45309] dark:text-[#FBBF24]',
        danger: 'bg-[#EF4444]/15 text-[#B91C1C] dark:text-[#F87171]',
        info: 'bg-[#3B82F6]/15 text-[#1D4ED8] dark:text-[#60A5FA]',
        neutral: 'bg-[#1F2937]/8 text-[var(--mealo-charcoal)] dark:bg-white/10',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
