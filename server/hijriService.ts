import { invalidateDailyCache } from './aladhan.ts';
import type { DbClient } from './db.ts';
import {
  DEFAULT_ISLAMIC_DATE_CONFIG,
  SUPPORTED_COUNTRIES,
  applyHijriDayOffset,
  calculateFallbackIslamicDate,
  formatHijriDateEn,
  getCountryProfile,
  getHijriMonthByEnglishName,
  getHijriMonthByNumber,
  getLocalDateParts,
  isTimeAfterMaghrib,
  isValidIsoDate,
  normalizeCountryCode,
  type HijriMode,
  type ScheduledChangeType,
  type SimpleHijriDate,
  type SupportedCountryCode,
} from '../src/config/islamic-date-config.ts';

export interface HijriCountryRow {
  country_code: string;
  country_name: string;
  timezone: string;
  city: string;
  aladhan_country: string;
  calculation_method: number;
  authority_name: string;
  mode: HijriMode;
  adjustment_days: number;
  manual_hijri_day: number | null;
  manual_hijri_month_number: number | null;
  manual_hijri_month_en: string | null;
  manual_hijri_month_ar: string | null;
  manual_hijri_year: number | null;
  maghrib_transition_enabled: number;
  cached_gregorian_date: string | null;
  cached_sunset_time: string | null;
  cached_maghrib_time: string | null;
  cached_hijri_day: number | null;
  cached_hijri_month_number: number | null;
  cached_hijri_month_en: string | null;
  cached_hijri_month_ar: string | null;
  cached_hijri_year: number | null;
  cached_weekday_ar: string | null;
  updated_by: string;
  last_sync_at: string | null;
  updated_at: string;
}

export interface HijriScheduledChangeRow {
  id: number;
  country_code: string;
  effective_gregorian_date: string;
  end_gregorian_date: string | null;
  change_type: ScheduledChangeType;
  adjustment_days: number;
  hijri_day: number | null;
  hijri_month_number: number | null;
  hijri_month_en: string | null;
  hijri_month_ar: string | null;
  hijri_year: number | null;
  note: string;
  status: 'pending' | 'active' | 'completed' | 'cancelled';
  created_by: string;
  applied_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HijriAuditLogRow {
  id: number;
  country_code: string;
  previous_date: string;
  new_date: string;
  adjustment_applied: number;
  mode: string;
  change_source: string;
  admin_username: string;
  details: string;
  created_at: string;
}

export interface ResolvedHijriResult {
  day: number;
  monthNumber: number;
  monthEn: string;
  monthAr: string;
  year: number;
  weekdayAr: string;
  source: 'aladhan' | 'cached' | 'manual' | 'unavailable';
  adjustmentDays: number;
  manualOverrideEnabled: boolean;
  mode: HijriMode;
  countryCode: SupportedCountryCode;
  countryName: string;
  authorityName: string;
  timezone: string;
  localGregorianDate: string;
  localTime24: string;
  maghribTransitionEnabled: boolean;
  afterMaghrib: boolean;
  maghribTime24: string;
  sunsetTime24: string;
  scheduledChangeActive: boolean;
  scheduledChangeLabel: string;
  configVersion: number;
  lastUpdatedAt: string;
  autoCalculated: SimpleHijriDate;
}

interface CountryApiCacheEntry {
  key: string;
  expiresAt: number;
  autoDate: SimpleHijriDate;
  weekdayAr: string;
  sunset24: string;
  maghrib24: string;
  source: 'aladhan' | 'cached';
}

const countryApiCache = new Map<string, CountryApiCacheEntry>();
let resolvedMetaCache: { version: number; updatedAt: string; expiresAt: number } | null = null;

export function invalidateHijriCaches(): void {
  countryApiCache.clear();
  resolvedMetaCache = null;
  invalidateDailyCache();
}

function cleanTime24(raw: string | undefined | null): string {
  const m = /(\d{1,2}):(\d{2})/.exec(raw || '');
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

function validateSafeTimezone(raw: string | undefined | null, fallback: string): string {
  const tz = String(raw || '').trim();
  if (!tz) return fallback;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return fallback;
  }
}

export async function getHijriConfigVersion(db: DbClient): Promise<{
  version: number;
  updatedAt: string;
}> {
  if (resolvedMetaCache && resolvedMetaCache.expiresAt > Date.now()) {
    return { version: resolvedMetaCache.version, updatedAt: resolvedMetaCache.updatedAt };
  }
  const row = await db.get<{ config_version: number | string; updated_at: string }>(
    `SELECT config_version, updated_at FROM hijri_date_settings WHERE id = 1`,
  );
  const version = Number(row?.config_version ?? 1);
  const updatedAt = row?.updated_at || new Date().toISOString();
  resolvedMetaCache = { version, updatedAt, expiresAt: Date.now() + 5_000 };
  return { version, updatedAt };
}

export async function bumpHijriConfigVersion(db: DbClient, adminUsername = ''): Promise<number> {
  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE hijri_date_settings
     SET config_version = COALESCE(config_version, 1) + 1,
         last_sync_at = ?,
         updated_by = CASE WHEN ? != '' THEN ? ELSE updated_by END,
         updated_at = ?
     WHERE id = 1`,
    nowIso,
    adminUsername,
    adminUsername,
    nowIso,
  );
  invalidateHijriCaches();
  const row = await db.get<{ config_version: number | string }>(
    `SELECT config_version FROM hijri_date_settings WHERE id = 1`,
  );
  return Number(row?.config_version ?? 1);
}

export async function logHijriAudit(
  db: DbClient,
  entry: {
    countryCode: string;
    previousDate: string;
    newDate: string;
    adjustmentApplied: number;
    mode: string;
    changeSource: 'auto' | 'manual' | 'adjustment' | 'scheduled' | 'reset';
    adminUsername: string;
    details?: string;
  },
): Promise<void> {
  try {
    await db.run(
      `INSERT INTO hijri_date_audit_log (
         country_code, previous_date, new_date, adjustment_applied,
         mode, change_source, admin_username, details
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      normalizeCountryCode(entry.countryCode),
      String(entry.previousDate || '').slice(0, 120),
      String(entry.newDate || '').slice(0, 120),
      Math.max(-30, Math.min(30, Math.trunc(entry.adjustmentApplied || 0))),
      String(entry.mode || 'auto').slice(0, 30),
      entry.changeSource,
      String(entry.adminUsername || 'system').slice(0, 80),
      String(entry.details || '').slice(0, 300),
    );
  } catch {
    // Never abort primary configuration write if audit logging fails
  }
}

