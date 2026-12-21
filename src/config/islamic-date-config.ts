/**
 * Centralized Islamic (Hijri) Date Configuration for Masjid-e-Bilal.
 *
 * Developers can adjust project default values here in Google AI Studio.
 * Priority Order (highest to lowest):
 *   1. Production Admin Panel configuration (persisted in database)
 *   2. Active Scheduled Date Changes (persisted in database)
 *   3. AI Studio project defaults (DEFAULT_ISLAMIC_DATE_CONFIG below)
 *   4. Automatic date calculation fallback (AlAdhan API / local Umm al-Qura)
 *
 * Redeploying from Google AI Studio or GitHub will NEVER overwrite
 * existing Admin Panel settings stored in the production database.
 */

export type HijriMode = 'auto' | 'adjustment' | 'manual';

export type SupportedCountryCode = 'PK' | 'SA' | 'IN' | 'AE' | 'GB' | 'US' | 'OTHER';

export type ScheduledChangeType = 'manual_date' | 'adjustment' | 'reset_auto';

export interface HijriMonthInfo {
  number: number;
  en: string;
  ar: string;
  ur: string;
  defaultDays: number;
}

export const HIJRI_MONTHS: HijriMonthInfo[] = [
  { number: 1, en: 'Muharram', ar: 'مُحَرَّم', ur: 'محرم الحرام', defaultDays: 30 },
  { number: 2, en: 'Safar', ar: 'صَفَر', ur: 'صفر المظفر', defaultDays: 29 },
  { number: 3, en: "Rabi' al-Awwal", ar: 'رَبِيع الأَوَّل', ur: 'ربیع الاول', defaultDays: 30 },
  { number: 4, en: "Rabi' al-Thani", ar: 'رَبِيع الآخِر', ur: 'ربیع الثانی', defaultDays: 29 },
  { number: 5, en: 'Jumada al-Ula', ar: 'جُمَادَى الأُولَى', ur: 'جمادی الاولیٰ', defaultDays: 30 },
  { number: 6, en: 'Jumada al-Thani', ar: 'جُمَادَى الآخِرَة', ur: 'جمادی الثانیہ', defaultDays: 29 },
  { number: 7, en: 'Rajab', ar: 'رَجَب', ur: 'رجب المرجب', defaultDays: 30 },
  { number: 8, en: "Sha'ban", ar: 'شَعْبَان', ur: 'شعبان المعظم', defaultDays: 29 },
  { number: 9, en: 'Ramadan', ar: 'رَمَضَان', ur: 'رمضان المبارک', defaultDays: 30 },
  { number: 10, en: 'Shawwal', ar: 'شَوَّال', ur: 'شوال المکرم', defaultDays: 29 },
  { number: 11, en: "Dhu al-Qi'dah", ar: 'ذُو القَعْدَة', ur: 'ذو القعدہ', defaultDays: 30 },
  { number: 12, en: 'Dhu al-Hijjah', ar: 'ذُو الحِجَّة', ur: 'ذو الحجہ', defaultDays: 29 },
];

export interface CountryIslamicDateProfile {
  code: SupportedCountryCode;
  nameEn: string;
  nameUr: string;
  defaultCity: string;
  aladhanCountry: string;
  timezone: string;
  calculationMethod: number;
  defaultAuthority: string;
  authorities: string[];
  defaultAdjustmentDays: number;
  defaultMaghribTransition: boolean;
  defaultSunsetFallback24: string;
}

