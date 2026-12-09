import * as React from 'react';
import { cn } from '@/lib/utils';

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-xl bg-[#EADFD0]/70 dark:bg-[#26332C]',
        className
      )}
      {...props}
    />
  );
}

export { Skeleton };