export async function ensureCountryRow(
  db: DbClient,
  rawCode: string,
): Promise<HijriCountryRow> {
  const code = normalizeCountryCode(rawCode);
  let row = await db.get<HijriCountryRow>(
    `SELECT * FROM hijri_country_settings WHERE country_code = ?`,
    code,
  );
  if (!row) {
    const profile = getCountryProfile(code);
    await db.run(
      `INSERT INTO hijri_country_settings (
         country_code, country_name, timezone, city, aladhan_country,
         calculation_method, authority_name, mode, adjustment_days, maghrib_transition_enabled
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'auto', ?, ?)
       ON CONFLICT(country_code) DO NOTHING`,
      profile.code,
      profile.nameEn,
      profile.timezone,
      profile.defaultCity,
      profile.aladhanCountry,
      profile.calculationMethod,
      profile.defaultAuthority,
      profile.defaultAdjustmentDays,
      profile.defaultMaghribTransition ? 1 : 0,
    );
    row = (await db.get<HijriCountryRow>(
      `SELECT * FROM hijri_country_settings WHERE country_code = ?`,
      code,
    ))!;
  }
  return row;
}

async function syncLegacyPkRowFromCountry(db: DbClient, pkRow: HijriCountryRow): Promise<void> {
  const isManual = pkRow.mode === 'manual';
  const nowIso = new Date().toISOString();
  await db.run(
    `UPDATE hijri_date_settings SET
       mode = ?,
       country_code = 'PK',
       authority_name = ?,
       timezone = ?,
       adjustment_days = ?,
       manual_override_enabled = ?,
       manual_hijri_day = ?,
       manual_hijri_month_en = ?,
       manual_hijri_month_ar = ?,
       manual_hijri_year = ?,
       maghrib_transition_enabled = ?,
       updated_by = ?,
       last_sync_at = ?,
       updated_at = ?
     WHERE id = 1`,
    pkRow.mode,
    pkRow.authority_name,
    pkRow.timezone,
    pkRow.adjustment_days,
    isManual ? 1 : 0,
    isManual ? pkRow.manual_hijri_day : null,
    isManual ? pkRow.manual_hijri_month_en : null,
    isManual ? pkRow.manual_hijri_month_ar : null,
    isManual ? pkRow.manual_hijri_year : null,
    pkRow.maghrib_transition_enabled,
    pkRow.updated_by || 'system',
    nowIso,
    nowIso,
  );
}

/**
 * Evaluates and executes any due or expired scheduled Hijri date changes.
 * Safe to invoke on startup, read endpoints, and Vercel Cron jobs (idempotent).
 */