export const COUNTRY_PROFILES: Record<SupportedCountryCode, CountryIslamicDateProfile> = {
  PK: {
    code: 'PK',
    nameEn: 'Pakistan',
    nameUr: 'پاکستان',
    defaultCity: 'Karachi',
    aladhanCountry: 'Pakistan',
    timezone: 'Asia/Karachi',
    calculationMethod: 1, // University of Islamic Sciences, Karachi
    defaultAuthority: 'Central Ruet-e-Hilal Committee Pakistan',
    authorities: [
      'Central Ruet-e-Hilal Committee Pakistan',
      'Local Masjid Committee (Karachi)',
      'University of Islamic Sciences, Karachi (Astronomical)',
    ],
    defaultAdjustmentDays: 0,
    defaultMaghribTransition: true,
    defaultSunsetFallback24: '17:50',
  },
  SA: {
    code: 'SA',
    nameEn: 'Saudi Arabia',
    nameUr: 'سعودی عرب',
    defaultCity: 'Makkah',
    aladhanCountry: 'Saudi Arabia',
    timezone: 'Asia/Riyadh',
    calculationMethod: 4, // Umm al-Qura University, Makkah
    defaultAuthority: 'Umm al-Qura Calendar (Saudi Supreme Court)',
    authorities: [
      'Umm al-Qura Calendar (Saudi Supreme Court)',
      'AlAdhan Umm al-Qura API',
    ],
    defaultAdjustmentDays: 0,
    defaultMaghribTransition: true,
    defaultSunsetFallback24: '17:45',
  },
  IN: {
    code: 'IN',
    nameEn: 'India',
    nameUr: 'بھارت',
    defaultCity: 'Mumbai',
    aladhanCountry: 'India',
    timezone: 'Asia/Kolkata',
    calculationMethod: 1,
    defaultAuthority: 'Central Moon-Sighting Committee (Imarat-e-Sharia)',
    authorities: [
      'Central Moon-Sighting Committee (Imarat-e-Sharia)',
      'Markazi Ruet-e-Hilal Committee (India)',
      'Local Moon-Sighting Committee',
    ],
    defaultAdjustmentDays: 0,
    defaultMaghribTransition: true,
    defaultSunsetFallback24: '18:05',
  },
  AE: {
    code: 'AE',
    nameEn: 'United Arab Emirates',
    nameUr: 'متحدہ عرب امارات',
    defaultCity: 'Dubai',
    aladhanCountry: 'United Arab Emirates',
    timezone: 'Asia/Dubai',
    calculationMethod: 16, // Dubai
    defaultAuthority: 'UAE Moon-Sighting Committee',
    authorities: [
      'UAE Moon-Sighting Committee',
      'Dubai Islamic Affairs (IACAD)',
      'Umm al-Qura Fallback',
    ],
    defaultAdjustmentDays: 0,
    defaultMaghribTransition: true,
    defaultSunsetFallback24: '17:35',
  },
  GB: {
    code: 'GB',
    nameEn: 'United Kingdom',
    nameUr: 'برطانیہ',
    defaultCity: 'London',
    aladhanCountry: 'United Kingdom',
    timezone: 'Europe/London',
    calculationMethod: 2, // ISNA / Moonsighting
    defaultAuthority: 'UK Moon-Sighting Committee (Wifaqul Ulama)',
    authorities: [
      'UK Moon-Sighting Committee (Wifaqul Ulama)',
      'Central Mosque London (Regent Park)',
      'Saudi / Global Sighting Following',
    ],
    defaultAdjustmentDays: 0,
    defaultMaghribTransition: true,
    defaultSunsetFallback24: '16:00',
  },
  US: {
    code: 'US',
    nameEn: 'United States',
    nameUr: 'امریکہ',
    defaultCity: 'New York',
    aladhanCountry: 'United States',
    timezone: 'America/New_York',
    calculationMethod: 2, // ISNA
    defaultAuthority: 'Fiqh Council of North America (FCNA)',
    authorities: [
      'Fiqh Council of North America (FCNA)',
      'Hilal Committee of North America (Local Sighting)',
      'ISNA Astronomical Calculation',
    ],
    defaultAdjustmentDays: 0,
    defaultMaghribTransition: true,
    defaultSunsetFallback24: '16:35',
  },
  OTHER: {
    code: 'OTHER',
    nameEn: 'Other Country',
    nameUr: 'دیگر ممالک',
    defaultCity: 'Makkah',
    aladhanCountry: 'Saudi Arabia',
    timezone: 'UTC',
    calculationMethod: 3, // MWL
    defaultAuthority: 'Muslim World League / Local Committee',
    authorities: [
      'Muslim World League / Local Committee',
      'Umm al-Qura Reference',
      'Local Moon-Sighting Committee',
    ],
    defaultAdjustmentDays: 0,
    defaultMaghribTransition: true,
    defaultSunsetFallback24: '18:00',
  },
};

export const SUPPORTED_COUNTRIES: CountryIslamicDateProfile[] = [
  COUNTRY_PROFILES.PK,
  COUNTRY_PROFILES.SA,
  COUNTRY_PROFILES.IN,
  COUNTRY_PROFILES.AE,
  COUNTRY_PROFILES.GB,
  COUNTRY_PROFILES.US,
  COUNTRY_PROFILES.OTHER,
];

