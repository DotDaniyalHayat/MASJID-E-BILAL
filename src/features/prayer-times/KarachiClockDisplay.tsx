import React, { useEffect, useRef, useState } from 'react';
import type { Language, PrayerItem } from '../../types/timetable';
import {
  computeNextPrayer,
  getKarachiNow,
  type KarachiClockSnapshot,
} from '../../utils/karachiClock';

interface KarachiClockDisplayProps {
  prayers: PrayerItem[];
  language: Language;
  nextPrayerLabel: string;
  tomorrowFajrLabel: string;
  karachiIsoDate: string;
  align?: 'left' | 'right';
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
    align = 'right',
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
    const alignRight = align === 'right' && !isUrdu;

    return (
      <div
        className={`${alignRight ? 'sm:text-right' : 'text-left'} min-w-0 space-y-2`}
        dir="ltr"
      >
        <div className="font-mono-tabular text-[2rem] min-[420px]:text-[2.35rem] sm:text-[2.7rem] lg:text-[3rem] font-bold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(59,130,246,0.3)] leading-tight whitespace-nowrap">
          {clock.formattedTime12}
        </div>
        {countdown.nextPrayer && (
          <div
            className={`text-sm sm:text-base text-slate-100 flex items-center ${
              alignRight ? 'sm:justify-end' : 'justify-start'
            } gap-x-2 gap-y-1 flex-wrap leading-normal`}
          >
            <span className={isUrdu ? 'font-urdu text-slate-200' : 'text-slate-200'}>
              {countdown.isTomorrow ? tomorrowFajrLabel : nextPrayerLabel}:
            </span>
            <span
              className={`font-semibold text-white ${
                isUrdu ? 'font-urdu text-base' : 'text-base'
              }`}
            >
              {isUrdu ? countdown.nextPrayer.nameUr : countdown.nextPrayer.nameEn}
            </span>
            <span className="font-mono-tabular text-[#93C5FD] font-bold whitespace-nowrap">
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