export async function applyDueScheduledChanges(
  db: DbClient,
  targetCountry?: string,
): Promise<{ appliedCount: number; completedCount: number }> {
  let appliedCount = 0;
  let completedCount = 0;
  const now = new Date();

  const rows = targetCountry
    ? await db.all<HijriScheduledChangeRow>(
        `SELECT * FROM hijri_scheduled_changes
         WHERE country_code = ? AND status IN ('pending', 'active')
         ORDER BY effective_gregorian_date ASC, id ASC`,
        normalizeCountryCode(targetCountry),
      )
    : await db.all<HijriScheduledChangeRow>(
        `SELECT * FROM hijri_scheduled_changes
         WHERE status IN ('pending', 'active')
         ORDER BY effective_gregorian_date ASC, id ASC`,
      );

  if (rows.length === 0) {
    return { appliedCount: 0, completedCount: 0 };
  }

  for (const sched of rows) {
    const code = normalizeCountryCode(sched.country_code);
    const country = await ensureCountryRow(db, code);
    const localToday = getLocalDateParts(country.timezone, now).isoDate;
    const nowIso = now.toISOString();

    // Complete expired temporary adjustments
    if (
      sched.status === 'active' &&
      sched.end_gregorian_date &&
      isValidIsoDate(sched.end_gregorian_date) &&
      localToday > sched.end_gregorian_date
    ) {
      const prevDesc = formatCurrentRowSummary(country);
      await db.run(
        `UPDATE hijri_scheduled_changes SET status = 'completed', updated_at = ? WHERE id = ?`,
        nowIso,
        sched.id,
      );
      await db.run(
        `UPDATE hijri_country_settings
         SET mode = 'auto',
             adjustment_days = 0,
             manual_hijri_day = NULL,
             manual_hijri_month_number = NULL,
             manual_hijri_month_en = NULL,
             manual_hijri_month_ar = NULL,
             manual_hijri_year = NULL,
             updated_by = 'scheduler',
             last_sync_at = ?,
             updated_at = ?
         WHERE country_code = ?`,
        nowIso,
        nowIso,
        code,
      );
      if (code === 'PK') {
        const updatedPk = await ensureCountryRow(db, 'PK');
        await syncLegacyPkRowFromCountry(db, updatedPk);
      }
      await bumpHijriConfigVersion(db, 'scheduler');
      await logHijriAudit(db, {
        countryCode: code,
        previousDate: prevDesc,
        newDate: 'Automatic (Schedule Ended)',
        adjustmentApplied: 0,
        mode: 'auto',
        changeSource: 'scheduled',
        adminUsername: 'scheduler',
        details: `Temporary schedule #${sched.id} ended (${sched.end_gregorian_date})`,
      });
      completedCount += 1;
      continue;
    }

    // Apply due pending schedule
    if (sched.status === 'pending' && localToday >= sched.effective_gregorian_date) {
      // Skip if already past its temporary end date
      if (
        sched.end_gregorian_date &&
        isValidIsoDate(sched.end_gregorian_date) &&
        localToday > sched.end_gregorian_date
      ) {
        await db.run(
          `UPDATE hijri_scheduled_changes SET status = 'completed', updated_at = ? WHERE id = ?`,
          nowIso,
          sched.id,
        );
        completedCount += 1;
        continue;
      }

      const prevDesc = formatCurrentRowSummary(country);
      let nextMode: HijriMode = 'auto';
      let nextAdj = 0;
      let nextDay: number | null = null;
      let nextMonthNum: number | null = null;
      let nextMonthEn: string | null = null;
      let nextMonthAr: string | null = null;
      let nextYear: number | null = null;
      let newDesc = 'Automatic';

      if (sched.change_type === 'manual_date' && sched.hijri_day && sched.hijri_year) {
        const monthInfo = sched.hijri_month_number
          ? getHijriMonthByNumber(sched.hijri_month_number)
          : getHijriMonthByEnglishName(sched.hijri_month_en) || getHijriMonthByNumber(1);
        nextMode = 'manual';
        nextDay = sched.hijri_day;
        nextMonthNum = monthInfo.number;
        nextMonthEn = sched.hijri_month_en || monthInfo.en;
        nextMonthAr = sched.hijri_month_ar || monthInfo.ar;
        nextYear = sched.hijri_year;
        newDesc = `${nextDay} ${nextMonthEn} ${nextYear} AH (Manual)`;
      } else if (sched.change_type === 'adjustment') {
        nextAdj = Math.max(-30, Math.min(30, Number(sched.adjustment_days || 0)));
        nextMode = nextAdj === 0 ? 'auto' : 'adjustment';
        newDesc = `${nextAdj >= 0 ? `+${nextAdj}` : nextAdj} day(s) adjustment`;
      } else {
        nextMode = 'auto';
        nextAdj = 0;
        newDesc = 'Reset to Automatic';
      }

      await db.run(
        `UPDATE hijri_country_settings
         SET mode = ?,
             adjustment_days = ?,
             manual_hijri_day = ?,
             manual_hijri_month_number = ?,
             manual_hijri_month_en = ?,
             manual_hijri_month_ar = ?,
             manual_hijri_year = ?,
             updated_by = 'scheduler',
             last_sync_at = ?,
             updated_at = ?
         WHERE country_code = ?`,
        nextMode,
        nextAdj,
        nextDay,
        nextMonthNum,
        nextMonthEn,
        nextMonthAr,
        nextYear,
        nowIso,
        nowIso,
        code,
      );

      // Mark previous active schedules for the same country as completed
      await db.run(
        `UPDATE hijri_scheduled_changes
         SET status = 'completed', updated_at = ?
         WHERE country_code = ? AND status = 'active' AND id != ?`,
        nowIso,
        code,
        sched.id,
      );

      const nextStatus = sched.end_gregorian_date ? 'active' : 'completed';
      await db.run(
        `UPDATE hijri_scheduled_changes
         SET status = ?, applied_at = ?, updated_at = ?
         WHERE id = ?`,
        nextStatus,
        nowIso,
        nowIso,
        sched.id,
      );

      if (code === 'PK') {
        const updatedPk = await ensureCountryRow(db, 'PK');
        await syncLegacyPkRowFromCountry(db, updatedPk);
      }

      await bumpHijriConfigVersion(db, 'scheduler');
      await logHijriAudit(db, {
        countryCode: code,
        previousDate: prevDesc,
        newDate: newDesc,
        adjustmentApplied: nextAdj,
        mode: nextMode,
        changeSource: 'scheduled',
        adminUsername: 'scheduler',
        details: sched.note
          ? `Schedule #${sched.id} (${sched.effective_gregorian_date}): ${sched.note}`
          : `Schedule #${sched.id} applied for ${sched.effective_gregorian_date}`,
      });
      appliedCount += 1;
    }
  }

  return { appliedCount, completedCount };
}

