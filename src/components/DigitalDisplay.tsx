import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Maximize2, Minimize2 } from 'lucide-react';
import type { TimetablePayload } from '../types/timetable';
import {
  computeNextPrayer,
  getActivePrayerState,
  getKarachiNow,
} from '../utils/karachiClock';

interface DigitalDisplayProps {
  data: TimetablePayload;
  onExit: () => void;
  onRefresh: () => void;
}

export const DigitalDisplay: React.FC<DigitalDisplayProps> = ({ data, onExit, onRefresh }) => {
  const [clock, setClock] = useState(() => getKarachiNow());
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      const next = getKarachiNow();
      setClock(next);
      if (data.date.karachiIso && next.isoDate !== data.date.karachiIso) {
        onRefresh();
      }
    }, 1000);
    const refreshId = window.setInterval(() => onRefresh(), 1000 * 60 * 5);

    // Request Screen Wake Lock on TVs/displays where supported
    let wakeLock: { release?: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    nav.wakeLock?.request('screen').then((lock) => {
      wakeLock = lock;
    }).catch(() => {});

    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);

    return () => {
      window.clearInterval(id);
      window.clearInterval(refreshId);
      document.removeEventListener('fullscreenchange', onFsChange);
      wakeLock?.release?.().catch(() => {});
    };
  }, [data.date.karachiIso, onRefresh]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const countdown = useMemo(() => computeNextPrayer(data.prayers, clock), [data.prayers, clock]);
  const activeState = useMemo(
    () =>
      getActivePrayerState(
        data.prayers,
        clock,
        data.qazaConfig?.warningThresholdMinutes ?? 20,
        data.qazaConfig?.ishaEndRule,
      ),
    [data.prayers, clock, data.qazaConfig],
  );

  const tickerText = useMemo(() => {
    if (data.announcements.length === 0) {
      return `Masjid-e-Bilal · Jumu'ah Prayer: ${data.jumuah.time12 || '1:30 PM'} · Zuhr fixed at 1:30 PM year-round`;
    }
    return data.announcements.map((a) => `${a.title_en}: ${a.body_en}`).join('   •   ');
  }, [data.announcements, data.jumuah.time12]);

  return (
    <div
      className="min-h-dvh w-full flex flex-col justify-between p-4 sm:p-8 text-white overflow-hidden select-none"
      style={{
        background: 'radial-gradient(circle at 50% 0%, #1746B5 0%, #071A3D 55%, #030A18 100%)',
      }}
    >
      {/* Top Bar: 3 equal columns — Left live clock, Center stacked logo above name, Right dates */}
      <header className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 items-center gap-3 sm:gap-4 border-b border-[#93C5FD]/25 pb-3.5 lg:pb-4">
        {/* LEFT SECTION: Live Pakistan Digital Clock */}
        <div className="order-2 lg:order-1 min-w-0 justify-self-center sm:justify-self-start text-center sm:text-left">
          <div className="font-mono-tabular text-3xl sm:text-4xl lg:text-4xl xl:text-5xl 2xl:text-6xl font-bold text-white leading-none tracking-tight whitespace-nowrap">
            {`${String(clock.hours24 % 12 === 0 ? 12 : clock.hours24 % 12).padStart(2, '0')}:${String(clock.minutes).padStart(2, '0')}:${String(clock.seconds).padStart(2, '0')}`}
            <span className="ml-2 text-lg sm:text-xl lg:text-xl xl:text-3xl 2xl:text-3xl font-semibold text-[#93C5FD] align-baseline">
              {clock.hours24 >= 12 ? 'PM' : 'AM'}
            </span>
          </div>
        </div>

        {/* CENTER SECTION: Original Logo Above Mosque Name (Mathematically Centered) */}
        <div className="order-1 sm:col-span-2 lg:col-span-1 lg:order-2 min-w-0 justify-self-center flex flex-col items-center justify-center text-center gap-0.5">
          <img
            src="/assets/logo-mark.webp?v=20261219b"
            alt="Masjid-e-Bilal"
            width={50}
            height={64}
            decoding="async"
            className="h-9 sm:h-10 lg:h-10 xl:h-11 2xl:h-12 w-auto object-contain shrink-0"
          />
          <h1 className="font-masjid text-lg sm:text-xl lg:text-xl xl:text-2xl 2xl:text-3xl font-bold tracking-[0.12em] text-white leading-none whitespace-nowrap">
            MASJID-E-BILAL
          </h1>
          <div
            className="font-calligraphy text-sm sm:text-base lg:text-base xl:text-lg 2xl:text-xl text-[#93C5FD] leading-none"
            dir="rtl"
            lang="ar"
          >
            مسجد بلال
          </div>
        </div>

        {/* RIGHT SECTION: English/Gregorian & Islamic/Hijri Dates */}
        <div className="order-3 min-w-0 justify-self-center sm:justify-self-end text-center sm:text-right">
          <div className="text-base sm:text-lg lg:text-lg xl:text-2xl 2xl:text-[1.75rem] font-medium text-white leading-snug tracking-wide">
            {data.date.weekdayEn}, {data.date.formattedGregorianEn}
          </div>
          {data.date.hijri.monthEn && (
            <div className="text-sm sm:text-base lg:text-base xl:text-xl 2xl:text-2xl font-semibold text-[#93C5FD] mt-0.5 leading-snug">
              {data.date.hijri.day} {data.date.hijri.monthEn} {data.date.hijri.year} AH
            </div>
          )}
        </div>
      </header>

      {/* Center Next Prayer Countdown Banner */}
      <div className="my-5 ios-glass-active rounded-3xl px-6 sm:px-10 py-5 sm:py-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <div className="text-xs sm:text-sm uppercase tracking-[0.2em] text-[#DBEAFE] font-semibold">
            {countdown.isTomorrow ? 'Next Prayer (Tomorrow)' : 'Next Prayer'}
          </div>
          <div className="flex items-baseline gap-4 mt-1">
            <span className="font-display text-3xl sm:text-5xl font-bold text-white">
              {countdown.nextPrayer?.nameEn || '—'}
            </span>
            <span className="font-arabic text-3xl sm:text-4xl text-[#93C5FD]" dir="rtl" lang="ar">
              {countdown.nextPrayer?.nameAr || ''}
            </span>
            <span className="font-mono-tabular text-2xl sm:text-4xl font-bold text-[#DBEAFE]">
              {countdown.nextPrayer?.time12 || ''}
            </span>
          </div>
        </div>
        <div className="font-mono-tabular text-4xl sm:text-6xl font-bold text-white tracking-wider">
          {String(countdown.hours).padStart(2, '0')}:
          {String(countdown.minutes).padStart(2, '0')}:
          {String(countdown.seconds).padStart(2, '0')}
        </div>
      </div>

      {/* Large Prayer Schedule Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4 flex-1 items-stretch">
        {data.prayers.map((p) => {
          const isNext = countdown.nextPrayer?.key === p.key;
          const isCurrent = activeState.activePrayer?.key === p.key;
          return (
            <div
              key={p.key}
              className={`rounded-3xl p-4 sm:p-6 flex flex-col items-center justify-center text-center gap-2 border ${
                isNext
                  ? 'bg-[#2563EB] border-[#DBEAFE] shadow-2xl'
                  : isCurrent
                    ? 'bg-[#103A8C] border-[#93C5FD]/80'
                    : 'bg-[#0B1F45]/80 border-[#60A5FA]/25'
              }`}
            >
              <div className="font-arabic text-2xl sm:text-3xl text-[#DBEAFE]" dir="rtl" lang="ar">
                {p.nameAr}
              </div>
              <div className="text-lg sm:text-xl font-bold text-white uppercase tracking-wider">
                {p.nameEn}
              </div>
              <div className="font-mono-tabular text-2xl sm:text-4xl font-bold text-white mt-1">
                {p.time12}
              </div>
              <div className="text-xs text-[#BFDBFE] mt-1">
                Ends: {p.endTime12}
              </div>
            </div>
          );
        })}

        {/* Sunrise + Jumu'ah Panel */}
        <div className="rounded-3xl p-4 sm:p-6 flex flex-col items-center justify-center text-center gap-3 bg-[#0B1F45]/80 border border-[#60A5FA]/25">
          <div>
            <div className="text-xs uppercase tracking-widest text-[#93C5FD] font-semibold">Sunrise</div>
            <div className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white mt-0.5">
              {data.qazaConfig?.astronomicalSnapshot?.sunrise12 || '—'}
            </div>
          </div>
          <div className="w-12 h-px bg-[#93C5FD]/30" />
          <div>
            <div className="text-xs uppercase tracking-widest text-[#93C5FD] font-semibold">Jumu'ah</div>
            <div className="font-mono-tabular text-2xl sm:text-3xl font-bold text-[#DBEAFE] mt-0.5">
              {data.jumuah.time12 || '1:30 PM'}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Ticker + Minimal Controls */}
      <footer className="mt-5 flex items-center justify-between gap-4 border-t border-[#93C5FD]/25 pt-3.5">
        <div className="flex-1 overflow-hidden whitespace-nowrap text-sm sm:text-base text-[#DBEAFE]">
          <span className="inline-block pr-12 font-medium">{tickerText}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle Fullscreen"
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
          </button>
          <button
            type="button"
            onClick={onExit}
            className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Website</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
