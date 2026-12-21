import { useMemo } from 'react';
import { useAtmosphereEngine, type AtmosphereResolution } from '../atmosphere';
import type { TimetablePayload } from '../types/timetable';
import { toAtmosphereSchedule } from '../utils/prayerAtmosphere';

/**
 * Adapter hook connecting Masjid-e-Bilal's live TimetablePayload to the portable
 * `useAtmosphereEngine` hook synchronized to `Asia/Karachi`.
 */
export function usePrayerAtmosphere(
  data?: TimetablePayload | null,
  enabled = true,
): AtmosphereResolution {
  const schedule = useMemo(() => toAtmosphereSchedule(data), [data]);
  return useAtmosphereEngine({ schedule, timezone: 'Asia/Karachi', enabled });
}
