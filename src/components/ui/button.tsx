import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2F9E44] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-[#2F9E44] text-white hover:bg-[#258538] shadow-sm',
        accent:
          'bg-[#FF8A3D] text-[#1F2937] hover:bg-[#eb7628] hover:text-white shadow-sm',
        outline:
          'border border-[var(--mealo-border)] bg-[var(--mealo-surface)] text-[var(--mealo-charcoal)] hover:bg-[#2F9E44]/5',
        ghost:
          'text-[var(--mealo-charcoal)] hover:bg-[#1F2937]/5 dark:hover:bg-white/10',
        destructive:
          'bg-[#EF4444] text-white hover:bg-[#DC2626] shadow-sm',
        white:
          'bg-white text-[#1F2937] hover:bg-[#FFF8EF] shadow-md',
      },
      size: {
        default: 'min-h-[44px] px-5 py-2.5',
        sm: 'min-h-[40px] px-4 py-2 text-xs',
        lg: 'min-h-[48px] px-7 py-3 text-base',
        staff: 'min-h-[56px] px-6 py-3.5 text-base font-bold',
        icon: 'min-h-[44px] min-w-[44px] p-2.5',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';

export { Button, buttonVariants };
