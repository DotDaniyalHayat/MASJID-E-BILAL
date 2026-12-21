export type AtmospherePhase =
  | 'fajr'
  | 'sunrise'
  | 'zuhr'
  | 'asr'
  | 'maghrib'
  | 'isha'
  | 'jumuah';

export const ATMOSPHERE_PHASES: ReadonlyArray<AtmospherePhase> = [
  'fajr',
  'sunrise',
  'zuhr',
  'asr',
  'maghrib',
  'isha',
  'jumuah',
];

export interface AtmosphereScheduleInput {
  fajrStart?: string | null;
  fajrJamaat?: string | null;
  sunrise?: string | null;
  zuhrStart?: string | null;
  zuhrJamaat?: string | null;
  asrStart?: string | null;
  asrJamaat?: string | null;
  maghribStart?: string | null;
  maghribJamaat?: string | null;
  sunset?: string | null;
  ishaStart?: string | null;
  ishaJamaat?: string | null;
  /** Optional explicit weekday index (0 = Sun ... 5 = Fri ... 6 = Sat) */
  weekdayIndex?: number | null;
}

export interface AtmosphereTokens {
  accent: string;
  accentSoft: string;
  border: string;
  cardBg: string;
  cardActiveBg: string;
  cardScrim: string;
  headerGlassBg: string;
  scrimOpacity: string;
  textShadow: string;
  sunSpotVisible: boolean;
}

export interface AtmosphereResolution {
  phase: AtmospherePhase;
  isFriday: boolean;
  isOverride: boolean;
  localMinutes: number;
  /** Alias preserved for Asia/Karachi consumers */
  karachiMinutes: number;
  timezone: string;
  label: string;
  windowSummary: string;
  tokens: AtmosphereTokens;
}

export interface ResolveAtmosphereOptions {
  /** IANA timezone string, e.g. 'Asia/Karachi'. Defaults to 'Asia/Karachi'. */
  timezone?: string;
  /** Explicit Date override (useful for automated tests / SSR). */
  now?: Date;
  /** Explicit local clock minutes override (0–1439) for deterministic testing. */
  localMinutesOverride?: number;
  /** Explicit weekday override (0 = Sun ... 5 = Fri) for deterministic testing. */
  weekdayIndexOverride?: number;
  /** Enable hidden `?atmosphere=` / `?sky=` URL query parameter override. */
  allowUrlOverride?: boolean;
}

export const ATMOSPHERE_META: Record<
  AtmospherePhase,
  { label: string; tokens: AtmosphereTokens }
