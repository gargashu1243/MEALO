'use client';

import React, { useEffect, useState } from 'react';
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

  const initialLetter =
    alt
      .trim()
      .replace(/[^A-Za-z0-9\u0900-\u097F]/g, '')
      .charAt(0)
      .toUpperCase() || 'M';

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
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#2F9E44]/25 via-[#FFF8EF] to-[#FF8A3D]/30 p-4 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2F9E44] to-[#FF8A3D] font-heading text-2xl font-bold text-white shadow-sm">
            {initialLetter}
          </div>
          <p className="font-heading text-sm font-semibold text-[#1F2937] line-clamp-1">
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