function formatCurrentRowSummary(row: HijriCountryRow): string {
  if (row.mode === 'manual' && row.manual_hijri_day && row.manual_hijri_year) {
    return `${row.manual_hijri_day} ${row.manual_hijri_month_en || ''} ${row.manual_hijri_year} AH (Manual)`.trim();
  }
  const base =
    row.cached_hijri_day && row.cached_hijri_year
      ? formatHijriDateEn({
          day: row.cached_hijri_day,
          monthNumber: row.cached_hijri_month_number || 1,
          monthEn: row.cached_hijri_month_en || '',
          year: row.cached_hijri_year,
        })
      : 'Automatic';
  if (row.mode === 'adjustment' && row.adjustment_days !== 0) {
    return `${base} (${row.adjustment_days > 0 ? `+${row.adjustment_days}` : row.adjustment_days}d)`;
  }
  return base;
}

/**
 * Fetches & caches the unadjusted base Hijri date and sunset/Maghrib time for a country.
 * All adjustments (-30..+30) and Maghrib rollovers are computed deterministically by our engine.
 */
async function fetchCountryBaseAstronomical(
  db: DbClient,
  row: HijriCountryRow,
  forceRefresh = false,
): Promise<{
  autoDate: SimpleHijriDate;
  weekdayAr: string;
  sunset24: string;
  maghrib24: string;
  source: 'aladhan' | 'cached';
  localIso: string;
  localTime24: string;
}> {
  const now = new Date();
  const profile = getCountryProfile(row.country_code);
  const tz = validateSafeTimezone(row.timezone, profile.timezone);
  const local = getLocalDateParts(tz, now);
  const city = row.city || profile.defaultCity;
  const aladhanCountry = row.aladhan_country || profile.aladhanCountry;
  const method = Number(row.calculation_method || profile.calculationMethod || 1);
  const cacheKey = `${row.country_code}|${local.isoDate}|${city}|${aladhanCountry}|${method}`;

  if (!forceRefresh) {
    const cachedMem = countryApiCache.get(cacheKey);
    if (cachedMem && cachedMem.expiresAt > Date.now()) {
      return {
        autoDate: cachedMem.autoDate,
        weekdayAr: cachedMem.weekdayAr,
        sunset24: cachedMem.sunset24,
        maghrib24: cachedMem.maghrib24,
        source: cachedMem.source,
        localIso: local.isoDate,
        localTime24: local.time24,
      };
    }

    if (
      row.cached_gregorian_date === local.isoDate &&
      row.cached_hijri_day &&
      row.cached_hijri_year &&
      row.cached_maghrib_time
    ) {
      const mInfo = row.cached_hijri_month_number
        ? getHijriMonthByNumber(row.cached_hijri_month_number)
        : getHijriMonthByEnglishName(row.cached_hijri_month_en) || getHijriMonthByNumber(1);
      const result: CountryApiCacheEntry = {
        key: cacheKey,
        expiresAt: Date.now() + 1000 * 60 * 10,
        autoDate: {
          day: Number(row.cached_hijri_day),
          monthNumber: mInfo.number,
          monthEn: row.cached_hijri_month_en || mInfo.en,
          monthAr: row.cached_hijri_month_ar || mInfo.ar,
          year: Number(row.cached_hijri_year),
        },
        weekdayAr: row.cached_weekday_ar || '',
        sunset24: row.cached_sunset_time || profile.defaultSunsetFallback24,
        maghrib24: row.cached_maghrib_time || profile.defaultSunsetFallback24,
        source: 'aladhan',
      };
      countryApiCache.set(cacheKey, result);
      return { ...result, localIso: local.isoDate, localTime24: local.time24 };
    }
  }

  // Fetch base unadjusted date (adjustment=0) from AlAdhan for the country's own local date
  const dd = String(local.day).padStart(2, '0');
  const mm = String(local.month).padStart(2, '0');
  const yyyy = local.year;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://api.aladhan.com/v1/timingsByCity/${dd}-${mm}-${yyyy}?city=${encodeURIComponent(
      city,
    )}&country=${encodeURIComponent(aladhanCountry)}&method=${method}&school=1&adjustment=0`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`AlAdhan returned ${res.status}`);
    const json = (await res.json()) as {
      data?: {
        timings?: { Sunset?: string; Maghrib?: string };
        date?: {
          hijri?: {
            day?: string;
            month?: { number?: number; en?: string; ar?: string };
            year?: string;
            weekday?: { ar?: string };
          };
        };
      };
    };

    const h = json?.data?.date?.hijri;
    const t = json?.data?.timings;
    const sunset24 = cleanTime24(t?.Sunset || t?.Maghrib) || profile.defaultSunsetFallback24;
    const maghrib24 = cleanTime24(t?.Maghrib || t?.Sunset) || sunset24;

    if (!h?.day || !h?.year) {
      throw new Error('Incomplete Hijri payload');
    }

    const monthNumber = Number(h.month?.number || getHijriMonthByEnglishName(h.month?.en)?.number || 1);
    const mInfo = getHijriMonthByNumber(monthNumber);
    const autoDate: SimpleHijriDate = {
      day: Number(h.day),
      monthNumber: mInfo.number,
      monthEn: h.month?.en || mInfo.en,
      monthAr: h.month?.ar || mInfo.ar,
      year: Number(h.year),
    };
    const weekdayAr = h.weekday?.ar || '';
    const nowIso = now.toISOString();

    await db.run(
      `UPDATE hijri_country_settings SET
         cached_gregorian_date = ?,
         cached_sunset_time = ?,
         cached_maghrib_time = ?,
         cached_hijri_day = ?,
         cached_hijri_month_number = ?,
         cached_hijri_month_en = ?,
         cached_hijri_month_ar = ?,
         cached_hijri_year = ?,
         cached_weekday_ar = ?,
         last_sync_at = ?
       WHERE country_code = ?`,
      local.isoDate,
      sunset24,
      maghrib24,
      autoDate.day,
      autoDate.monthNumber,
      autoDate.monthEn,
      autoDate.monthAr,
      autoDate.year,
      weekdayAr,
      nowIso,
      row.country_code,
    );

    const entry: CountryApiCacheEntry = {
      key: cacheKey,
      expiresAt: Date.now() + 1000 * 60 * 15,
      autoDate,
      weekdayAr,
      sunset24,
      maghrib24,
      source: 'aladhan',
    };
    countryApiCache.set(cacheKey, entry);
    return { ...entry, localIso: local.isoDate, localTime24: local.time24 };
  } catch {
    // Graceful fallback: cached DB value or local Intl Umm al-Qura calendar
    const fallbackAuto =
      row.cached_hijri_day && row.cached_hijri_year
        ? {
            day: Number(row.cached_hijri_day),
            monthNumber: Number(row.cached_hijri_month_number || 1),
            monthEn:
              row.cached_hijri_month_en ||
              getHijriMonthByNumber(Number(row.cached_hijri_month_number || 1)).en,
            monthAr:
              row.cached_hijri_month_ar ||
              getHijriMonthByNumber(Number(row.cached_hijri_month_number || 1)).ar,
            year: Number(row.cached_hijri_year),
          }
        : calculateFallbackIslamicDate(tz, now, 'islamic-umalqura');
    const sunset24 = row.cached_sunset_time || profile.defaultSunsetFallback24;
    const maghrib24 = row.cached_maghrib_time || sunset24;

    return {
      autoDate: fallbackAuto,
      weekdayAr: row.cached_weekday_ar || '',
      sunset24,
      maghrib24,
      source: 'cached',
      localIso: local.isoDate,
      localTime24: local.time24,
    };
  }
}

/**
 * Computes the resolved Hijri date for a country without writing to the database.
 */
export function computeResolvedFromConfig(params: {
  countryCode: SupportedCountryCode;
  countryName: string;
  authorityName: string;
  timezone: string;
  mode: HijriMode;
  adjustmentDays: number;
  manualDate: Partial<SimpleHijriDate> | null;
  maghribTransitionEnabled: boolean;
  autoDate: SimpleHijriDate;
  weekdayAr: string;
  sunset24: string;
  maghrib24: string;
  baseSource: 'aladhan' | 'cached' | 'unavailable';
  scheduledChangeActive?: boolean;
  scheduledChangeLabel?: string;
  configVersion: number;
  lastUpdatedAt: string;
  now?: Date;
}): ResolvedHijriResult {
  const now = params.now || new Date();
  const local = getLocalDateParts(params.timezone, now);
  const maghribTime24 = params.maghrib24 || params.sunset24;
  const afterMaghrib = Boolean(
    params.maghribTransitionEnabled && isTimeAfterMaghrib(now, params.timezone, maghribTime24),
  );
  const maghribDelta = afterMaghrib ? 1 : 0;

  let displayed: SimpleHijriDate;
  let source: 'aladhan' | 'cached' | 'manual' | 'unavailable' = params.baseSource;

  if (params.mode === 'manual' && params.manualDate?.day && params.manualDate?.year) {
    const mInfo = params.manualDate.monthNumber
      ? getHijriMonthByNumber(params.manualDate.monthNumber)
      : getHijriMonthByEnglishName(params.manualDate.monthEn) || getHijriMonthByNumber(1);
    const manualBase: SimpleHijriDate = {
      day: Number(params.manualDate.day),
      monthNumber: mInfo.number,
      monthEn: params.manualDate.monthEn || mInfo.en,
      monthAr: params.manualDate.monthAr || mInfo.ar,
      year: Number(params.manualDate.year),
    };
    displayed = manualBase;
    source = 'manual';
  } else {
    const adj =
      params.mode === 'adjustment' || params.adjustmentDays !== 0
        ? Math.max(-30, Math.min(30, Number(params.adjustmentDays || 0)))
        : 0;
    displayed = applyHijriDayOffset(params.autoDate, adj + maghribDelta);
  }

  return {
    day: displayed.day,
    monthNumber: displayed.monthNumber,
    monthEn: displayed.monthEn,
    monthAr: displayed.monthAr,
    year: displayed.year,
    weekdayAr: params.weekdayAr,
    source,
    adjustmentDays: Math.max(-30, Math.min(30, Number(params.adjustmentDays || 0))),
    manualOverrideEnabled: params.mode === 'manual',
    mode: params.mode,
    countryCode: params.countryCode,
    countryName: params.countryName,
    authorityName: params.authorityName,
    timezone: params.timezone,
    localGregorianDate: local.isoDate,
    localTime24: local.time24,
    maghribTransitionEnabled: params.maghribTransitionEnabled,
    afterMaghrib,
    maghribTime24,
    sunsetTime24: params.sunset24,
    scheduledChangeActive: Boolean(params.scheduledChangeActive),
    scheduledChangeLabel: params.scheduledChangeLabel || '',
    configVersion: params.configVersion,
    lastUpdatedAt: params.lastUpdatedAt,
    autoCalculated: params.autoDate,
  };
}

/**
 * Primary centralized resolver used by ALL API routes, timetable payload, and TV Display.
 */
export async function resolveCountryHijri(
  db: DbClient,
  requestedCountry?: string | null,
  options?: { forceRefresh?: boolean; maghribOverride24?: string; lockTvPakistan?: boolean },
): Promise<ResolvedHijriResult> {
  const code: SupportedCountryCode = options?.lockTvPakistan
    ? DEFAULT_ISLAMIC_DATE_CONFIG.defaultTvDisplayCountry
    : normalizeCountryCode(requestedCountry || DEFAULT_ISLAMIC_DATE_CONFIG.defaultCountry);

  // Execute any due scheduled changes transparently before resolving
  await applyDueScheduledChanges(db, code).catch(() => {});

  const row = await ensureCountryRow(db, code);
  const profile = getCountryProfile(code);
  const base = await fetchCountryBaseAstronomical(db, row, Boolean(options?.forceRefresh));
  const { version } = await getHijriConfigVersion(db);

  const activeSched = await db.get<HijriScheduledChangeRow>(
    `SELECT * FROM hijri_scheduled_changes
     WHERE country_code = ? AND status = 'active'
     ORDER BY effective_gregorian_date DESC, id DESC LIMIT 1`,
    code,
  );

  const maghrib24 =
    options?.maghribOverride24 && /^\d{2}:\d{2}$/.test(options.maghribOverride24)
      ? options.maghribOverride24
      : base.maghrib24;

  const isAdminConfigured = Boolean(row.updated_by && row.updated_by !== 'system-seed');
  const isDefaultCountry = code === DEFAULT_ISLAMIC_DATE_CONFIG.defaultCountry;

  const effectiveMode: HijriMode = isAdminConfigured
    ? (['auto', 'adjustment', 'manual'].includes(row.mode) ? row.mode : 'auto')
    : isDefaultCountry && DEFAULT_ISLAMIC_DATE_CONFIG.calculationMode !== 'auto'
      ? DEFAULT_ISLAMIC_DATE_CONFIG.calculationMode
      : (['auto', 'adjustment', 'manual'].includes(row.mode) ? row.mode : 'auto');

  const effectiveAdj: number = isAdminConfigured
    ? Number(row.adjustment_days || 0)
    : isDefaultCountry && DEFAULT_ISLAMIC_DATE_CONFIG.hijriAdjustmentDays !== 0
      ? DEFAULT_ISLAMIC_DATE_CONFIG.hijriAdjustmentDays
      : Number(row.adjustment_days || 0);

  const manualDate =
    effectiveMode === 'manual' && row.manual_hijri_day && row.manual_hijri_year
      ? {
          day: Number(row.manual_hijri_day),
          monthNumber:
            Number(row.manual_hijri_month_number || 0) ||
            getHijriMonthByEnglishName(row.manual_hijri_month_en)?.number ||
            1,
          monthEn: row.manual_hijri_month_en || '',
          monthAr: row.manual_hijri_month_ar || '',
          year: Number(row.manual_hijri_year),
        }
      : effectiveMode === 'manual' && isDefaultCountry && DEFAULT_ISLAMIC_DATE_CONFIG.manualHijriDate
        ? {
            day: DEFAULT_ISLAMIC_DATE_CONFIG.manualHijriDate.day,
            monthNumber: DEFAULT_ISLAMIC_DATE_CONFIG.manualHijriDate.monthNumber,
            monthEn: DEFAULT_ISLAMIC_DATE_CONFIG.manualHijriDate.monthEn,
            monthAr: DEFAULT_ISLAMIC_DATE_CONFIG.manualHijriDate.monthAr,
            year: DEFAULT_ISLAMIC_DATE_CONFIG.manualHijriDate.year,
          }
        : null;

  return computeResolvedFromConfig({
    countryCode: code,
    countryName: row.country_name || profile.nameEn,
    authorityName: row.authority_name || profile.defaultAuthority,
    timezone: validateSafeTimezone(row.timezone, profile.timezone),
    mode: effectiveMode,
    adjustmentDays: effectiveAdj,
    manualDate,
    maghribTransitionEnabled: Number(row.maghrib_transition_enabled) === 1,
    autoDate: base.autoDate,
    weekdayAr: base.weekdayAr,
    sunset24: base.sunset24,
    maghrib24,
    baseSource: base.source,
    scheduledChangeActive: Boolean(activeSched),
    scheduledChangeLabel: activeSched
      ? activeSched.note ||
        `${activeSched.change_type} (${activeSched.effective_gregorian_date}${
          activeSched.end_gregorian_date ? ` → ${activeSched.end_gregorian_date}` : ''
        })`
      : '',
    configVersion: version,
    lastUpdatedAt: row.updated_at || new Date().toISOString(),
  });
}

export async function saveCountryHijriSettings(
  db: DbClient,
  input: {
    countryCode?: string;
    mode?: string;
    adjustmentDays?: number;
    manualOverrideEnabled?: boolean;
    manualHijriDay?: number | null;
    manualHijriMonthNumber?: number | null;
    manualHijriMonthEn?: string | null;
    manualHijriMonthAr?: string | null;
    manualHijriYear?: number | null;
    authorityName?: string;
    timezone?: string;
    maghribTransitionEnabled?: boolean;
    resetToApi?: boolean;
    adminUsername: string;
  },
): Promise<{ resolved: ResolvedHijriResult; version: number }> {
  const code = normalizeCountryCode(input.countryCode || 'PK');
  const existing = await ensureCountryRow(db, code);
  const profile = getCountryProfile(code);
  const previousDesc = formatCurrentRowSummary(existing);
  const nowIso = new Date().toISOString();

  if (input.resetToApi) {
    await db.run(
      `UPDATE hijri_country_settings SET
         mode = 'auto',
         adjustment_days = 0,
         manual_hijri_day = NULL,
         manual_hijri_month_number = NULL,
         manual_hijri_month_en = NULL,
         manual_hijri_month_ar = NULL,
         manual_hijri_year = NULL,
         authority_name = ?,
         timezone = ?,
         maghrib_transition_enabled = 1,
         updated_by = ?,
         last_sync_at = ?,
         updated_at = ?
       WHERE country_code = ?`,
      profile.defaultAuthority,
      profile.timezone,
      input.adminUsername,
      nowIso,
      nowIso,
      code,
    );

    const updated = await ensureCountryRow(db, code);
    if (code === 'PK') await syncLegacyPkRowFromCountry(db, updated);
    const version = await bumpHijriConfigVersion(db, input.adminUsername);
    const resolved = await resolveCountryHijri(db, code, { forceRefresh: true });

    await logHijriAudit(db, {
      countryCode: code,
      previousDate: previousDesc,
      newDate: formatHijriDateEn(resolved),
      adjustmentApplied: 0,
      mode: 'auto',
      changeSource: 'reset',
      adminUsername: input.adminUsername,
      details: `Reset ${profile.nameEn} to automatic (${profile.defaultAuthority})`,
    });
    return { resolved, version };
  }

  let mode: HijriMode = 'auto';
  if (input.mode === 'manual' || input.manualOverrideEnabled) {
    mode = 'manual';
  } else if (input.mode === 'adjustment') {
    mode = 'adjustment';
  } else if (input.mode === 'auto') {
    mode = 'auto';
  }

  const adj = Number(input.adjustmentDays ?? 0);
  if (!Number.isInteger(adj) || adj < -30 || adj > 30) {
    throw new Error('Hijri adjustment must be an integer between -30 and +30 days.');
  }

  if (mode === 'auto' && adj !== 0) {
    mode = 'adjustment';
  }

  let manualDay: number | null = null;
  let manualMonthNumber: number | null = null;
  let manualMonthEn: string | null = null;
  let manualMonthAr: string | null = null;
  let manualYear: number | null = null;

  if (mode === 'manual') {
    const d = Number(input.manualHijriDay);
    const y = Number(input.manualHijriYear);
    if (!Number.isInteger(d) || d < 1 || d > 30) {
      throw new Error('Manual Hijri day must be between 1 and 30.');
    }
    if (!Number.isInteger(y) || y < 1300 || y > 1600) {
      throw new Error('Manual Hijri year must be between 1300 and 1600.');
    }
    const mInfo = input.manualHijriMonthNumber
      ? getHijriMonthByNumber(Number(input.manualHijriMonthNumber))
      : getHijriMonthByEnglishName(input.manualHijriMonthEn) || null;
    if (!mInfo) {
      throw new Error('Please select a valid Hijri month.');
    }
    manualDay = d;
    manualMonthNumber = mInfo.number;
    manualMonthEn = String(input.manualHijriMonthEn || mInfo.en).trim() || mInfo.en;
    manualMonthAr = String(input.manualHijriMonthAr || mInfo.ar).trim() || mInfo.ar;
    manualYear = y;
  }

  const nextAuthority =
    String(input.authorityName || existing.authority_name || profile.defaultAuthority)
      .trim()
      .slice(0, 120) || profile.defaultAuthority;
  const nextTimezone = validateSafeTimezone(input.timezone || existing.timezone, profile.timezone);
  const nextMaghribToggle =
    typeof input.maghribTransitionEnabled === 'boolean'
      ? input.maghribTransitionEnabled
        ? 1
        : 0
      : existing.maghrib_transition_enabled;

  await db.run(
    `UPDATE hijri_country_settings SET
       mode = ?,
       adjustment_days = ?,
       manual_hijri_day = ?,
       manual_hijri_month_number = ?,
       manual_hijri_month_en = ?,
       manual_hijri_month_ar = ?,
       manual_hijri_year = ?,
       authority_name = ?,
       timezone = ?,
       maghrib_transition_enabled = ?,
       updated_by = ?,
       last_sync_at = ?,
       updated_at = ?
     WHERE country_code = ?`,
    mode,
    mode === 'manual' ? 0 : adj,
    manualDay,
    manualMonthNumber,
    manualMonthEn,
    manualMonthAr,
    manualYear,
    nextAuthority,
    nextTimezone,
    nextMaghribToggle,
    input.adminUsername,
    nowIso,
    nowIso,
    code,
  );

  const updated = await ensureCountryRow(db, code);
  if (code === 'PK') await syncLegacyPkRowFromCountry(db, updated);
  const version = await bumpHijriConfigVersion(db, input.adminUsername);
  const resolved = await resolveCountryHijri(db, code, { forceRefresh: true });

  await logHijriAudit(db, {
    countryCode: code,
    previousDate: previousDesc,
    newDate: formatHijriDateEn(resolved),
    adjustmentApplied: mode === 'manual' ? 0 : adj,
    mode,
    changeSource: mode === 'manual' ? 'manual' : mode === 'adjustment' ? 'adjustment' : 'auto',
    adminUsername: input.adminUsername,
    details: `Mode=${mode}, Authority=${nextAuthority}, MaghribTransition=${nextMaghribToggle === 1}`,
  });

  return { resolved, version };
}

export async function getAdminHijriOverview(db: DbClient, selectedCountry = 'PK') {
  const code = normalizeCountryCode(selectedCountry);
  await applyDueScheduledChanges(db).catch(() => {});

  const allCountries = await db.all<HijriCountryRow>(
    `SELECT * FROM hijri_country_settings ORDER BY country_code ASC`,
  );
  const countryRows: HijriCountryRow[] =
    allCountries.length > 0 ? allCountries : [await ensureCountryRow(db, 'PK')];

  const orderedCodes = SUPPORTED_COUNTRIES.map((c) => c.code);
  countryRows.sort(
    (a, b) =>
      orderedCodes.indexOf(normalizeCountryCode(a.country_code)) -
      orderedCodes.indexOf(normalizeCountryCode(b.country_code)),
  );

  const resolvedMap: Record<string, ResolvedHijriResult> = {};
  for (const r of countryRows) {
    resolvedMap[r.country_code] = await resolveCountryHijri(db, r.country_code);
  }

  const schedules = await db.all<HijriScheduledChangeRow>(
    `SELECT * FROM hijri_scheduled_changes ORDER BY
       CASE status WHEN 'active' THEN 1 WHEN 'pending' THEN 2 WHEN 'completed' THEN 3 ELSE 4 END ASC,
       effective_gregorian_date ASC,
       id DESC
     LIMIT 100`,
  );

  const auditLogs = await db.all<HijriAuditLogRow>(
    `SELECT * FROM hijri_date_audit_log ORDER BY id DESC LIMIT 60`,
  );

  const meta = await getHijriConfigVersion(db);
  const selectedRow = countryRows.find((r) => r.country_code === code) || countryRows[0];

  return {
    selectedCountry: code,
    configVersion: meta.version,
    lastSynchronizedAt: meta.updatedAt,
    settings: selectedRow,
    resolved: resolvedMap[selectedRow.country_code],
    countries: countryRows.map((r) => ({
      ...r,
      resolved: resolvedMap[r.country_code],
    })),
    schedules,
    auditLogs,
    defaults: DEFAULT_ISLAMIC_DATE_CONFIG,
  };
}