export interface DefaultIslamicDateConfig {
  defaultCountry: SupportedCountryCode;
  defaultTimezone: string;
  defaultTvDisplayCountry: SupportedCountryCode;
  calculationMode: HijriMode;
  hijriAdjustmentDays: number;
  manualHijriDate: {
    day: number;
    monthNumber: number;
    monthEn: string;
    monthAr: string;
    year: number;
  } | null;
  dateAuthority: string;
  maghribTransitionEnabled: boolean;
  syncPollIntervalMs: number;
}

/**
 * Edit these defaults in Google AI Studio to change baseline defaults for fresh
 * deployments. Existing database settings saved in the Admin Panel ALWAYS take precedence.
 */
export const DEFAULT_ISLAMIC_DATE_CONFIG: DefaultIslamicDateConfig = {
  defaultCountry: 'PK',
  defaultTimezone: 'Asia/Karachi',
  defaultTvDisplayCountry: 'PK',
  calculationMode: 'auto',
  hijriAdjustmentDays: 0,
  manualHijriDate: null,
  dateAuthority: 'Central Ruet-e-Hilal Committee Pakistan',
  maghribTransitionEnabled: true,
  syncPollIntervalMs: 20_000,
};

export interface SimpleHijriDate {
  day: number;
  monthNumber: number;
  monthEn: string;
  monthAr: string;
  year: number;
}

export function isSupportedCountryCode(raw: string | undefined | null): raw is SupportedCountryCode {
  if (!raw) return false;
  return Object.prototype.hasOwnProperty.call(COUNTRY_PROFILES, raw.toUpperCase());
}

export function normalizeCountryCode(raw: string | undefined | null): SupportedCountryCode {
  const upper = String(raw || '').trim().toUpperCase();
  if (isSupportedCountryCode(upper)) return upper;
  return DEFAULT_ISLAMIC_DATE_CONFIG.defaultCountry;
}

export function getCountryProfile(code: string | undefined | null): CountryIslamicDateProfile {
  return COUNTRY_PROFILES[normalizeCountryCode(code)];
}

export function getHijriMonthByNumber(monthNumber: number): HijriMonthInfo {
  const idx = ((Math.trunc(monthNumber) - 1) % 12 + 12) % 12;
  return HIJRI_MONTHS[idx];
}

