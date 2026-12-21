import type { TimetablePayload } from '../types/timetable';
import {
  ATMOSPHERE_META,
  ATMOSPHERE_PHASES,
  applyAtmosphereTokensToRoot,
  readHiddenAtmosphereOverride,
  resolveAtmospherePhase,
  type AtmospherePhase,
  type AtmosphereResolution,
  type AtmosphereScheduleInput,
  type AtmosphereTokens,
} from '../atmosphere';
import type { KarachiClockSnapshot } from './karachiClock';

export {
  ATMOSPHERE_META,
  ATMOSPHERE_PHASES,
  applyAtmosphereTokensToRoot,
  readHiddenAtmosphereOverride,
  type AtmospherePhase,
  type AtmosphereResolution,
  type AtmosphereScheduleInput,
  type AtmosphereTokens,
};

/**
 * Adapts Masjid-e-Bilal's live TimetablePayload into the portable AtmosphereScheduleInput.
 */
export function toAtmosphereSchedule(data?: TimetablePayload | null): AtmosphereScheduleInput | null {
  if (!data) return null;
  const byKey = new Map(data.prayers.map((p) => [p.key, p]));
  const fajr = byKey.get('fajr');
  const zuhr = byKey.get('zuhr');
  const asr = byKey.get('asr');
  const maghrib = byKey.get('maghrib');
  const isha = byKey.get('isha');
  const astro = data.qazaConfig?.astronomicalSnapshot;

  return {
    fajrStart: fajr?.astroStart24 ?? astro?.fajrStart12,
    fajrJamaat: fajr?.time24,
    sunrise: fajr?.endTime24 ?? astro?.sunrise12,
    zuhrStart: zuhr?.astroStart24 ?? astro?.dhuhrStart12,
    zuhrJamaat: zuhr?.time24,
    asrStart: asr?.astroStart24 ?? astro?.asrHanafi12,
    asrJamaat: asr?.time24,
    maghribStart: maghrib?.astroStart24 ?? astro?.sunset12,
    maghribJamaat: maghrib?.time24,
    sunset: maghrib?.sunsetTime24 ?? astro?.sunset12,
    ishaStart: isha?.astroStart24 ?? astro?.ishaStart12,
    ishaJamaat: isha?.time24,
    weekdayIndex:
      typeof data.date?.weekdayIndex === 'number' && data.date.weekdayIndex >= 0
        ? data.date.weekdayIndex
        : null,
  };
}

export function resolvePrayerAtmosphere(
  data?: TimetablePayload | null,
  options?: { now?: Date; clock?: KarachiClockSnapshot; allowUrlOverride?: boolean },
): AtmosphereResolution {
  return resolveAtmospherePhase(toAtmosphereSchedule(data), {
    timezone: 'Asia/Karachi',
    now: options?.now,
    localMinutesOverride: options?.clock
      ? options.clock.hours24 * 60 + options.clock.minutes
      : undefined,
    allowUrlOverride: options?.allowUrlOverride,
  });
}
