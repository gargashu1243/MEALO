'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Bell,
  Clock,
  Flame,
  Globe,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAppPreferences } from '@/components/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { subscribeCounterDisplayReadyTokens } from '@/lib/firebase/notificationService';
import type { CounterDisplayDoc } from '@/types/firestore';

function playCounterChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore browser audio autoplay restrictions
  }
}

export function CounterDisplayBoard() {
  const { locale, toggleLocale } = useAppPreferences();
  const isHi = locale === 'hi';

  const [readyTokens, setReadyTokens] = useState<CounterDisplayDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [chimeEnabled, setChimeEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clockText, setClockText] = useState('');

  const knownTokensRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef(false);

  useEffect(() => {
    const updateClock = () => {
      setClockText(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    const unsub = subscribeCounterDisplayReadyTokens(
      (tokens) => {
        setReadyTokens(tokens);
        setLoading(false);

        if (!initialLoadedRef.current) {
          for (const t of tokens) {
            knownTokensRef.current.add(t.orderId);
          }
          initialLoadedRef.current = true;
          return;
        }

        let hasNewToken = false;
        for (const t of tokens) {
          if (!knownTokensRef.current.has(t.orderId)) {
            knownTokensRef.current.add(t.orderId);
            hasNewToken = true;
          }
        }
        if (hasNewToken && chimeEnabled) {
          playCounterChime();
        }
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, [chimeEnabled]);

  const toggleFullscreen = async () => {
    if (typeof document === 'undefined') return;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial inside restricted iframe
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#111827] text-[#F9FAFB]">
      {/* Kiosk Top Bar */}
      <header className="border-b border-white/10 bg-[#182234] px-6 py-4">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 px-3 text-xs font-semibold text-white/80 hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Mealo</span>
            </Link>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#4ADE80]">
                {isHi ? 'काउंटर पिकअप डिस्प्ले बोर्ड' : 'Live Canteen Counter Display'}
              </p>
              <h1 className="font-heading text-2xl font-bold tracking-tight sm:text-3xl">
                {isHi ? 'तैयार टोकन · कृपया प्राप्त करें' : 'Ready for Pickup'}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-white/15 bg-black/25 px-4 py-2 font-mono text-lg font-bold tracking-wider text-[#4ADE80] tabular-nums">
              {clockText || '—'}
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={toggleLocale}
              className="border-white/20 bg-white/5 text-white hover:bg-white/15"
            >
              <Globe className="h-4 w-4 text-[#4ADE80]" />
              <span>{isHi ? 'हिंदी / EN' : 'EN / हिंदी'}</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setChimeEnabled((prev) => !prev)}
              className="border-white/20 bg-white/5 text-white hover:bg-white/15"
            >
              {chimeEnabled ? (
                <Volume2 className="h-4 w-4 text-[#4ADE80]" />
              ) : (
                <VolumeX className="h-4 w-4 text-white/60" />
              )}
              <span>{chimeEnabled ? (isHi ? 'ध्वनि चालू' : 'Chime On') : (isHi ? 'ध्वनि बंद' : 'Chime Off')}</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => void toggleFullscreen()}
              className="border-white/20 bg-white/5 text-white hover:bg-white/15"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
              <span>{isFullscreen ? (isHi ? 'सामान्य' : 'Exit Full') : (isHi ? 'फुलस्क्रीन' : 'Fullscreen')}</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Main High-Contrast READY Token Wall */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 text-sm text-white/75">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#4ADE80]" />
            <span>
              {isHi
                ? 'रसोई द्वारा READY किए जाने पर टोकन स्वतः दिखते हैं और हैंडओवर के बाद हट जाते हैं।'
                : 'Tokens appear immediately when marked READY and clear automatically on pickup or 20-min expiry.'}
            </span>
          </div>
          <span className="font-mono text-base font-bold text-[#4ADE80] tabular-nums">
            {readyTokens.length} {isHi ? 'तैयार' : 'READY'}
          </span>
        </div>

        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="h-44 rounded-3xl border border-white/10 bg-white/5"
              />
            ))}
          </div>
        ) : readyTokens.length === 0 ? (
          <div className="flex min-h-[55vh] flex-col items-center justify-center rounded-3xl border border-dashed border-white/20 bg-white/[0.03] p-12 text-center">
            <Clock className="h-12 w-12 text-[#4ADE80]" />
            <h2 className="mt-4 font-heading text-3xl font-bold">
              {isHi ? 'कोई टोकन काउंटर पर प्रतीक्षा में नहीं' : 'All Ready Tokens Collected'}
            </h2>
            <p className="mt-2 max-w-lg text-base text-white/70">
              {isHi
                ? 'अगले तैयार भोजन का टोकन नंबर रसोई द्वारा तैयार होते ही यहाँ बड़े अक्षरों में दिखेगा।'
                : 'New token numbers will display here in large text the moment kitchen staff marks an order READY.'}
            </p>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {readyTokens.map((item) => {
              const readyTime = item.readyAt
                ? item.readyAt.toDate().toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Now';
              return (
                <div
                  key={item.orderId}
                  className="flex flex-col justify-between rounded-3xl border-2 border-[#2F9E44] bg-[#162921] p-7 shadow-lg"
                >
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[#86EFAC]">
                    <span className="inline-flex items-center gap-1.5">
                      {item.mode === 'ADVANCE' || item.mode === 'PRE_ORDER' ? (
                        <Clock className="h-4 w-4" />
                      ) : (
                        <Flame className="h-4 w-4 text-[#FF8A3D]" />
                      )}
                      <span>
                        {item.mode === 'ADVANCE'
                          ? isHi
                            ? 'अग्रिम'
                            : 'Advance'
                          : item.mode === 'PRE_ORDER'
                            ? isHi
                              ? 'प्री-ऑर्डर'
                              : 'Pre-Order'
                            : isHi
                              ? 'इंस्टेंट'
                              : 'Instant'}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {isHi ? 'तैयार' : 'Ready'} {readyTime}
                    </span>
                  </div>

                  <p className="my-5 text-center font-mono text-5xl font-extrabold tracking-wider text-white tabular-nums sm:text-6xl">
                    {item.tokenNumber}
                  </p>

                  <div className="border-t border-white/10 pt-3 text-center text-sm font-semibold text-[#4ADE80]">
                    {isHi
                      ? 'पिकअप काउंटर पर QR दिखाएँ'
                      : 'Present Signed QR at Counter'}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
