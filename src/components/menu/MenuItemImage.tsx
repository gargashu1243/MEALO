'use client';

import React, { useEffect, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { cn } from '@/lib/utils';

interface MenuItemImageProps {
  src: string;
  alt: string;
  category?: string;
  unavailable?: boolean;
  className?: string;
}

export function MenuItemImage({
  src,
  alt,
  category,
  unavailable = false,
  className,
}: MenuItemImageProps) {
  const [hasError, setHasError] = useState(!src || src.trim().length === 0);

  useEffect(() => {
    setHasError(!src || src.trim().length === 0);
  }, [src]);

  return (
    <div
      className={cn(
        'relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-gradient-to-br from-[#2F9E44]/15 via-[#FFF8EF] to-[#FF8A3D]/20',
        unavailable && 'grayscale-[45%]',
        className
      )}
    >
      {!hasError ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
          className={cn(
            'h-full w-full object-cover transition-transform duration-300',
            !unavailable && 'group-hover:scale-105'
          )}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#2F9E44]/18 via-[#FFF8EF] to-[#FF8A3D]/22 p-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/80 text-[#2F9E44] shadow-sm">
            <UtensilsCrossed className="h-6 w-6" />
          </div>
          <p className="font-heading text-sm font-semibold text-[#1F2937] line-clamp-2">
            {alt}
          </p>
          {category && (
            <span className="text-[11px] font-medium text-[#6B7280]">
              {category}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