export function getHijriMonthByEnglishName(name: string | undefined | null): HijriMonthInfo | null {
  const clean = String(name || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return null;
  for (const m of HIJRI_MONTHS) {
    const target = m.en.toLowerCase().replace(/[^a-z]/g, '');
    if (target === clean || target.includes(clean) || clean.includes(target)) {
      return m;
    }
  }
  if (clean.includes('juma') && (clean.includes('ula') || clean.includes('awwal') || clean.includes('1'))) {
    return HIJRI_MONTHS[4];
  }
  if (clean.includes('juma') && (clean.includes('than') || clean.includes('akhir') || clean.includes('2'))) {
    return HIJRI_MONTHS[5];
  }
  if (clean.includes('rabi') && (clean.includes('aww') || clean.includes('ula') || clean.includes('1'))) {
    return HIJRI_MONTHS[2];
  }
  if (clean.includes('rabi') && (clean.includes('than') || clean.includes('akh') || clean.includes('2'))) {
    return HIJRI_MONTHS[3];
  }
  if (clean.includes('qad') || clean.includes('qid')) return HIJRI_MONTHS[10];
  if (clean.includes('hij')) return HIJRI_MONTHS[11];
  if (clean.includes('sha') && clean.includes('b')) return HIJRI_MONTHS[7];
  if (clean.includes('sha') && clean.includes('w')) return HIJRI_MONTHS[9];
  return null;
}

/**
 * Standard tabular Islamic month length (alternating 30/29 with leap year Dhu al-Hijjah = 30).
 */
export function isHijriLeapYear(year: number): boolean {
  return (11 * year + 14) % 30 < 11;
}

export function getHijriMonthLength(year: number, monthNumber: number): number {
  const m = ((Math.trunc(monthNumber) - 1) % 12 + 12) % 12 + 1;
  if (m === 12) return isHijriLeapYear(year) ? 30 : 29;
  return m % 2 === 1 ? 30 : 29;
}

/**
 * Safely shifts a Hijri date forward or backward by `deltaDays` across month and year boundaries.
 */
export function applyHijriDayOffset(base: SimpleHijriDate, deltaDays: number): SimpleHijriDate {
  if (!base.day || !base.year) return base;
  const clampedDelta = Math.max(-35, Math.min(35, Math.trunc(deltaDays || 0)));
  if (clampedDelta === 0) {
    const info = getHijriMonthByNumber(base.monthNumber || 1);
    return {
      day: base.day,
      monthNumber: info.number,
      monthEn: base.monthEn || info.en,
      monthAr: base.monthAr || info.ar,
      year: base.year,
    };
  }

  let day = base.day + clampedDelta;
  let month = base.monthNumber || getHijriMonthByEnglishName(base.monthEn)?.number || 1;
  let year = base.year;

  while (day > getHijriMonthLength(year, month)) {
    day -= getHijriMonthLength(year, month);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  while (day < 1) {
    month -= 1;
    if (month < 1) {
      month = 12;
      year -= 1;
    }
    day += getHijriMonthLength(year, month);
  }

  const info = getHijriMonthByNumber(month);
  return {
    day,
    monthNumber: info.number,
    monthEn: info.en,
    monthAr: info.ar,
    year,
  };
}

export function formatHijriDateEn(date: Partial<SimpleHijriDate> | null | undefined): string {
  if (!date || !date.day || !date.year) return '—';
  const monthLabel =
    date.monthEn || (date.monthNumber ? getHijriMonthByNumber(date.monthNumber).en : '');
  return `${date.day} ${monthLabel} ${date.year} AH`.trim();
}

export function formatHijriDateAr(date: Partial<SimpleHijriDate> | null | undefined): string {
  if (!date || !date.day || !date.year) return '—';
  const monthLabel =
    date.monthAr || (date.monthNumber ? getHijriMonthByNumber(date.monthNumber).ar : '');
  return `${date.day} ${monthLabel} ${date.year} هـ`.trim();
}

/**
 * Returns local calendar date and HH:MM clock strictly inside `timezone` without UTC drift.
 */
export function getLocalDateParts(
  timezone: string,
  now: Date = new Date(),
): {
  isoDate: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  time24: string;
  minutesSinceMidnight: number;
} {
  let safeTz = timezone || 'Asia/Karachi';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: safeTz }).format(now);
  } catch {
    safeTz = 'Asia/Karachi';
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '0';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  let hour = Number(get('hour'));
  if (hour === 24) hour = 0;
  const minute = Number(get('minute'));

  return {
    isoDate: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    year,
    month,
    day,
    hour,
    minute,
    time24: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

export function isTimeAfterMaghrib(
  now: Date,
  timezone: string,
  maghribTime24: string | null | undefined,
): boolean {
  if (!maghribTime24) return false;
  const match = /^(\d{1,2}):(\d{2})$/.exec(maghribTime24.trim());
  if (!match) return false;
  const maghribMinutes = Number(match[1]) * 60 + Number(match[2]);
  const local = getLocalDateParts(timezone, now);
  return local.minutesSinceMidnight >= maghribMinutes;
}

/**
 * Pure local fallback using built-in Intl Islamic calendar (no network required).
 */
export function calculateFallbackIslamicDate(
  timezone: string,
  now: Date = new Date(),
  calendarType: 'islamic-umalqura' | 'islamic-civil' = 'islamic-umalqura',
): SimpleHijriDate {
  try {
    const safeTz = (() => {
      try {
        Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(now);
        return timezone;
      } catch {
        return 'Asia/Karachi';
      }
    })();
    const parts = new Intl.DateTimeFormat(`en-u-ca-${calendarType}`, {
      timeZone: safeTz,
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }).formatToParts(now);

    const day = Number(parts.find((p) => p.type === 'day')?.value || 1);
    const monthNumber = Number(parts.find((p) => p.type === 'month')?.value || 1);
    const rawYear = parts.find((p) => p.type === 'year')?.value || '1448';
    const year = Number(rawYear.replace(/\D/g, '')) || 1448;
    const info = getHijriMonthByNumber(monthNumber);
    return {
      day,
      monthNumber: info.number,
      monthEn: info.en,
      monthAr: info.ar,
      year,
    };
  } catch {
    return { day: 1, monthNumber: 1, monthEn: 'Muharram', monthAr: 'مُحَرَّم', year: 1448 };
  }
}

export function isValidIsoDate(raw: string | undefined | null): boolean {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const [y, m, d] = raw.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}
