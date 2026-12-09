'use client';

import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function PWAInstallButton() {
  const t = useTranslations('nav');
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={install}
        className="whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" />
        <span>{t('installApp')}</span>
      </Button>
    );
  }

  if (isIOS) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowIOSGuide(true)}
          className="whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" />
          <span>{t('installApp')}</span>
        </Button>

        <Dialog open={showIOSGuide} onOpenChange={setShowIOSGuide}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Install Mealo on iPhone or iPad</DialogTitle>
              <DialogDescription>
                Add Mealo to your Home Screen for one-tap canteen ordering and
                live token updates.
              </DialogDescription>
            </DialogHeader>
            <ol className="mt-4 space-y-2 text-sm text-[var(--mealo-charcoal)] list-decimal list-inside">
              <li>Tap the Share icon in the Safari toolbar.</li>
              <li>Scroll down and choose Add to Home Screen.</li>
            </ol>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return null;
}
