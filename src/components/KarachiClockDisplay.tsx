import React, { useEffect, useRef, useState } from 'react';
import type { Language, PrayerItem } from '../types/timetable';
import {
  computeNextPrayer,
  getKarachiNow,
  type KarachiClockSnapshot,
} from '../utils/karachiClock';

interface KarachiClockDisplayProps {
  prayers: PrayerItem[];
  language: Language;
  nextPrayerLabel: string;
  tomorrowFajrLabel: string;
  karachiIsoDate: string;
  onMinuteTick: (snapshot: KarachiClockSnapshot) => void;
  onDateRollover: () => void;
}

export const KarachiClockDisplay: React.FC<KarachiClockDisplayProps> = React.memo(
  ({
    prayers,
    language,
    nextPrayerLabel,
    tomorrowFajrLabel,
    karachiIsoDate,
    onMinuteTick,
    onDateRollover,
  }) => {
    const isUrdu = language === 'ur';
    const [clock, setClock] = useState<KarachiClockSnapshot>(() => getKarachiNow());
    const lastMinuteKeyRef = useRef<string>(
      `${clock.isoDate}-${clock.hours24}:${clock.minutes}`,
    );

    useEffect(() => {
      const id = window.setInterval(() => {
        const next = getKarachiNow();
        setClock(next);

        const minuteKey = `${next.isoDate}-${next.hours24}:${next.minutes}`;
        if (minuteKey !== lastMinuteKeyRef.current) {
          lastMinuteKeyRef.current = minuteKey;
          onMinuteTick(next);
        }
        if (karachiIsoDate && next.isoDate !== karachiIsoDate) {
          onDateRollover();
        }
      }, 1000);

      return () => window.clearInterval(id);
    }, [karachiIsoDate, onDateRollover, onMinuteTick]);

    const countdown = computeNextPrayer(prayers, clock);

    return (
      <div
        className={`${isUrdu ? 'sm:text-left' : 'sm:text-right'} shrink-0 space-y-1`}
        dir="ltr"
      >
        <div className="font-mono-tabular text-3xl sm:text-4xl font-semibold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(59,130,246,0.3)] leading-none">
          {clock.formattedTime12}
        </div>
        {countdown.nextPrayer && (
          <div className="text-xs sm:text-sm text-slate-300 flex items-center sm:justify-end gap-1.5 flex-wrap">
            <span className={isUrdu ? 'font-urdu text-slate-300' : 'text-slate-300'}>
              {countdown.isTomorrow ? tomorrowFajrLabel : nextPrayerLabel}:
            </span>
            <span
              className={`font-medium text-white ${
                isUrdu ? 'font-urdu' : 'text-sm'
              }`}
            >
              {isUrdu ? countdown.nextPrayer.nameUr : countdown.nextPrayer.nameEn}
            </span>
            <span className="font-mono-tabular text-blue-400 font-medium">
              · {String(countdown.hours).padStart(2, '0')}:
              {String(countdown.minutes).padStart(2, '0')}:
              {String(countdown.seconds).padStart(2, '0')}
            </span>
          </div>
        )}
      </div>
    );
  },
);