> = {
  fajr: {
    label: 'Fajr — Pre-Dawn',
    tokens: {
      accent: '#93C5FD',
      accentSoft: 'rgba(147, 197, 253, 0.16)',
      border: 'rgba(147, 197, 253, 0.28)',
      cardBg: 'rgba(8, 20, 44, 0.64)',
      cardActiveBg: 'rgba(29, 78, 176, 0.58)',
      cardScrim: 'rgba(6, 15, 34, 0.48)',
      headerGlassBg: 'rgba(10, 24, 54, 0.54)',
      scrimOpacity: '0.24',
      textShadow: '0 1px 10px rgba(3, 8, 22, 0.72)',
      sunSpotVisible: false,
    },
  },
  sunrise: {
    label: 'Sunrise — Golden Awakening',
    tokens: {
      accent: '#F5D3A2',
      accentSoft: 'rgba(245, 211, 162, 0.18)',
      border: 'rgba(245, 211, 162, 0.36)',
      cardBg: 'rgba(14, 24, 48, 0.66)',
      cardActiveBg: 'rgba(124, 78, 42, 0.54)',
      cardScrim: 'rgba(10, 18, 38, 0.54)',
      headerGlassBg: 'rgba(14, 26, 52, 0.56)',
      scrimOpacity: '0.32',
      textShadow: '0 1px 12px rgba(7, 14, 30, 0.80)',
      sunSpotVisible: false,
    },
  },
  zuhr: {
    label: 'Zuhr — Full-Bright Sun-Spot Zenith',
    tokens: {
      accent: '#E8F5FF',
      accentSoft: 'rgba(232, 245, 255, 0.22)',
      border: 'rgba(232, 245, 255, 0.42)',
      cardBg: 'rgba(10, 20, 38, 0.54)',
      cardActiveBg: 'rgba(12, 46, 102, 0.62)',
      cardScrim: 'rgba(10, 20, 38, 0.48)',
      headerGlassBg: 'rgba(10, 22, 44, 0.56)',
      scrimOpacity: '0.26',
      textShadow: '0 2px 12px rgba(4, 12, 28, 0.90), 0 1px 3px rgba(0, 0, 0, 0.72)',
      sunSpotVisible: true,
    },
  },
  asr: {
    label: 'Asr — Golden Afternoon',
    tokens: {
      accent: '#F3C784',
      accentSoft: 'rgba(243, 199, 132, 0.18)',
      border: 'rgba(243, 199, 132, 0.38)',
      cardBg: 'rgba(20, 22, 40, 0.66)',
      cardActiveBg: 'rgba(120, 74, 28, 0.58)',
      cardScrim: 'rgba(14, 16, 30, 0.52)',
      headerGlassBg: 'rgba(18, 22, 42, 0.56)',
      scrimOpacity: '0.34',
      textShadow: '0 1px 12px rgba(10, 12, 24, 0.84)',
      sunSpotVisible: false,
    },
  },
  maghrib: {
    label: 'Maghrib — Sunset',
    tokens: {
      accent: '#F5B084',
      accentSoft: 'rgba(245, 176, 132, 0.18)',
      border: 'rgba(245, 176, 132, 0.38)',
      cardBg: 'rgba(18, 16, 38, 0.68)',
      cardActiveBg: 'rgba(126, 48, 36, 0.62)',
      cardScrim: 'rgba(12, 10, 28, 0.52)',
      headerGlassBg: 'rgba(20, 16, 40, 0.58)',
      scrimOpacity: '0.30',
      textShadow: '0 1px 12px rgba(8, 6, 20, 0.86), 0 1px 3px rgba(0, 0, 0, 0.65)',
      sunSpotVisible: false,
    },
  },
  isha: {
    label: 'Isha — Night',
    tokens: {
      accent: '#A5C8FF',
      accentSoft: 'rgba(165, 200, 255, 0.14)',
      border: 'rgba(147, 197, 253, 0.26)',
      cardBg: 'rgba(5, 14, 34, 0.68)',
      cardActiveBg: 'rgba(24, 64, 152, 0.58)',
      cardScrim: 'rgba(4, 10, 24, 0.46)',
      headerGlassBg: 'rgba(6, 16, 38, 0.58)',
      scrimOpacity: '0.18',
      textShadow: '0 1px 10px rgba(2, 6, 16, 0.78)',
      sunSpotVisible: false,
    },
  },
  jumuah: {
    label: "Jumu'ah — Radiant Midday Sun-Spot",
    tokens: {
      accent: '#F5DFB0',
      accentSoft: 'rgba(243, 217, 164, 0.22)',
      border: 'rgba(243, 217, 164, 0.62)',
      cardBg: 'rgba(10, 20, 38, 0.54)',
      cardActiveBg: 'rgba(16, 52, 108, 0.64)',
      cardScrim: 'rgba(10, 20, 38, 0.48)',
      headerGlassBg: 'rgba(10, 24, 46, 0.56)',
      scrimOpacity: '0.26',
      textShadow: '0 2px 12px rgba(4, 12, 28, 0.90), 0 1px 3px rgba(0, 0, 0, 0.72)',
      sunSpotVisible: true,
    },
  },
};

