import 'dotenv/config';
import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  fetchAndCacheKarachiDailyData,
  getKarachiDateInfo,
  invalidateDailyCache,
} from './aladhan.ts';
import {
  clearSessionCookie,
  createSessionToken,
  getAuthenticatedAdmin,
  getRequestHost,
  isAllowedCorsOrigin,
  isSessionSecretConfigured,
  requireAdmin,
  revokeRequestSession,
  setSessionCookie,
} from './auth.ts';
import {
  IS_SERVERLESS,
  createScheduleBackup,
  getDb,
  getEnvAdminConfig,
  getScheduleMeta,
  getStorageStatus,
  hashPassword,
  logAdminActivity,
  logScheduleHistory,
  restorePdfSchedule,
  touchScheduleUpdatedAt,
  verifyPassword,
  type DbClient,
} from './db.ts';
import {
  PDF_ANNUAL_SCHEDULE,
  addMinutesTo24Time,
  formatTime24To12,
  isValidTime24,
  resolveAnnualTimingsForDate,
  type ScheduleRow,
} from './pdfSchedule.ts';
import {
  buildScheduleXlsxBuffer,
  formatMonthDay,
  isValidMonthDay,
  parseScheduleCsv,
  parseScheduleXlsxBuffer,
  serializeScheduleCsv,
} from './scheduleSpreadsheet.ts';
import {
  applyDueScheduledChanges,
  bumpHijriConfigVersion,
  computeResolvedFromConfig,
  ensureCountryRow,
  getAdminHijriOverview,
  getHijriConfigVersion,
  logHijriAudit,
  resolveCountryHijri,
  saveCountryHijriSettings,
} from './hijriService.ts';
import {
  SUPPORTED_COUNTRIES,
  applyHijriDayOffset,
  getCountryProfile,
  getHijriMonthByEnglishName,
  getHijriMonthByNumber,
  isValidIsoDate,
  normalizeCountryCode,
  type HijriMode,
} from '../src/config/islamic-date-config.ts';
import { buildTodayTimetablePayload } from './timetableService.ts';

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function cleanAlAdhanHhMm(raw?: string): string {
  const m = /(\d{1,2}):(\d{2})/.exec(raw || '');
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

const BASE_ANN_CATEGORIES = new Set(['important', 'timing', 'jumuah', 'eid', 'general']);
function mapExtendedCategory(rawCat: string): { base: string; extended: string } {
  const clean = String(rawCat || 'general').trim().toLowerCase();
  if (BASE_ANN_CATEGORIES.has(clean)) {
    return { base: clean, extended: clean };
  }
  if (clean === 'emergency') return { base: 'important', extended: 'emergency' };
  if (clean === 'ramadan' || clean === 'taraweeh') return { base: 'important', extended: clean };
  if (['lecture', 'quran_class', 'funeral', 'nikah', 'program'].includes(clean)) {
    return { base: 'general', extended: clean };
  }
  return { base: 'general', extended: 'general' };
}

type AsyncRouteHandler = (req: Request, res: Response, next: NextFunction) => Promise<void> | void;

function asyncHandler(fn: AsyncRouteHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function ensurePersistentWrite(db: DbClient, res: Response): boolean {
  if (db.isPersistent) return true;
  res.status(503).json({
    error:
      'Persistent database (DATABASE_URL) is not configured in Vercel environment variables. Changes cannot be saved globally across users or deployments until PostgreSQL is connected.',
    code: 'PERSISTENT_DB_REQUIRED',
  });
  return false;
}

function setNoStoreHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
}

export function createApiApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const reqHost = getRequestHost(req);

    if (reqOrigin && isAllowedCorsOrigin(reqOrigin, reqHost)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api/admin', (_req, res, next) => {
    setNoStoreHeaders(res);
    next();
  });

  // ---------------------------------------------------------------------------
  // PUBLIC API ROUTES
  // ---------------------------------------------------------------------------

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      setNoStoreHeaders(res);
      let dbConnected = false;
      try {
        const db = await getDb();
        await db.get(`SELECT 1 AS ok`);
        dbConnected = true;
      } catch {
        dbConnected = false;
      }
      const storage = getStorageStatus();
      const envAdmin = getEnvAdminConfig();
      res.json({
        ok: true,
        timezone: 'Asia/Karachi',
        karachiDate: getKarachiDateInfo().isoDate,
        storage: {
          dialect: storage.dialect,
          persistent: storage.persistent,
          connected: dbConnected,
        },
        auth: {
          sessionSecretConfigured: isSessionSecretConfigured(),
          envAdminConfigured: envAdmin.hasConfiguredPassword,
        },
      });
    }),
  );

  app.get(
    '/api/timetable/today',
    asyncHandler(async (_req, res) => {
      setNoStoreHeaders(res);
      try {
        const payload = await buildTodayTimetablePayload(false);
        res.json(payload);
      } catch {
        try {
          const { buildClientFallbackTimetable } = await import(
            '../src/utils/fallbackTimetable.ts'
          );
          const fallback = await buildClientFallbackTimetable();
          res.json(fallback);
        } catch (err) {
          res.status(500).json({ error: (err as Error).message || 'Failed to load timetable' });
        }
      }
    }),
  );

  // ---------------------------------------------------------------------------
  // CENTRALIZED HIJRI DATE PUBLIC & CRON ENDPOINTS
  // ---------------------------------------------------------------------------

  app.get(
    '/api/hijri/version',
    asyncHandler(async (_req, res) => {
      setNoStoreHeaders(res);
      const db = await getDb();
      await applyDueScheduledChanges(db, 'PK').catch(() => {});
      const meta = await getHijriConfigVersion(db);
      const pk = await resolveCountryHijri(db, 'PK', { lockTvPakistan: true });
      res.json({
        configVersion: meta.version,
        updatedAt: meta.updatedAt,
        karachiIso: getKarachiDateInfo().isoDate,
        afterMaghrib: pk.afterMaghrib,
        day: pk.day,
        monthEn: pk.monthEn,
        year: pk.year,
        mode: pk.mode,
      });
    }),
  );

  app.get(
    '/api/hijri/current',
    asyncHandler(async (req, res) => {
      setNoStoreHeaders(res);
      const scope = String(req.query.scope || 'public').toLowerCase();
      const lockTvPakistan = scope === 'tv';
      const requestedCountry = lockTvPakistan
        ? 'PK'
        : String(req.query.country || 'PK').trim();
      const db = await getDb();
      const resolved = await resolveCountryHijri(db, requestedCountry, { lockTvPakistan });
      res.json(resolved);
    }),
  );

  app.get(
    '/api/hijri/countries',
    asyncHandler(async (_req, res) => {
      setNoStoreHeaders(res);
      const db = await getDb();
      const items = [];
      for (const profile of SUPPORTED_COUNTRIES) {
        const resolved = await resolveCountryHijri(db, profile.code);
        items.push({
          code: profile.code,
          nameEn: profile.nameEn,
          nameUr: profile.nameUr,
          timezone: resolved.timezone,
          authorityName: resolved.authorityName,
          mode: resolved.mode,
          adjustmentDays: resolved.adjustmentDays,
          afterMaghrib: resolved.afterMaghrib,
          maghribTime24: resolved.maghribTime24,
          day: resolved.day,
          monthNumber: resolved.monthNumber,
          monthEn: resolved.monthEn,
          monthAr: resolved.monthAr,
          year: resolved.year,
        });
      }
      const meta = await getHijriConfigVersion(db);
      res.json({ countries: items, configVersion: meta.version, updatedAt: meta.updatedAt });
    }),
  );

  const handleCronHijriSchedule = asyncHandler(async (req, res) => {
    setNoStoreHeaders(res);
    const configuredSecret = (process.env.CRON_SECRET || '').trim();
    if (!configuredSecret) {
      if (IS_SERVERLESS) {
        res.status(503).json({ error: 'CRON_SECRET is not configured on the server' });
        return;
      }
    } else {
      const auth = String(req.headers.authorization || '').trim();
      const expected = `Bearer ${configuredSecret}`;
      const authBuf = Buffer.from(auth, 'utf8');
      const expectedBuf = Buffer.from(expected, 'utf8');
      if (authBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(authBuf, expectedBuf)) {
        res.status(401).json({ error: 'Unauthorized cron request' });
        return;
      }
    }
    const db = await getDb();
    const result = await applyDueScheduledChanges(db);
    res.json({
      ok: true,
      executedAt: new Date().toISOString(),
      ...result,
    });
  });
  app.get('/api/cron/hijri-schedule', handleCronHijriSchedule);
  app.post('/api/cron/hijri-schedule', handleCronHijriSchedule);

  app.get(
    '/api/schedule/annual',
    asyncHandler(async (_req, res) => {
      setNoStoreHeaders(res);
      try {
        const db = await getDb();
        const rows = await db.all<ScheduleRow>(
          `SELECT id, month, day, fajr, asr, isha, is_default_pdf, updated_at FROM prayer_schedule ORDER BY month ASC, day ASC`,
        );
        res.json({
          rows,
          scheduleMeta: await getScheduleMeta(db),
          karachiDate: getKarachiDateInfo().isoDate,
        });
      } catch {
        const rows = PDF_ANNUAL_SCHEDULE.map((row, idx) => ({
          id: idx + 1,
          ...row,
          is_default_pdf: 1,
        }));
        res.json({ rows, karachiDate: getKarachiDateInfo().isoDate });
      }
    }),
  );

  app.get(
    '/api/timetable/date',
    asyncHandler(async (req, res) => {
      setNoStoreHeaders(res);
      const month = Number(req.query.month);
      const day = Number(req.query.day);
      if (
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12 ||
        !Number.isInteger(day) ||
        day < 1 ||
        day > 31
      ) {
        res.status(400).json({ error: 'Invalid month or day' });
        return;
      }
      const db = await getDb();
      const rows = await db.all<ScheduleRow>(
        `SELECT id, month, day, fajr, asr, isha, is_default_pdf FROM prayer_schedule ORDER BY month ASC, day ASC`,
      );
      const resolved = resolveAnnualTimingsForDate(rows, month, day);
      const settings = (await db.get<{ zuhr_fixed_time: string }>(
        `SELECT zuhr_fixed_time FROM mosque_settings WHERE id = 1`,
      )) ?? { zuhr_fixed_time: '13:30' };
      res.json({
        month,
        day,
        fajr: resolved.fajr,
        zuhr: settings.zuhr_fixed_time || '13:30',
        asr: resolved.asr,
        isha: resolved.isha,
        effectiveFrom: resolved.effectiveFrom,
      });
    }),
  );

  // Notification subscriptions (visitor opt-in)
  app.post(
    '/api/notifications/subscribe',
    asyncHandler(async (req, res) => {
      const { endpointOrToken, deviceLabel } = req.body || {};
      if (!endpointOrToken || typeof endpointOrToken !== 'string') {
        res.status(400).json({ error: 'Valid subscription token is required' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `INSERT INTO notification_subscriptions (endpoint_or_token, device_label, is_active)
         VALUES (?, ?, 1)
         ON CONFLICT(endpoint_or_token) DO UPDATE SET is_active = 1, device_label = excluded.device_label`,
        endpointOrToken.slice(0, 500),
        String(deviceLabel || 'Web Browser').slice(0, 100),
      );
      res.json({ subscribed: true });
    }),
  );

  app.post(
    '/api/notifications/unsubscribe',
    asyncHandler(async (req, res) => {
      const { endpointOrToken } = req.body || {};
      if (!endpointOrToken || typeof endpointOrToken !== 'string') {
        res.status(400).json({ error: 'Subscription token is required' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `UPDATE notification_subscriptions SET is_active = 0 WHERE endpoint_or_token = ?`,
        endpointOrToken.slice(0, 500),
      );
      res.json({ subscribed: false });
    }),
  );

  app.get(
    '/api/notifications/latest',
    asyncHandler(async (req, res) => {
      setNoStoreHeaders(res);
      const rawSinceId = Number(req.query.sinceId || 0);
      const safeSinceId = Number.isInteger(rawSinceId) && rawSinceId >= 0 ? rawSinceId : 0;
      const db = await getDb();
      const rows = await db.all(
        `SELECT id, announcement_id, title, body, created_at FROM notification_dispatches WHERE id > ? ORDER BY id DESC LIMIT 10`,
        safeSinceId,
      );
      res.json({ dispatches: rows });
    }),
  );

  // Public platform data (Ramadan, Mosque Info, Events)
  app.get(
    '/api/platform/public',
    asyncHandler(async (_req, res) => {
      setNoStoreHeaders(res);
      try {
        const db = await getDb();
        const todayIso = getKarachiDateInfo().isoDate;

        const ramadanSettings = await db.get(`SELECT * FROM ramadan_settings WHERE id = 1`);
        const ramadanCalendar = await db.all(
          `SELECT * FROM ramadan_calendar ORDER BY day_number ASC`,
        );
        const mosqueInfo = await db.get(`SELECT * FROM mosque_info WHERE id = 1`);
        const events = await db.all(
          `SELECT * FROM mosque_events
           WHERE is_published = 1
             AND (event_date = '' OR event_date >= ?)
           ORDER BY CASE WHEN event_date = '' THEN 1 ELSE 0 END ASC, event_date ASC, id DESC`,
          todayIso,
        );

        res.json({
          ramadan: {
            settings: ramadanSettings,
            calendar: ramadanCalendar,
          },
          mosqueInfo,
          events,
          karachiDate: todayIso,
        });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message || 'Failed to load platform data' });
      }
    }),
  );

  // Monthly Prayer Calendar (combining Masjid-e-Bilal fixed Zuhr & annual Jamaat schedule with AlAdhan Karachi timings)
  app.get(
    '/api/timetable/month',
    asyncHandler(async (req, res) => {
      const nowKarachi = getKarachiDateInfo();
      const year = Number(req.query.year || nowKarachi.year);
      const month = Number(req.query.month || nowKarachi.month);
      if (
        !Number.isInteger(year) ||
        year < 2020 ||
        year > 2050 ||
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12
      ) {
        res.status(400).json({ error: 'Valid year and month are required' });
        return;
      }

      res.setHeader(
        'Cache-Control',
        'public, max-age=600, s-maxage=3600, stale-while-revalidate=86400',
      );
      try {
        const db = await getDb();
        const settings = (await db.get<{
          zuhr_fixed_time: string;
          maghrib_offset_minutes: number;
          karachi_city: string;
          karachi_country: string;
          calculation_method: number;
        }>(
          `SELECT zuhr_fixed_time, maghrib_offset_minutes, karachi_city, karachi_country, calculation_method FROM mosque_settings WHERE id = 1`,
        )) ?? {
          zuhr_fixed_time: '13:30',
          maghrib_offset_minutes: 0,
          karachi_city: 'Karachi',
          karachi_country: 'Pakistan',
          calculation_method: 1,
        };
        const scheduleRows = await db.all<ScheduleRow>(
          `SELECT id, month, day, fajr, asr, isha, is_default_pdf FROM prayer_schedule ORDER BY month ASC, day ASC`,
        );

        const city = settings.karachi_city || 'Karachi';
        const country = settings.karachi_country || 'Pakistan';
        const method = Number(settings.calculation_method || 1);
        const pkHijri = await resolveCountryHijri(db, 'PK', { lockTvPakistan: true });
        const adj = Number(pkHijri.adjustmentDays || 0);
        const offset = Number(settings.maghrib_offset_minutes || 0);
        const zuhr24 = settings.zuhr_fixed_time || '13:30';

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        let apiDays: Array<{
          timings?: Record<string, string>;
          date?: {
            gregorian?: { day?: string; weekday?: { en?: string } };
            hijri?: { day?: string; month?: { number?: number; en?: string; ar?: string }; year?: string };
          };
        }> = [];
        let apiSource: 'aladhan' | 'fallback' = 'aladhan';

        try {
          const url = `https://api.aladhan.com/v1/calendarByCity/${year}/${month}?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=${method}&school=1&adjustment=0`;
          const response = await fetch(url, { signal: controller.signal });
          if (response.ok) {
            const json = (await response.json()) as { data?: typeof apiDays };
            apiDays = Array.isArray(json.data) ? json.data : [];
          } else {
            apiSource = 'fallback';
          }
        } catch {
          apiSource = 'fallback';
        } finally {
          clearTimeout(timer);
        }

        const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
        const days = [];
        for (let d = 1; d <= daysInMonth; d++) {
          const annual = resolveAnnualTimingsForDate(scheduleRows, month, d);
          const apiDay = apiDays[d - 1];
          const t = apiDay?.timings || {};
          const sunset24 = cleanAlAdhanHhMm(t.Sunset || t.Maghrib);
          const maghrib24 = sunset24 ? addMinutesTo24Time(sunset24, offset) : '';
          const dateIso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const weekdayFallback = new Date(Date.UTC(year, month - 1, d)).toLocaleDateString(
            'en-US',
            {
              weekday: 'short',
              timeZone: 'UTC',
            },
          );

          const rawHijriDay = Number(apiDay?.date?.hijri?.day || 0);
          const rawHijriYear = Number(apiDay?.date?.hijri?.year || 0);
          const rawMonthNum =
            Number(apiDay?.date?.hijri?.month?.number || 0) ||
            getHijriMonthByEnglishName(apiDay?.date?.hijri?.month?.en)?.number ||
            1;
          const shiftedHijri =
            rawHijriDay && rawHijriYear
              ? applyHijriDayOffset(
                  {
                    day: rawHijriDay,
                    monthNumber: rawMonthNum,
                    monthEn: apiDay?.date?.hijri?.month?.en || '',
                    monthAr: apiDay?.date?.hijri?.month?.ar || '',
                    year: rawHijriYear,
                  },
                  adj,
                )
              : null;

          const isTodayPk = dateIso === pkHijri.localGregorianDate;
          const [pkY, pkM, pkD] = pkHijri.localGregorianDate.split('-').map(Number);
          const dayDiffFromToday =
            pkY && pkM && pkD
              ? Math.round(
                  (Date.UTC(year, month - 1, d) - Date.UTC(pkY, pkM - 1, pkD)) / 86_400_000,
                )
              : 0;
          const manualShifted =
            pkHijri.mode === 'manual' && Math.abs(dayDiffFromToday) <= 35
              ? applyHijriDayOffset(
                  {
                    day: pkHijri.day,
                    monthNumber: pkHijri.monthNumber,
                    monthEn: pkHijri.monthEn,
                    monthAr: pkHijri.monthAr,
                    year: pkHijri.year,
                  },
                  dayDiffFromToday,
                )
              : null;

          const resolvedDayObj = isTodayPk
            ? pkHijri
            : manualShifted || shiftedHijri;
          const displayHijriDay = resolvedDayObj ? String(resolvedDayObj.day) : '';
          const displayHijriMonthEn = resolvedDayObj?.monthEn || '';
          const displayHijriMonthAr = resolvedDayObj?.monthAr || '';

          days.push({
            dateIso,
            day: d,
            weekday: apiDay?.date?.gregorian?.weekday?.en?.slice(0, 3) || weekdayFallback,
            hijriDay: displayHijriDay,
            hijriMonthEn: displayHijriMonthEn,
            hijriMonthAr: displayHijriMonthAr,
            fajrJamaat: formatTime24To12(annual.fajr),
            zuhrJamaat: formatTime24To12(zuhr24),
            asrJamaat: formatTime24To12(annual.asr),
            maghribJamaat: maghrib24 ? formatTime24To12(maghrib24) : '—',
            ishaJamaat: formatTime24To12(annual.isha),
            fajrAzan: cleanAlAdhanHhMm(t.Fajr) ? formatTime24To12(cleanAlAdhanHhMm(t.Fajr)) : '—',
            sunrise: cleanAlAdhanHhMm(t.Sunrise)
              ? formatTime24To12(cleanAlAdhanHhMm(t.Sunrise))
              : '—',
            dhuhrAzan: cleanAlAdhanHhMm(t.Dhuhr)
              ? formatTime24To12(cleanAlAdhanHhMm(t.Dhuhr))
              : '—',
            asrAzan: cleanAlAdhanHhMm(t.Asr) ? formatTime24To12(cleanAlAdhanHhMm(t.Asr)) : '—',
            sunset: sunset24 ? formatTime24To12(sunset24) : '—',
            maghribAzan: cleanAlAdhanHhMm(t.Maghrib)
              ? formatTime24To12(cleanAlAdhanHhMm(t.Maghrib))
              : '—',
            ishaAzan: cleanAlAdhanHhMm(t.Isha) ? formatTime24To12(cleanAlAdhanHhMm(t.Isha)) : '—',
          });
        }

        res.json({ year, month, source: apiSource, city, days });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message || 'Unable to load monthly calendar' });
      }
    }),
  );

  // Public contact form submission
  app.post(
    '/api/contact',
    asyncHandler(async (req, res) => {
      const ipKey = `contact:${req.ip || req.headers['x-forwarded-for'] || 'unknown'}`;
      if (!checkRateLimit(ipKey, 6, 15 * 60 * 1000)) {
        res
          .status(429)
          .json({ error: 'Too many messages submitted. Please wait a few minutes and try again.' });
        return;
      }
      const { senderName, senderEmail, senderPhone, subject, message } = req.body || {};
      const name = String(senderName || '').trim();
      const body = String(message || '').trim();
      if (!name || name.length < 2 || !body || body.length < 5) {
        res.status(400).json({ error: 'Please provide your name and a message.' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `INSERT INTO contact_messages (sender_name, sender_email, sender_phone, subject, message)
         VALUES (?, ?, ?, ?, ?)`,
        name.slice(0, 120),
        String(senderEmail || '').trim().slice(0, 160),
        String(senderPhone || '').trim().slice(0, 40),
        String(subject || 'General Inquiry').trim().slice(0, 160),
        body.slice(0, 2000),
      );
      res.json({ ok: true });
    }),
  );

  // ---------------------------------------------------------------------------
  // ADMIN AUTH ROUTES
  // ---------------------------------------------------------------------------

  app.get(
    '/api/admin/session',
    asyncHandler(async (req, res) => {
      const storage = getStorageStatus();
      const envConfig = getEnvAdminConfig();
      const sessionSecretConfigured = isSessionSecretConfigured();

      try {
        const admin = await getAuthenticatedAdmin(req);
        if (admin) {
          res.json({
            authenticated: true,
            username: admin.username,
            email: admin.email || '',
            role: admin.role,
            needsSetup: false,
            persistentStorage: storage.persistent,
            storageDialect: storage.dialect,
            sessionSecretConfigured,
            envAdminConfigured: envConfig.hasConfiguredPassword,
          });
          return;
        }

        let adminCount = 0;
        try {
          const db = await getDb();
          const row = await db.get<{ count: number | string }>(
            `SELECT COUNT(*) AS count FROM admin_users`,
          );
          adminCount = Number(row?.count ?? 0);
        } catch {
          adminCount = 0;
        }

        const needsSetup =
          storage.persistent && !envConfig.hasConfiguredPassword && adminCount === 0;

        res.json({
          authenticated: false,
          needsSetup,
          persistentStorage: storage.persistent,
          storageDialect: storage.dialect,
          sessionSecretConfigured,
          envAdminConfigured: envConfig.hasConfiguredPassword,
        });
      } catch {
        res.json({
          authenticated: false,
          needsSetup: false,
          persistentStorage: storage.persistent,
          storageDialect: storage.dialect,
          sessionSecretConfigured,
          envAdminConfigured: envConfig.hasConfiguredPassword,
        });
      }
    }),
  );

  app.post(
    '/api/admin/setup',
    asyncHandler(async (req, res) => {
      const ipKey = `setup:${req.ip || req.headers['x-forwarded-for'] || 'unknown'}`;
      if (!checkRateLimit(ipKey, 10, 10 * 60 * 1000)) {
        res.status(429).json({ error: 'Too many setup attempts. Please try again later.' });
        return;
      }

      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;

      const envConfig = getEnvAdminConfig();
      if (envConfig.hasConfiguredPassword) {
        res.status(409).json({
          error:
            'Administrator account is managed by environment configuration. Sign in with your configured credentials.',
        });
        return;
      }

      const { username, email, password } = req.body || {};
      const cleanUser = String(username || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const rawPass = String(password || '');

      if (cleanUser.length < 2 || cleanUser.length > 64) {
        res.status(400).json({ error: 'Admin username must be 2 to 64 characters.' });
        return;
      }
      if (rawPass.length < 8) {
        res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
        return;
      }

      const created = await db.transaction(async (tx) => {
        const countRow = await tx.get<{ count: number | string }>(
          `SELECT COUNT(*) AS count FROM admin_users`,
        );
        if (Number(countRow?.count ?? 0) > 0) {
          return null;
        }
        const { hash, salt } = hashPassword(rawPass);
        const inserted = await tx.run(
          `INSERT INTO admin_users (username, email, password_hash, salt, role, is_default_seeded)
           VALUES (?, ?, ?, ?, 'administrator', 0)`,
          cleanUser,
          cleanEmail,
          hash,
          salt,
        );
        return {
          id: Number(inserted.lastInsertRowid),
          username: cleanUser,
          email: cleanEmail,
          role: 'administrator',
        };
      });

      if (!created) {
        res.status(409).json({
          error: 'An administrator account already exists. Please sign in instead.',
        });
        return;
      }

      const token = await createSessionToken({
        userId: created.id,
        username: created.username,
        email: created.email,
        role: created.role,
      });
      setSessionCookie(req, res, token);
      res.status(201).json({
        authenticated: true,
        username: created.username,
        email: created.email,
        role: created.role,
        token,
        persistentStorage: db.isPersistent,
      });
    }),
  );

  app.post(
    '/api/admin/login',
    asyncHandler(async (req, res) => {
      const ipKey = `login:${req.ip || req.headers['x-forwarded-for'] || 'unknown'}`;
      if (!checkRateLimit(ipKey, 20, 10 * 60 * 1000)) {
        res
          .status(429)
          .json({ error: 'Too many login attempts. Please wait a few minutes and try again.' });
        return;
      }
      const { username, email, password } = req.body || {};
      const cleanIdentifier = String(username || email || '').trim();
      const rawPass = String(password || '');
      const trimmedPass = rawPass.trim();

      if (!cleanIdentifier || !rawPass) {
        res.status(400).json({ error: 'Username/email and password are required' });
        return;
      }
      const db = await getDb();
      const countRow = await db.get<{ count: number | string }>(
        `SELECT COUNT(*) AS count FROM admin_users`,
      );
      if (Number(countRow?.count ?? 0) === 0) {
        res.status(401).json({
          error:
            'No administrator account is configured on this deployment yet. Configure ADMIN_INITIAL_USERNAME, ADMIN_INITIAL_EMAIL, ADMIN_INITIAL_PASSWORD and DATABASE_URL in Vercel, or initialize your admin account first.',
        });
        return;
      }

      const user = await db.get<{
        id: number;
        username: string;
        email: string;
        password_hash: string;
        salt: string;
        role: string;
      }>(
        `SELECT id, username, email, password_hash, salt, role
         FROM admin_users
         WHERE LOWER(username) = LOWER(?)
            OR (email <> '' AND LOWER(email) = LOWER(?))
         LIMIT 1`,
        cleanIdentifier,
        cleanIdentifier,
      );

      const passwordMatches =
        Boolean(user) &&
        (verifyPassword(rawPass, user!.password_hash, user!.salt) ||
          (trimmedPass !== rawPass && verifyPassword(trimmedPass, user!.password_hash, user!.salt)));

      if (!user || !passwordMatches) {
        res.status(401).json({ error: 'Invalid administrator credentials' });
        return;
      }

      const token = await createSessionToken({
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
      });
      setSessionCookie(req, res, token);
      res.json({
        authenticated: true,
        username: user.username,
        email: user.email,
        role: user.role,
        token,
        persistentStorage: db.isPersistent,
      });
    }),
  );

  app.post(
    '/api/admin/logout',
    asyncHandler(async (req, res) => {
      await revokeRequestSession(req);
      clearSessionCookie(req, res);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/change-password',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { userId: number; username: string } }).admin;
      const { currentPassword, newPassword } = req.body || {};
      if (!currentPassword || !newPassword || String(newPassword).length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      const user = await db.get<{ id: number; password_hash: string; salt: string }>(
        `SELECT id, password_hash, salt FROM admin_users WHERE id = ?`,
        admin.userId,
      );
      if (!user || !verifyPassword(String(currentPassword), user.password_hash, user.salt)) {
        res.status(403).json({ error: 'Current password is incorrect' });
        return;
      }
      const { hash, salt } = hashPassword(String(newPassword));
      await db.run(
        `UPDATE admin_users SET password_hash = ?, salt = ?, is_default_seeded = 0 WHERE id = ?`,
        hash,
        salt,
        admin.userId,
      );
      await logAdminActivity(db, admin.username, 'change_password', 'security', 'Updated password');
      res.json({ ok: true });
    }),
  );

  // ---------------------------------------------------------------------------
  // PROTECTED ADMIN PANEL ROUTES
  // ---------------------------------------------------------------------------

  app.get(
    '/api/admin/overview',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      try {
        const db = await getDb();
        const storage = getStorageStatus();
        const timetable = await buildTodayTimetablePayload(false);
        const settings = await db.get(`SELECT * FROM mosque_settings WHERE id = 1`);
        const overrides = await db.all(`SELECT * FROM prayer_overrides`);
        const schedule = await db.all(
          `SELECT id, month, day, fajr, asr, isha, is_default_pdf, updated_at FROM prayer_schedule ORDER BY month ASC, day ASC`,
        );
        const hijriSettings = await db.get(`SELECT * FROM hijri_date_settings WHERE id = 1`);
        const qazaSettings = await db.get(`SELECT * FROM qaza_settings WHERE id = 1`);
        const announcements = await db.all(`SELECT * FROM announcements ORDER BY id DESC`);
        const eid = await db.get(`SELECT * FROM eid_prayer WHERE id = 1`);
        const subCount = (await db.get<{ count: number | string }>(
          `SELECT COUNT(*) AS count FROM notification_subscriptions WHERE is_active = 1`,
        )) ?? { count: 0 };

        res.json({
          timetable,
          settings,
          overrides,
          schedule,
          hijriSettings,
          qazaSettings,
          announcements,
          eid,
          activeSubscribers: Number(subCount.count ?? 0),
          storageStatus: storage,
          sessionSecretConfigured: isSessionSecretConfigured(),
        });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    }),
  );

  // Update active prayer manual overrides (Fajr, Zuhr, Asr, Maghrib, Isha)
  app.put(
    '/api/admin/overrides',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const { prayerName, overrideTime, isActive } = req.body || {};
      const allowed = ['fajr', 'zuhr', 'asr', 'maghrib', 'isha'];
      if (!allowed.includes(prayerName)) {
        res.status(400).json({ error: 'Invalid prayer name' });
        return;
      }
      if (isActive && (!overrideTime || !isValidTime24(String(overrideTime)))) {
        res
          .status(400)
          .json({ error: 'Valid HH:MM 24-hour time is required when override is active' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `UPDATE prayer_overrides SET override_time = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE prayer_name = ?`,
        overrideTime ? String(overrideTime) : null,
        isActive ? 1 : 0,
        prayerName,
      );
      await logAdminActivity(
        db,
        admin.username,
        isActive ? 'override' : 'reset_override',
        'timings',
        `${prayerName}: ${isActive ? String(overrideTime) : 'default'}`,
      );
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/overrides/reset-all',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `UPDATE prayer_overrides SET override_time = NULL, is_active = 0, updated_at = CURRENT_TIMESTAMP`,
      );
      await logAdminActivity(db, admin.username, 'reset_all', 'timings', 'Reset all overrides');
      res.json({ ok: true });
    }),
  );

  // Annual Schedule Management (CRUD + Validation + Backups + Rollback + History + CSV/XLSX)
  app.post(
    '/api/admin/schedule',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const { month, day, fajr, asr, isha } = req.body || {};
      const m = Number(month);
      const d = Number(day);
      if (!isValidMonthDay(m, d)) {
        res.status(400).json({ error: `Invalid calendar date (month ${m}, day ${d}).` });
        return;
      }
      const clean = (val: unknown, label: string): string | null => {
        if (val === null || val === undefined || val === '') return null;
        const str = String(val).trim();
        if (!isValidTime24(str)) throw new Error(`Invalid ${label} time format: ${str}`);
        return str;
      };
      try {
        const f = clean(fajr, 'Fajr');
        const a = clean(asr, 'Asr');
        const i = clean(isha, 'Isha');
        if (!f && !a && !i) {
          res.status(400).json({ error: 'Provide at least one prayer time (Fajr, Asr, or Isha).' });
          return;
        }
        const db = await getDb();
        if (!ensurePersistentWrite(db, res)) return;
        const existing = await db.get<{ id: number }>(
          `SELECT id FROM prayer_schedule WHERE month = ? AND day = ?`,
          m,
          d,
        );
        if (existing) {
          res.status(409).json({
            error: `${formatMonthDay(m, d)} already exists in the schedule. Edit the existing row instead.`,
          });
          return;
        }
        const result = await db.run(
          `INSERT INTO prayer_schedule (month, day, fajr, asr, isha, is_default_pdf, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)`,
          m,
          d,
          f,
          a,
          i,
        );
        await touchScheduleUpdatedAt(db);

        const dateLabel = formatMonthDay(m, d);
        const entries: Array<[string, string | null]> = [
          ['fajr', f],
          ['asr', a],
          ['isha', i],
        ];
        for (const [prayer, val] of entries) {
          if (val) {
            await logScheduleHistory(db, {
              adminUsername: admin.username,
              action: 'create',
              effectiveDate: dateLabel,
              month: m,
              day: d,
              prayer,
              oldValue: null,
              newValue: formatTime24To12(val),
            });
          }
        }
        await logAdminActivity(
          db,
          admin.username,
          'create',
          'annual_schedule',
          `${dateLabel}: Fajr ${f ? formatTime24To12(f) : '—'}, Asr ${a ? formatTime24To12(a) : '—'}, Isha ${i ? formatTime24To12(i) : '—'}`,
        );
        res.json({ ok: true, id: Number(result.lastInsertRowid) });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }),
  );

  app.put(
    '/api/admin/schedule/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const id = Number(req.params.id);
      const { month, day, fajr, asr, isha } = req.body || {};
      const m = Number(month);
      const d = Number(day);
      if (!Number.isInteger(id) || !isValidMonthDay(m, d)) {
        res.status(400).json({ error: 'Invalid schedule entry date or ID.' });
        return;
      }
      const clean = (val: unknown, label: string): string | null => {
        if (val === null || val === undefined || val === '') return null;
        const str = String(val).trim();
        if (!isValidTime24(str)) throw new Error(`Invalid ${label} time format: ${str}`);
        return str;
      };
      try {
        const f = clean(fajr, 'Fajr');
        const a = clean(asr, 'Asr');
        const i = clean(isha, 'Isha');
        if (!f && !a && !i) {
          res
            .status(400)
            .json({ error: 'Keep at least one prayer time or delete the row instead.' });
          return;
        }
        const db = await getDb();
        if (!ensurePersistentWrite(db, res)) return;
        const current = await db.get<ScheduleRow>(
          `SELECT id, month, day, fajr, asr, isha FROM prayer_schedule WHERE id = ?`,
          id,
        );
        if (!current) {
          res.status(404).json({ error: 'Schedule entry not found.' });
          return;
        }
        const collision = await db.get<{ id: number }>(
          `SELECT id FROM prayer_schedule WHERE month = ? AND day = ? AND id != ?`,
          m,
          d,
          id,
        );
        if (collision) {
          res.status(409).json({
            error: `${formatMonthDay(m, d)} already exists in another row. Choose a different date.`,
          });
          return;
        }

        await db.run(
          `UPDATE prayer_schedule SET month = ?, day = ?, fajr = ?, asr = ?, isha = ?, is_default_pdf = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          m,
          d,
          f,
          a,
          i,
          id,
        );
        await touchScheduleUpdatedAt(db);

        const oldDateLabel = formatMonthDay(current.month, current.day);
        const newDateLabel = formatMonthDay(m, d);
        if (current.month !== m || current.day !== d) {
          await logScheduleHistory(db, {
            adminUsername: admin.username,
            action: 'update',
            effectiveDate: newDateLabel,
            month: m,
            day: d,
            prayer: 'date',
            oldValue: oldDateLabel,
            newValue: newDateLabel,
          });
        }
        const diffs: Array<[string, string | null, string | null]> = [
          ['fajr', current.fajr, f],
          ['asr', current.asr, a],
          ['isha', current.isha, i],
        ];
        for (const [prayer, oldVal, newVal] of diffs) {
          if ((oldVal || null) !== (newVal || null)) {
            await logScheduleHistory(db, {
              adminUsername: admin.username,
              action: 'update',
              effectiveDate: newDateLabel,
              month: m,
              day: d,
              prayer,
              oldValue: oldVal ? formatTime24To12(oldVal) : '—',
              newValue: newVal ? formatTime24To12(newVal) : '—',
            });
          }
        }
        await logAdminActivity(
          db,
          admin.username,
          'update',
          'annual_schedule',
          `${newDateLabel}: Fajr ${f ? formatTime24To12(f) : '—'}, Asr ${a ? formatTime24To12(a) : '—'}, Isha ${i ? formatTime24To12(i) : '—'}`,
        );
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }),
  );

  app.delete(
    '/api/admin/schedule/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid schedule ID' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      const current = await db.get<ScheduleRow>(
        `SELECT id, month, day, fajr, asr, isha FROM prayer_schedule WHERE id = ?`,
        id,
      );
      if (!current) {
        res.status(404).json({ error: 'Schedule entry not found.' });
        return;
      }
      const dateLabel = formatMonthDay(current.month, current.day);
      await db.run(`DELETE FROM prayer_schedule WHERE id = ?`, id);
      await touchScheduleUpdatedAt(db);
      await logScheduleHistory(db, {
        adminUsername: admin.username,
        action: 'delete',
        effectiveDate: dateLabel,
        month: current.month,
        day: current.day,
        prayer: 'schedule',
        oldValue: `Fajr ${current.fajr ? formatTime24To12(current.fajr) : '—'}, Asr ${current.asr ? formatTime24To12(current.asr) : '—'}, Isha ${current.isha ? formatTime24To12(current.isha) : '—'}`,
        newValue: 'Deleted',
      });
      await logAdminActivity(db, admin.username, 'delete', 'annual_schedule', dateLabel);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/schedule/restore-pdf',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      const backupId = await restorePdfSchedule(db, admin.username);
      await logAdminActivity(
        db,
        admin.username,
        'restore_pdf',
        'annual_schedule',
        `Restored ${PDF_ANNUAL_SCHEDULE.length} official PDF rows${backupId ? ` (backup #${backupId})` : ''}`,
      );
      res.json({ ok: true, backupId, rowCount: PDF_ANNUAL_SCHEDULE.length });
    }),
  );

  app.get(
    '/api/admin/schedule/backups',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await getDb();
      const backups = await db.all(
        `SELECT id, label, reason, created_by, row_count, created_at
         FROM prayer_schedule_backups
         ORDER BY id DESC
         LIMIT 30`,
      );
      res.json({ backups });
    }),
  );

  app.post(
    '/api/admin/schedule/backups',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      const label =
        String(req.body?.label || '').trim() ||
        `Manual backup (${new Date().toISOString().slice(0, 10)})`;
      const backupId = await createScheduleBackup(db, label, 'manual', admin.username);
      await logAdminActivity(db, admin.username, 'backup', 'annual_schedule', `${label} (#${backupId})`);
      res.json({ ok: true, id: backupId });
    }),
  );

  app.post(
    '/api/admin/schedule/backups/:id/rollback',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const backupId = Number(req.params.id);
      if (!Number.isInteger(backupId)) {
        res.status(400).json({ error: 'Invalid backup ID.' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      const backup = await db.get<{ id: number; label: string; snapshot_json: string }>(
        `SELECT id, label, snapshot_json FROM prayer_schedule_backups WHERE id = ?`,
        backupId,
      );
      if (!backup) {
        res.status(404).json({ error: 'Backup snapshot not found.' });
        return;
      }
      let rows: ScheduleRow[];
      try {
        const parsed = JSON.parse(backup.snapshot_json);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          throw new Error('Backup snapshot is empty.');
        }
        rows = parsed;
      } catch {
        res.status(400).json({ error: 'Backup snapshot data is invalid or corrupted.' });
        return;
      }

      try {
        const preRollbackBackupId = await db.transaction(async (tx) => {
          const preId = await createScheduleBackup(
            tx,
            `Auto-backup before rollback to #${backup.id}`,
            'before_rollback',
            admin.username,
          );
          await tx.run(`DELETE FROM prayer_schedule`);
          for (const row of rows) {
            if (!isValidMonthDay(Number(row.month), Number(row.day))) {
              throw new Error(`Invalid date inside backup: ${row.month}/${row.day}`);
            }
            await tx.run(
              `INSERT INTO prayer_schedule (month, day, fajr, asr, isha, is_default_pdf, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
              Number(row.month),
              Number(row.day),
              row.fajr || null,
              row.asr || null,
              row.isha || null,
              row.is_default_pdf ? 1 : 0,
            );
          }
          await touchScheduleUpdatedAt(tx);
          await logScheduleHistory(tx, {
            adminUsername: admin.username,
            action: 'rollback',
            effectiveDate: `Backup #${backup.id}`,
            prayer: 'schedule',
            oldValue: `Saved pre-rollback backup #${preId}`,
            newValue: `Restored ${rows.length} rows (${backup.label})`,
          });
          return preId;
        });

        await logAdminActivity(
          db,
          admin.username,
          'rollback',
          'annual_schedule',
          `Rolled back to backup #${backup.id} (${rows.length} rows)`,
        );
        res.json({ ok: true, rowCount: rows.length, preRollbackBackupId });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }),
  );

  app.get(
    '/api/admin/schedule/history',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await getDb();
      const history = await db.all(
        `SELECT * FROM prayer_schedule_history ORDER BY id DESC LIMIT 100`,
      );
      res.json({ history });
    }),
  );

  app.get(
    '/api/admin/schedule/export',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const format = String(req.query.format || 'csv').toLowerCase();
      const db = await getDb();
      const rows = await db.all<ScheduleRow>(
        `SELECT id, month, day, fajr, asr, isha, is_default_pdf FROM prayer_schedule ORDER BY month ASC, day ASC`,
      );
      const dateStamp = getKarachiDateInfo().isoDate;

      if (format === 'xlsx') {
        const buffer = buildScheduleXlsxBuffer(rows);
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="masjid-e-bilal-schedule-${dateStamp}.xlsx"`,
        );
        res.send(buffer);
        return;
      }

      const csv = serializeScheduleCsv(rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="masjid-e-bilal-schedule-${dateStamp}.csv"`,
      );
      res.send(`\uFEFF${csv}`);
    }),
  );

  app.post(
    '/api/admin/schedule/import',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const { format, content, mode } = req.body || {};
      const fmt = String(format || 'csv').toLowerCase();
      const importMode = mode === 'replace' ? 'replace' : 'merge';

      if (typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'Upload file content is required.' });
        return;
      }
      if (content.length > 900_000) {
        res.status(400).json({ error: 'Uploaded file is too large (max ~650 KB).' });
        return;
      }

      const parsed =
        fmt === 'xlsx'
          ? parseScheduleXlsxBuffer(Buffer.from(content, 'base64'))
          : parseScheduleCsv(content);

      if (parsed.errors.length > 0) {
        res.status(400).json({
          error: `Validation failed (${parsed.errors.length} issue${parsed.errors.length > 1 ? 's' : ''}). No database changes were made.`,
          details: parsed.errors.slice(0, 20),
        });
        return;
      }

      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      try {
        const backupId = await db.transaction(async (tx) => {
          const bId = await createScheduleBackup(
            tx,
            `Auto-backup before ${fmt.toUpperCase()} import (${importMode})`,
            `before_import_${fmt}`,
            admin.username,
          );

          if (importMode === 'replace') {
            await tx.run(`DELETE FROM prayer_schedule`);
          }

          for (const row of parsed.rows) {
            await tx.run(
              `INSERT INTO prayer_schedule (month, day, fajr, asr, isha, is_default_pdf, updated_at)
               VALUES (?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)
               ON CONFLICT(month, day) DO UPDATE SET
                 fajr = excluded.fajr,
                 asr = excluded.asr,
                 isha = excluded.isha,
                 is_default_pdf = 0,
                 updated_at = CURRENT_TIMESTAMP`,
              row.month,
              row.day,
              row.fajr,
              row.asr,
              row.isha,
            );
          }

          await touchScheduleUpdatedAt(tx);
          await logScheduleHistory(tx, {
            adminUsername: admin.username,
            action: `import_${fmt}`,
            effectiveDate: `${parsed.rows.length} dates (${importMode})`,
            prayer: 'schedule',
            oldValue: `Backup #${bId}`,
            newValue: `Imported ${parsed.rows.length} rows via ${fmt.toUpperCase()}`,
          });
          return bId;
        });

        await logAdminActivity(
          db,
          admin.username,
          `import_${fmt}`,
          'annual_schedule',
          `${importMode}: ${parsed.rows.length} rows (backup #${backupId})`,
        );
        res.json({ ok: true, importedCount: parsed.rows.length, backupId, mode: importMode });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }),
  );

  // Maghrib & Karachi Location Settings
  app.put(
    '/api/admin/maghrib',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const { autoEnabled, offsetMinutes, manualOverride, karachiCity, karachiCountry, resetToAuto } =
        req.body || {};
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;

      if (resetToAuto) {
        await db.run(
          `UPDATE mosque_settings SET maghrib_auto_enabled = 1, maghrib_manual_override = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
        );
        await db.run(
          `UPDATE prayer_overrides SET override_time = NULL, is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE prayer_name = 'maghrib'`,
        );
        await fetchAndCacheKarachiDailyData(db, true);
        await logAdminActivity(db, admin.username, 'reset_auto', 'maghrib', 'Reset to auto sunset');
        res.json({ ok: true });
        return;
      }

      const offset = Number(offsetMinutes ?? 0);
      if (!Number.isInteger(offset) || offset < -30 || offset > 60) {
        res.status(400).json({ error: 'Offset must be an integer between -30 and 60 minutes' });
        return;
      }
      if (manualOverride && !isValidTime24(String(manualOverride))) {
        res.status(400).json({ error: 'Manual Maghrib time must be HH:MM (24h)' });
        return;
      }

      await db.run(
        `UPDATE mosque_settings SET
           maghrib_auto_enabled = ?,
           maghrib_offset_minutes = ?,
           maghrib_manual_override = ?,
           karachi_city = ?,
           karachi_country = ?,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = 1`,
        autoEnabled ? 1 : 0,
        offset,
        manualOverride ? String(manualOverride) : null,
        String(karachiCity || 'Karachi').trim(),
        String(karachiCountry || 'Pakistan').trim(),
      );

      if (autoEnabled) {
        await db.run(
          `UPDATE prayer_overrides SET override_time = NULL, is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE prayer_name = 'maghrib'`,
        );
      }

      invalidateDailyCache();
      await logAdminActivity(
        db,
        admin.username,
        'update',
        'maghrib',
        `auto=${Boolean(autoEnabled)}, offset=${offset}`,
      );
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/maghrib/refresh',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      invalidateDailyCache();
      const result = await fetchAndCacheKarachiDailyData(db, true);
      res.json({ ok: true, result });
    }),
  );

  // Jumu'ah Prayer Settings
  app.put(
    '/api/admin/jumuah',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const { bayanTime, khutbahTime, jumuahTime, showAllWeek, noteEn, noteUr } = req.body || {};
      const cleanBayan = bayanTime ? String(bayanTime).trim() : '';
      const cleanKhutbah = khutbahTime ? String(khutbahTime).trim() : '';
      const cleanTime = jumuahTime ? String(jumuahTime).trim() : '';
      if (cleanBayan && !isValidTime24(cleanBayan)) {
        res.status(400).json({ error: 'Bayan time must be HH:MM (24h)' });
        return;
      }
      if (cleanKhutbah && !isValidTime24(cleanKhutbah)) {
        res.status(400).json({ error: 'Khutbah time must be HH:MM (24h)' });
        return;
      }
      if (cleanTime && !isValidTime24(cleanTime)) {
        res.status(400).json({ error: 'Jumuah time must be HH:MM (24h)' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `UPDATE mosque_settings SET
           jumuah_bayan_time = ?,
           jumuah_khutbah_time = ?,
           jumuah_time = ?,
           jumuah_show_all_week = ?,
           jumuah_note_en = ?,
           jumuah_note_ur = ?,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = 1`,
        cleanBayan || '12:30',
        cleanKhutbah || '13:15',
        cleanTime || '13:30',
        showAllWeek ? 1 : 0,
        String(noteEn || ''),
        String(noteUr || ''),
      );
      await logAdminActivity(
        db,
        admin.username,
        'update',
        'jumuah',
        `bayan=${cleanBayan || '12:30'}, khutbah=${cleanKhutbah || '13:15'}, salah=${cleanTime || '13:30'}`,
      );
      res.json({ ok: true });
    }),
  );

  // ---------------------------------------------------------------------------
  // CENTRALIZED HIJRI DATE MANAGEMENT (ADMIN PROTECTED)
  // ---------------------------------------------------------------------------

  app.get(
    '/api/admin/hijri/overview',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = await getDb();
      const country = String(req.query.country || 'PK');
      const data = await getAdminHijriOverview(db, country);
      res.json(data);
    }),
  );

  app.post(
    '/api/admin/hijri/preview',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const db = await getDb();
      const {
        countryCode,
        mode,
        adjustmentDays,
        manualOverrideEnabled,
        manualHijriDay,
        manualHijriMonthNumber,
        manualHijriMonthEn,
        manualHijriMonthAr,
        manualHijriYear,
        authorityName,
        timezone,
        maghribTransitionEnabled,
      } = req.body || {};

      const code = normalizeCountryCode(countryCode || 'PK');
      const row = await ensureCountryRow(db, code);
      const profile = getCountryProfile(code);
      const currentResolved = await resolveCountryHijri(db, code);

      const effectiveMode: HijriMode =
        mode === 'manual' || manualOverrideEnabled
          ? 'manual'
          : mode === 'adjustment'
            ? 'adjustment'
            : Number(adjustmentDays ?? 0) !== 0
              ? 'adjustment'
              : 'auto';

      const adj = Number(adjustmentDays ?? 0);
      if (!Number.isInteger(adj) || adj < -30 || adj > 30) {
        res.status(400).json({ error: 'Adjustment must be an integer between -30 and +30 days.' });
        return;
      }

      let manualDate: {
        day: number;
        monthNumber: number;
        monthEn: string;
        monthAr: string;
        year: number;
      } | null = null;

      if (effectiveMode === 'manual') {
        const d = Number(manualHijriDay);
        const y = Number(manualHijriYear);
        if (!Number.isInteger(d) || d < 1 || d > 30) {
          res.status(400).json({ error: 'Manual Hijri day must be between 1 and 30.' });
          return;
        }
        if (!Number.isInteger(y) || y < 1300 || y > 1600) {
          res.status(400).json({ error: 'Manual Hijri year must be between 1300 and 1600.' });
          return;
        }
        manualDate = {
          day: d,
          monthNumber:
            Number(manualHijriMonthNumber || 0) ||
            getHijriMonthByEnglishName(manualHijriMonthEn)?.number ||
            1,
          monthEn: String(manualHijriMonthEn || '').trim(),
          monthAr: String(manualHijriMonthAr || '').trim(),
          year: y,
        };
      }

      const preview = computeResolvedFromConfig({
        countryCode: code,
        countryName: row.country_name || profile.nameEn,
        authorityName: String(authorityName || row.authority_name || profile.defaultAuthority),
        timezone: String(timezone || row.timezone || profile.timezone),
        mode: effectiveMode,
        adjustmentDays: adj,
        manualDate,
        maghribTransitionEnabled:
          typeof maghribTransitionEnabled === 'boolean'
            ? maghribTransitionEnabled
            : Number(row.maghrib_transition_enabled) === 1,
        autoDate: currentResolved.autoCalculated,
        weekdayAr: currentResolved.weekdayAr,
        sunset24: currentResolved.sunsetTime24,
        maghrib24: currentResolved.maghribTime24,
        baseSource: currentResolved.source === 'manual' ? 'aladhan' : currentResolved.source,
        configVersion: currentResolved.configVersion,
        lastUpdatedAt: currentResolved.lastUpdatedAt,
      });

      res.json({ preview });
    }),
  );

  // Hijri Date Settings (backward-compatible + centralized multi-country + -30..+30)
  app.put(
    '/api/admin/hijri',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;

      try {
        const result = await saveCountryHijriSettings(db, {
          countryCode: req.body?.countryCode,
          mode: req.body?.mode,
          adjustmentDays: req.body?.adjustmentDays,
          manualOverrideEnabled: req.body?.manualOverrideEnabled,
          manualHijriDay: req.body?.manualHijriDay,
          manualHijriMonthNumber: req.body?.manualHijriMonthNumber,
          manualHijriMonthEn: req.body?.manualHijriMonthEn,
          manualHijriMonthAr: req.body?.manualHijriMonthAr,
          manualHijriYear: req.body?.manualHijriYear,
          authorityName: req.body?.authorityName,
          timezone: req.body?.timezone,
          maghribTransitionEnabled: req.body?.maghribTransitionEnabled,
          resetToApi: Boolean(req.body?.resetToApi),
          adminUsername: admin.username,
        });

        await logAdminActivity(
          db,
          admin.username,
          req.body?.resetToApi ? 'reset' : 'update',
          'hijri',
          `${result.resolved.countryCode}: mode=${result.resolved.mode}, adj=${result.resolved.adjustmentDays}, date=${result.resolved.day} ${result.resolved.monthEn} ${result.resolved.year} AH`,
        );

        res.json({ ok: true, resolved: result.resolved, configVersion: result.version });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message || 'Invalid Hijri date configuration' });
      }
    }),
  );

  app.post(
    '/api/admin/hijri/schedules',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;

      const {
        countryCode,
        effectiveGregorianDate,
        endGregorianDate,
        changeType,
        adjustmentDays,
        hijriDay,
        hijriMonthNumber,
        hijriYear,
        note,
      } = req.body || {};

      const code = normalizeCountryCode(countryCode || 'PK');
      const effDate = String(effectiveGregorianDate || '').trim();
      const endDate = String(endGregorianDate || '').trim();
      if (!isValidIsoDate(effDate)) {
        res.status(400).json({ error: 'Valid effective Gregorian date (YYYY-MM-DD) is required.' });
        return;
      }
      if (endDate && (!isValidIsoDate(endDate) || endDate < effDate)) {
        res.status(400).json({ error: 'End date must be on or after the effective date.' });
        return;
      }
      if (!['manual_date', 'adjustment', 'reset_auto'].includes(changeType)) {
        res.status(400).json({ error: 'Invalid scheduled change type.' });
        return;
      }

      const adj = Number(adjustmentDays ?? 0);
      if (changeType === 'adjustment' && (!Number.isInteger(adj) || adj < -30 || adj > 30)) {
        res.status(400).json({ error: 'Adjustment must be an integer between -30 and +30 days.' });
        return;
      }

      let day: number | null = null;
      let monthNum: number | null = null;
      let monthEn: string | null = null;
      let monthAr: string | null = null;
      let year: number | null = null;

      if (changeType === 'manual_date') {
        const d = Number(hijriDay);
        const m = Number(hijriMonthNumber);
        const y = Number(hijriYear);
        if (!Number.isInteger(d) || d < 1 || d > 30) {
          res.status(400).json({ error: 'Scheduled Hijri day must be between 1 and 30.' });
          return;
        }
        if (!Number.isInteger(m) || m < 1 || m > 12) {
          res.status(400).json({ error: 'Please select a valid Hijri month.' });
          return;
        }
        if (!Number.isInteger(y) || y < 1300 || y > 1600) {
          res.status(400).json({ error: 'Scheduled Hijri year must be between 1300 and 1600.' });
          return;
        }
        const mInfo = getHijriMonthByNumber(m);
        day = d;
        monthNum = mInfo.number;
        monthEn = mInfo.en;
        monthAr = mInfo.ar;
        year = y;
      }

      const inserted = await db.run(
        `INSERT INTO hijri_scheduled_changes (
           country_code, effective_gregorian_date, end_gregorian_date, change_type,
           adjustment_days, hijri_day, hijri_month_number, hijri_month_en, hijri_month_ar, hijri_year,
           note, status, created_by
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        code,
        effDate,
        endDate || null,
        changeType,
        changeType === 'adjustment' ? adj : 0,
        day,
        monthNum,
        monthEn,
        monthAr,
        year,
        String(note || '').trim().slice(0, 200),
        admin.username,
      );

      // Immediately execute if effective date is already today or earlier
      await applyDueScheduledChanges(db, code);
      await bumpHijriConfigVersion(db, admin.username);
      await logHijriAudit(db, {
        countryCode: code,
        previousDate: 'Scheduled Rule',
        newDate:
          changeType === 'manual_date'
            ? `${day} ${monthEn} ${year} AH on ${effDate}`
            : changeType === 'adjustment'
              ? `${adj > 0 ? `+${adj}` : adj}d on ${effDate}`
              : `Reset to Auto on ${effDate}`,
        adjustmentApplied: changeType === 'adjustment' ? adj : 0,
        mode: changeType === 'manual_date' ? 'manual' : changeType === 'adjustment' ? 'adjustment' : 'auto',
        changeSource: 'scheduled',
        adminUsername: admin.username,
        details: String(note || `Created schedule #${inserted.lastInsertRowid}`).slice(0, 200),
      });
      await logAdminActivity(db, admin.username, 'create', 'hijri_schedule', `${code} ${changeType} on ${effDate}`);
      res.status(201).json({ ok: true, id: Number(inserted.lastInsertRowid) });
    }),
  );

  app.put(
    '/api/admin/hijri/schedules/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid schedule ID.' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;

      const existing = await db.get<{ id: number; country_code: string }>(
        `SELECT id, country_code FROM hijri_scheduled_changes WHERE id = ?`,
        id,
      );
      if (!existing) {
        res.status(404).json({ error: 'Scheduled change not found.' });
        return;
      }

      const {
        countryCode,
        effectiveGregorianDate,
        endGregorianDate,
        changeType,
        adjustmentDays,
        hijriDay,
        hijriMonthNumber,
        hijriYear,
        note,
      } = req.body || {};

      const code = normalizeCountryCode(countryCode || existing.country_code);
      const effDate = String(effectiveGregorianDate || '').trim();
      const endDate = String(endGregorianDate || '').trim();
      if (!isValidIsoDate(effDate)) {
        res.status(400).json({ error: 'Valid effective Gregorian date (YYYY-MM-DD) is required.' });
        return;
      }
      if (endDate && (!isValidIsoDate(endDate) || endDate < effDate)) {
        res.status(400).json({ error: 'End date must be on or after the effective date.' });
        return;
      }
      if (!['manual_date', 'adjustment', 'reset_auto'].includes(changeType)) {
        res.status(400).json({ error: 'Invalid scheduled change type.' });
        return;
      }
      const adj = Number(adjustmentDays ?? 0);
      if (changeType === 'adjustment' && (!Number.isInteger(adj) || adj < -30 || adj > 30)) {
        res.status(400).json({ error: 'Adjustment must be between -30 and +30 days.' });
        return;
      }

      let day: number | null = null;
      let monthNum: number | null = null;
      let monthEn: string | null = null;
      let monthAr: string | null = null;
      let year: number | null = null;

      if (changeType === 'manual_date') {
        const d = Number(hijriDay);
        const m = Number(hijriMonthNumber);
        const y = Number(hijriYear);
        if (!Number.isInteger(d) || d < 1 || d > 30 || !Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(y) || y < 1300 || y > 1600) {
          res.status(400).json({ error: 'Provide a valid Hijri day (1–30), month (1–12), and year (1300–1600).' });
          return;
        }
        const mInfo = getHijriMonthByNumber(m);
        day = d;
        monthNum = mInfo.number;
        monthEn = mInfo.en;
        monthAr = mInfo.ar;
        year = y;
      }

      await db.run(
        `UPDATE hijri_scheduled_changes SET
           country_code = ?,
           effective_gregorian_date = ?,
           end_gregorian_date = ?,
           change_type = ?,
           adjustment_days = ?,
           hijri_day = ?,
           hijri_month_number = ?,
           hijri_month_en = ?,
           hijri_month_ar = ?,
           hijri_year = ?,
           note = ?,
           status = 'pending',
           updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        code,
        effDate,
        endDate || null,
        changeType,
        changeType === 'adjustment' ? adj : 0,
        day,
        monthNum,
        monthEn,
        monthAr,
        year,
        String(note || '').trim().slice(0, 200),
        id,
      );

      await applyDueScheduledChanges(db, code);
      await bumpHijriConfigVersion(db, admin.username);
      await logAdminActivity(db, admin.username, 'update', 'hijri_schedule', `Edited schedule #${id}`);
      res.json({ ok: true });
    }),
  );

  app.delete(
    '/api/admin/hijri/schedules/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid schedule ID.' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(`DELETE FROM hijri_scheduled_changes WHERE id = ?`, id);
      await bumpHijriConfigVersion(db, admin.username);
      await logAdminActivity(db, admin.username, 'delete', 'hijri_schedule', `Deleted schedule #${id}`);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/hijri/schedules/run',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      const result = await applyDueScheduledChanges(db);
      await logAdminActivity(
        db,
        admin.username,
        'run_scheduler',
        'hijri_schedule',
        `applied=${result.appliedCount}, completed=${result.completedCount}`,
      );
      res.json({ ok: true, ...result });
    }),
  );

  // Prayer Ending & Qaza Settings
  app.put(
    '/api/admin/qaza',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const {
        enabledOnPublic,
        jurisprudencePolicy,
        zuhrEndRule,
        ishaEndRule,
        warningThresholdMinutes,
        manualFajrEnd,
        manualZuhrEnd,
        manualAsrEnd,
        manualMaghribEnd,
        manualIshaEnd,
        authorityVerifiedNote,
      } = req.body || {};

      const policy = jurisprudencePolicy === 'standard' ? 'standard' : 'hanafi';
      const zuhrRule = zuhrEndRule === 'asr_standard' ? 'asr_standard' : 'asr_hanafi';
      const ishaRule = ['subh_sadiq', 'islamic_midnight', 'first_third'].includes(ishaEndRule)
        ? ishaEndRule
        : 'subh_sadiq';
      const warnMin = Number(warningThresholdMinutes ?? 20);
      if (!Number.isInteger(warnMin) || warnMin < 0 || warnMin > 90) {
        res.status(400).json({ error: 'Warning threshold must be between 0 and 90 minutes' });
        return;
      }

      const cleanOverride = (v: unknown, label: string): string | null => {
        if (v === null || v === undefined || String(v).trim() === '') return null;
        const str = String(v).trim();
        if (!isValidTime24(str)) throw new Error(`Invalid ${label} ending time format (HH:MM)`);
        return str;
      };

      try {
        const f = cleanOverride(manualFajrEnd, 'Fajr');
        const z = cleanOverride(manualZuhrEnd, 'Zuhr');
        const a = cleanOverride(manualAsrEnd, 'Asr');
        const m = cleanOverride(manualMaghribEnd, 'Maghrib');
        const i = cleanOverride(manualIshaEnd, 'Isha');

        const db = await getDb();
        if (!ensurePersistentWrite(db, res)) return;
        await db.run(
          `UPDATE qaza_settings SET
             enabled_on_public = ?,
             jurisprudence_policy = ?,
             zuhr_end_rule = ?,
             isha_end_rule = ?,
             warning_threshold_minutes = ?,
             manual_override_fajr_end = ?,
             manual_override_zuhr_end = ?,
             manual_override_asr_end = ?,
             manual_override_maghrib_end = ?,
             manual_override_isha_end = ?,
             authority_verified_note = ?,
             updated_at = CURRENT_TIMESTAMP
           WHERE id = 1`,
          enabledOnPublic ? 1 : 0,
          policy,
          zuhrRule,
          ishaRule,
          warnMin,
          f,
          z,
          a,
          m,
          i,
          String(authorityVerifiedNote || '').trim(),
        );
        await logAdminActivity(db, admin.username, 'update', 'qaza', `policy=${policy}`);
        res.json({ ok: true });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
      }
    }),
  );

  app.post(
    '/api/admin/qaza/reset',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const { prayerName } = req.body || {};
      const colMap: Record<string, string> = {
        fajr: 'manual_override_fajr_end',
        zuhr: 'manual_override_zuhr_end',
        asr: 'manual_override_asr_end',
        maghrib: 'manual_override_maghrib_end',
        isha: 'manual_override_isha_end',
      };
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;

      if (prayerName && colMap[prayerName]) {
        await db.run(
          `UPDATE qaza_settings SET ${colMap[prayerName]} = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = 1`,
        );
      } else {
        await db.run(
          `UPDATE qaza_settings SET
             manual_override_fajr_end = NULL,
             manual_override_zuhr_end = NULL,
             manual_override_asr_end = NULL,
             manual_override_maghrib_end = NULL,
             manual_override_isha_end = NULL,
             updated_at = CURRENT_TIMESTAMP
           WHERE id = 1`,
        );
      }
      await fetchAndCacheKarachiDailyData(db, true);
      res.json({ ok: true });
    }),
  );

  // Eid Prayer Settings
  app.put(
    '/api/admin/eid',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const { isActive, eidType, prayerDate, prayerTime, noteEn, noteUr } = req.body || {};
      if (eidType !== 'fitr' && eidType !== 'adha') {
        res.status(400).json({ error: 'Invalid Eid type' });
        return;
      }
      const cleanTime = prayerTime ? String(prayerTime).trim() : '';
      if (isActive && cleanTime && !isValidTime24(cleanTime)) {
        res.status(400).json({ error: 'Eid prayer time must be HH:MM (24h)' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `UPDATE eid_prayer SET
           is_active = ?,
           eid_type = ?,
           prayer_date = ?,
           prayer_time = ?,
           note_en = ?,
           note_ur = ?,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = 1`,
        isActive ? 1 : 0,
        eidType,
        String(prayerDate || ''),
        cleanTime,
        String(noteEn || ''),
        String(noteUr || ''),
      );
      await logAdminActivity(
        db,
        admin.username,
        'update',
        'eid',
        `active=${Boolean(isActive)}, type=${eidType}`,
      );
      res.json({ ok: true });
    }),
  );

  // Announcements & Notification Dispatch
  app.post(
    '/api/admin/announcements',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const {
        titleEn,
        titleUr,
        bodyEn,
        bodyUr,
        category,
        priority,
        startTime,
        imageUrl,
        isPublished,
        startDate,
        expiryDate,
        sendPush,
      } = req.body || {};
      if (!titleEn || !bodyEn) {
        res.status(400).json({ error: 'Announcement title and body are required' });
        return;
      }
      const cleanImg = String(imageUrl || '').trim();
      if (!isSafeHttpUrl(cleanImg)) {
        res.status(400).json({ error: 'Image URL must be a valid http(s) URL or relative path.' });
        return;
      }
      const { base, extended } = mapExtendedCategory(String(category || 'general'));
      const prio = ['normal', 'high', 'emergency'].includes(String(priority))
        ? String(priority)
        : extended === 'emergency'
          ? 'emergency'
          : 'normal';
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      const result = await db.run(
        `INSERT INTO announcements (title_en, title_ur, body_en, body_ur, category, extended_category, priority, start_time, image_url, is_published, start_date, expiry_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        String(titleEn).trim(),
        String(titleUr || '').trim(),
        String(bodyEn).trim(),
        String(bodyUr || '').trim(),
        base,
        extended,
        prio,
        String(startTime || '').trim().slice(0, 20),
        cleanImg.slice(0, 500),
        isPublished ? 1 : 0,
        startDate ? String(startDate) : null,
        expiryDate ? String(expiryDate) : null,
      );

      if (isPublished && sendPush) {
        await db.run(
          `INSERT INTO notification_dispatches (announcement_id, title, body) VALUES (?, ?, ?)`,
          Number(result.lastInsertRowid),
          String(titleEn).trim(),
          String(bodyEn).trim(),
        );
      }
      await logAdminActivity(db, admin.username, 'create', 'announcements', String(titleEn).trim());

      res.json({ ok: true, id: Number(result.lastInsertRowid) });
    }),
  );

  app.put(
    '/api/admin/announcements/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const id = Number(req.params.id);
      const {
        titleEn,
        titleUr,
        bodyEn,
        bodyUr,
        category,
        priority,
        startTime,
        imageUrl,
        isPublished,
        startDate,
        expiryDate,
        sendPush,
      } = req.body || {};
      if (!Number.isInteger(id) || !titleEn || !bodyEn) {
        res.status(400).json({ error: 'Valid announcement ID, title, and body are required' });
        return;
      }
      const cleanImg = String(imageUrl || '').trim();
      if (!isSafeHttpUrl(cleanImg)) {
        res.status(400).json({ error: 'Image URL must be a valid http(s) URL or relative path.' });
        return;
      }
      const { base, extended } = mapExtendedCategory(String(category || 'general'));
      const prio = ['normal', 'high', 'emergency'].includes(String(priority))
        ? String(priority)
        : extended === 'emergency'
          ? 'emergency'
          : 'normal';
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;

      await db.run(
        `UPDATE announcements SET
           title_en = ?,
           title_ur = ?,
           body_en = ?,
           body_ur = ?,
           category = ?,
           extended_category = ?,
           priority = ?,
           start_time = ?,
           image_url = ?,
           is_published = ?,
           start_date = ?,
           expiry_date = ?,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        String(titleEn).trim(),
        String(titleUr || '').trim(),
        String(bodyEn).trim(),
        String(bodyUr || '').trim(),
        base,
        extended,
        prio,
        String(startTime || '').trim().slice(0, 20),
        cleanImg.slice(0, 500),
        isPublished ? 1 : 0,
        startDate ? String(startDate) : null,
        expiryDate ? String(expiryDate) : null,
        id,
      );
      await logAdminActivity(db, admin.username, 'update', 'announcements', String(titleEn).trim());

      if (isPublished && sendPush) {
        await db.run(
          `INSERT INTO notification_dispatches (announcement_id, title, body) VALUES (?, ?, ?)`,
          id,
          String(titleEn).trim(),
          String(bodyEn).trim(),
        );
      }

      res.json({ ok: true });
    }),
  );

  app.delete(
    '/api/admin/announcements/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid announcement ID' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(`DELETE FROM announcements WHERE id = ?`, id);
      await logAdminActivity(db, admin.username, 'delete', 'announcements', `#${id}`);
      res.json({ ok: true });
    }),
  );

  // ---------------------------------------------------------------------------
  // RAMADAN SETTINGS & 30-DAY CALENDAR
  // ---------------------------------------------------------------------------

  app.get(
    '/api/admin/ramadan',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await getDb();
      const settings = await db.get(`SELECT * FROM ramadan_settings WHERE id = 1`);
      const calendar = await db.all(`SELECT * FROM ramadan_calendar ORDER BY day_number ASC`);
      res.json({ settings, calendar });
    }),
  );

  app.put(
    '/api/admin/ramadan',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const b = req.body || {};
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `UPDATE ramadan_settings SET
           is_enabled = ?,
           year_hijri = ?,
           taraweeh_time = ?,
           taraweeh_note_en = ?,
           taraweeh_note_ur = ?,
           khatam_date = ?,
           khatam_note_en = ?,
           khatam_note_ur = ?,
           laylat_qadr_note_en = ?,
           laylat_qadr_note_ur = ?,
           eid_note_en = ?,
           eid_note_ur = ?,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = 1`,
        b.isEnabled ? 1 : 0,
        Number(b.yearHijri) || 1447,
        String(b.taraweehTime || '').trim(),
        String(b.taraweehNoteEn || '').trim(),
        String(b.taraweehNoteUr || '').trim(),
        String(b.khatamDate || '').trim(),
        String(b.khatamNoteEn || '').trim(),
        String(b.khatamNoteUr || '').trim(),
        String(b.laylatQadrNoteEn || '').trim(),
        String(b.laylatQadrNoteUr || '').trim(),
        String(b.eidNoteEn || '').trim(),
        String(b.eidNoteUr || '').trim(),
      );
      await logAdminActivity(db, admin.username, 'update', 'ramadan', `enabled=${b.isEnabled ? 'yes' : 'no'}`);
      res.json({ ok: true });
    }),
  );

  app.put(
    '/api/admin/ramadan/calendar',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const days = Array.isArray(req.body?.days) ? req.body.days : [];
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      try {
        await db.transaction(async (tx) => {
          for (const row of days) {
            const dayNum = Number(row.dayNumber ?? row.day_number);
            if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 30) continue;
            await tx.run(
              `INSERT INTO ramadan_calendar (day_number, gregorian_date, sehri_end, iftar_time, note_en, note_ur)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(day_number) DO UPDATE SET
                 gregorian_date = excluded.gregorian_date,
                 sehri_end = excluded.sehri_end,
                 iftar_time = excluded.iftar_time,
                 note_en = excluded.note_en,
                 note_ur = excluded.note_ur`,
              dayNum,
              String(row.gregorianDate ?? row.gregorian_date ?? '').trim(),
              String(row.sehriEnd ?? row.sehri_end ?? '').trim(),
              String(row.iftarTime ?? row.iftar_time ?? '').trim(),
              String(row.noteEn ?? row.note_en ?? '').trim(),
              String(row.noteUr ?? row.note_ur ?? '').trim(),
            );
          }
        });
      } catch (err) {
        res.status(400).json({ error: (err as Error).message });
        return;
      }
      await logAdminActivity(db, admin.username, 'update', 'ramadan_calendar', `${days.length} rows`);
      res.json({ ok: true });
    }),
  );

  // ---------------------------------------------------------------------------
  // MOSQUE INFO, EVENTS, CONTACT MESSAGES, AUDIT LOG, BACKUP/RESTORE
  // ---------------------------------------------------------------------------

  app.get(
    '/api/admin/mosque-info',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await getDb();
      const info = await db.get(`SELECT * FROM mosque_info WHERE id = 1`);
      const events = await db.all(`SELECT * FROM mosque_events ORDER BY event_date ASC, id DESC`);
      res.json({ info, events });
    }),
  );

  app.put(
    '/api/admin/mosque-info',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const b = req.body || {};
      const mapsUrl = String(b.mapsUrl || '').trim();
      if (!isSafeHttpUrl(mapsUrl)) {
        res.status(400).json({ error: 'Maps URL must start with http:// or https://' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(
        `UPDATE mosque_info SET
           about_en = ?, about_ur = ?, history_en = ?, history_ur = ?,
           address = ?, phone = ?, whatsapp = ?, email = ?, maps_url = ?,
           imam_name = ?, imam_bio_en = ?, imam_bio_ur = ?,
           facilities_en = ?, facilities_ur = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = 1`,
        String(b.aboutEn || '').trim(),
        String(b.aboutUr || '').trim(),
        String(b.historyEn || '').trim(),
        String(b.historyUr || '').trim(),
        String(b.address || '').trim(),
        String(b.phone || '').trim(),
        String(b.whatsapp || '').trim(),
        String(b.email || '').trim(),
        mapsUrl,
        String(b.imamName || '').trim(),
        String(b.imamBioEn || '').trim(),
        String(b.imamBioUr || '').trim(),
        String(b.facilitiesEn || '').trim(),
        String(b.facilitiesUr || '').trim(),
      );
      await logAdminActivity(db, admin.username, 'update', 'mosque_info', 'Updated mosque profile');
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/events',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const b = req.body || {};
      if (!String(b.titleEn || '').trim()) {
        res.status(400).json({ error: 'Event title is required.' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      const result = await db.run(
        `INSERT INTO mosque_events (
           title_en, title_ur, description_en, description_ur, category,
           event_date, start_time, end_time, location_note, is_published
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        String(b.titleEn).trim(),
        String(b.titleUr || '').trim(),
        String(b.descriptionEn || '').trim(),
        String(b.descriptionUr || '').trim(),
        String(b.category || 'program').trim(),
        String(b.eventDate || '').trim(),
        String(b.startTime || '').trim(),
        String(b.endTime || '').trim(),
        String(b.locationNote || '').trim(),
        b.isPublished === false ? 0 : 1,
      );
      await logAdminActivity(db, admin.username, 'create', 'events', String(b.titleEn).trim());
      res.json({ ok: true, id: Number(result.lastInsertRowid) });
    }),
  );

  app.delete(
    '/api/admin/events/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid event ID' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(`DELETE FROM mosque_events WHERE id = ?`, id);
      await logAdminActivity(db, admin.username, 'delete', 'events', `#${id}`);
      res.json({ ok: true });
    }),
  );

  app.get(
    '/api/admin/contact-messages',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await getDb();
      const messages = await db.all(`SELECT * FROM contact_messages ORDER BY id DESC LIMIT 100`);
      res.json({ messages });
    }),
  );

  app.put(
    '/api/admin/contact-messages/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid message ID' });
        return;
      }
      const status = ['unread', 'read', 'archived'].includes(String(req.body?.status))
        ? String(req.body.status)
        : 'read';
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(`UPDATE contact_messages SET status = ? WHERE id = ?`, status, id);
      res.json({ ok: true });
    }),
  );

  app.delete(
    '/api/admin/contact-messages/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const admin = (req as express.Request & { admin: { username: string } }).admin;
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: 'Invalid message ID' });
        return;
      }
      const db = await getDb();
      if (!ensurePersistentWrite(db, res)) return;
      await db.run(`DELETE FROM contact_messages WHERE id = ?`, id);
      await logAdminActivity(db, admin.username, 'delete', 'contact_messages', `#${id}`);
      res.json({ ok: true });
    }),
  );

  app.get(
    '/api/admin/activity',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await getDb();
      const logs = await db.all(`SELECT * FROM admin_audit_log ORDER BY id DESC LIMIT 100`);
      res.json({ logs });
    }),
  );

  app.get(
    '/api/admin/export',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const db = await getDb();
      const backup = {
        exportedAt: new Date().toISOString(),
        version: 1,
        mosque_settings: await db.get(`SELECT * FROM mosque_settings WHERE id = 1`),
        prayer_schedule: await db.all(
          `SELECT * FROM prayer_schedule ORDER BY month ASC, day ASC`,
        ),
        prayer_schedule_backups: await db.all(
          `SELECT id, label, reason, created_by, row_count, created_at FROM prayer_schedule_backups ORDER BY id DESC`,
        ),
        prayer_schedule_history: await db.all(
          `SELECT * FROM prayer_schedule_history ORDER BY id DESC LIMIT 200`,
        ),
        prayer_overrides: await db.all(`SELECT * FROM prayer_overrides`),
        hijri_date_settings: await db.get(`SELECT * FROM hijri_date_settings WHERE id = 1`),
        hijri_country_settings: await db.all(`SELECT * FROM hijri_country_settings`),
        hijri_scheduled_changes: await db.all(`SELECT * FROM hijri_scheduled_changes ORDER BY id ASC`),
        hijri_date_audit_log: await db.all(`SELECT * FROM hijri_date_audit_log ORDER BY id DESC LIMIT 200`),
        qaza_settings: await db.get(`SELECT * FROM qaza_settings WHERE id = 1`),
        eid_prayer: await db.get(`SELECT * FROM eid_prayer WHERE id = 1`),
        announcements: await db.all(`SELECT * FROM announcements ORDER BY id ASC`),
        ramadan_settings: await db.get(`SELECT * FROM ramadan_settings WHERE id = 1`),
        ramadan_calendar: await db.all(`SELECT * FROM ramadan_calendar ORDER BY day_number ASC`),
        mosque_info: await db.get(`SELECT * FROM mosque_info WHERE id = 1`),
        mosque_events: await db.all(`SELECT * FROM mosque_events ORDER BY id ASC`),
      };
      res.setHeader('Content-Disposition', 'attachment; filename="masjid-e-bilal-backup.json"');
      res.json(backup);
    }),
  );

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    res.status(500).json({ error: err?.message || 'Internal server error' });
  });

  return app;
}