export function parseAnyTimeToMinutes(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '—') return null;

  const m12 = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(trimmed);
  if (m12) {
    let h = Number(m12[1]);
    const min = Number(m12[2]);
    const p = m12[3].toUpperCase();
    if (h < 1 || h > 12 || min < 0 || min > 59) return null;
    if (p === 'AM' && h === 12) h = 0;
    if (p === 'PM' && h !== 12) h += 12;
    return h * 60 + min;
  }

  const m24 = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (m24) {
    const h = Number(m24[1]);
    const min = Number(m24[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  return null;
}

export function getLocalClockParts(
  now: Date,
  timezone = 'Asia/Karachi',
): { minutes: number; weekdayIndex: number } {
  const timeParts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  }).formatToParts(now);

  let hour = 0;
  let minute = 0;
  let weekday = 'Sun';
  for (const part of timeParts) {
    if (part.type === 'hour') hour = Number(part.value) % 24;
    if (part.type === 'minute') minute = Number(part.value);
    if (part.type === 'weekday') weekday = part.value;
  }

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    minutes: hour * 60 + minute,
    weekdayIndex: weekdayMap[weekday] ?? 0,
  };
}

/**
 * Hidden QA/preview override strictly via URL query parameter (`?atmosphere=zuhr` or `?sky=maghrib`).
 * Never rendered as visible controls in public UI or Smart TV Mode.
 */
export function readHiddenAtmosphereOverride(): AtmospherePhase | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('atmosphere') || params.get('sky') || '').trim().toLowerCase();
    if ((ATMOSPHERE_PHASES as ReadonlyArray<string>).includes(raw)) {
      return raw as AtmospherePhase;
    }
  } catch {
    // ignore malformed URLs
  }
  return null;
}

/**
 * Framework-agnostic real-time atmospheric phase resolver.
 * Handles cold-start mid-day opens, Friday Jumu'ah elevation, and clean midnight wrap-around (Isha -> Fajr).
 */
export function resolveAtmospherePhase(
  schedule?: AtmosphereScheduleInput | null,
  options?: ResolveAtmosphereOptions,
): AtmosphereResolution {
  const timezone = options?.timezone || 'Asia/Karachi';
  const now = options?.now ?? new Date();
  const parts = getLocalClockParts(now, timezone);

  const localMinutes =
    typeof options?.localMinutesOverride === 'number'
      ? ((options.localMinutesOverride % 1440) + 1440) % 1440
      : parts.minutes;

  const weekdayIndex =
    typeof options?.weekdayIndexOverride === 'number'
      ? options.weekdayIndexOverride
      : typeof schedule?.weekdayIndex === 'number' && schedule.weekdayIndex >= 0
        ? schedule.weekdayIndex
        : parts.weekdayIndex;

  const isFriday = weekdayIndex === 5;

  const override =
    options?.allowUrlOverride !== false ? readHiddenAtmosphereOverride() : null;
  if (override) {
    return {
      phase: override,
      isFriday,
      isOverride: true,
      localMinutes,
      karachiMinutes: localMinutes,
      timezone,
      label: ATMOSPHERE_META[override].label,
      windowSummary: 'QA override active',
      tokens: ATMOSPHERE_META[override].tokens,
    };
  }

  const fajrStart =
    parseAnyTimeToMinutes(schedule?.fajrStart) ??
    (parseAnyTimeToMinutes(schedule?.fajrJamaat) !== null
      ? Math.max(0, parseAnyTimeToMinutes(schedule?.fajrJamaat)! - 35)
      : 330); // 05:30 fallback

  const sunrise =
    parseAnyTimeToMinutes(schedule?.sunrise) ??
    Math.min(fajrStart + 80, 460); // ~75-80m after dawn

  const zuhrStart = parseAnyTimeToMinutes(schedule?.zuhrStart) ?? 745; // 12:25 fallback

  const asrStart =
    parseAnyTimeToMinutes(schedule?.asrStart) ??
    parseAnyTimeToMinutes(schedule?.asrJamaat) ??
    975; // 16:15 fallback

  const maghribStart =
    parseAnyTimeToMinutes(schedule?.sunset) ??
    parseAnyTimeToMinutes(schedule?.maghribStart) ??
    parseAnyTimeToMinutes(schedule?.maghribJamaat) ??
    1080; // 18:00 fallback

  const ishaStart =
    parseAnyTimeToMinutes(schedule?.ishaStart) ??
    parseAnyTimeToMinutes(schedule?.ishaJamaat) ??
    1155; // 19:15 fallback

  const sunriseWindowEnd = Math.min(sunrise + 90, Math.max(sunrise + 45, zuhrStart - 60));

  let phase: AtmospherePhase;
  let windowSummary: string;

  if (localMinutes >= fajrStart && localMinutes < sunrise) {
    phase = 'fajr';
    windowSummary = 'Pre-dawn (Fajr Start → Sunrise)';
  } else if (localMinutes >= sunrise && localMinutes < sunriseWindowEnd) {
    phase = 'sunrise';
    windowSummary = 'Golden awakening (Sunrise → Mid-morning)';
  } else if (localMinutes >= sunriseWindowEnd && localMinutes < asrStart) {
    if (isFriday && localMinutes >= zuhrStart - 45) {
      phase = 'jumuah';
      windowSummary = "Jumu'ah radiant midday window";
    } else {
      phase = 'zuhr';
      windowSummary = 'Full-bright midday sun-spot (Morning → Asr)';
    }
  } else if (localMinutes >= asrStart && localMinutes < maghribStart) {
    phase = 'asr';
    windowSummary = 'Golden afternoon (Asr → Sunset)';
  } else if (localMinutes >= maghribStart && localMinutes < ishaStart) {
    phase = 'maghrib';
    windowSummary = 'Sunset twilight (Maghrib → Isha Start)';
  } else {
    // Midnight wrap-around: handles both post-Isha (19:xx-23:59) and early morning (00:00-Fajr Start)
    phase = 'isha';
    windowSummary = 'Night (Isha Start → Fajr Start)';
  }

  return {
    phase,
    isFriday,
    isOverride: false,
    localMinutes,
    karachiMinutes: localMinutes,
    timezone,
    label: ATMOSPHERE_META[phase].label,
    windowSummary,
    tokens: ATMOSPHERE_META[phase].tokens,
  };
}

const PHASE_ROOT_BACKGROUND: Record<AtmospherePhase, string> = {
  fajr: '#07132c',
  sunrise: '#3d587a',
  zuhr: '#98c2e6',
  asr: '#59636d',
  maghrib: '#2b2646',
  isha: '#050f24',
  jumuah: '#94bde2',
};

/**
 * Syncs active CSS custom properties and `data-atmosphere` onto `:root`.
 */
export function applyAtmosphereTokensToRoot(resolution: AtmosphereResolution): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const t = resolution.tokens;
  const phaseBg = PHASE_ROOT_BACKGROUND[resolution.phase] || '#050f24';
  root.dataset.atmosphere = resolution.phase;
  root.style.backgroundColor = phaseBg;
  root.style.setProperty('--atm-accent', t.accent);
  root.style.setProperty('--atm-accent-soft', t.accentSoft);
  root.style.setProperty('--atm-border', t.border);
  root.style.setProperty('--atm-card-bg', t.cardBg);
  root.style.setProperty('--atm-card-active-bg', t.cardActiveBg);
  root.style.setProperty('--atm-card-scrim', t.cardScrim);
  root.style.setProperty('--atm-header-glass-bg', t.headerGlassBg);
  root.style.setProperty('--atm-scrim-opacity', t.scrimOpacity);
  root.style.setProperty('--atm-text-shadow', t.textShadow);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', phaseBg);
  }
}
