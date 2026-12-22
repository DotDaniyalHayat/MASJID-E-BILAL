import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync as NodeDatabaseSync } from 'node:sqlite';
import type { Pool as PgPool, PoolClient as PgPoolClient } from 'pg';
import { OFFICIAL_SCHEDULE_VERSION, PDF_ANNUAL_SCHEDULE } from './pdfSchedule.ts';
import {
  DEFAULT_ISLAMIC_DATE_CONFIG,
  SUPPORTED_COUNTRIES,
} from '../src/config/islamic-date-config.ts';

type DatabaseSync = NodeDatabaseSync;

export const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION,
);

const DATA_DIR = IS_SERVERLESS
  ? path.join('/tmp', 'masjid-bilal-data')
  : path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'masjid_bilal.db');

export interface DbRunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface DbClient {
  dialect: 'postgres' | 'sqlite';
  isPersistent: boolean;
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<DbRunResult>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T>;
}

const SERIAL_ID_TABLES = new Set([
  'prayer_schedule',
  'prayer_schedule_backups',
  'prayer_schedule_history',
  'announcements',
  'admin_users',
  'notification_subscriptions',
  'notification_dispatches',
  'mosque_events',
  'contact_messages',
  'admin_audit_log',
  'hijri_scheduled_changes',
  'hijri_date_audit_log',
]);

declare global {
  var __masjidPgPool: PgPool | undefined;
  var __masjidDbClient: DbClient | undefined;
  var __masjidDbInitPromise: Promise<DbClient> | undefined;
}

export function getPostgresConnectionString(): string {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.POSTGRES_URL_NON_POOLING,
    process.env.SUPABASE_DB_URL,
  ];
  for (const candidate of candidates) {
    const trimmed = String(candidate || '').trim();
    if (trimmed && /^postgres(ql)?:\/\//i.test(trimmed)) {
      return trimmed;
    }
  }
  return '';
}

export function getStorageStatus(): {
  dialect: 'postgres' | 'sqlite';
  persistent: boolean;
  serverless: boolean;
  reason: string;
} {
  const pgUrl = getPostgresConnectionString();
  if (pgUrl) {
    return {
      dialect: 'postgres',
      persistent: true,
      serverless: IS_SERVERLESS,
      reason: 'Connected to persistent PostgreSQL database',
    };
  }
  if (!IS_SERVERLESS) {
    return {
      dialect: 'sqlite',
      persistent: true,
      serverless: false,
      reason: 'Using persistent local SQLite database file',
    };
  }
  return {
    dialect: 'sqlite',
    persistent: false,
    serverless: true,
    reason: 'Running on ephemeral serverless /tmp storage (DATABASE_URL not configured)',
  };
}

export function getEnvAdminConfig(): {
  username: string;
  email: string;
  password: string;
  hasConfiguredPassword: boolean;
} {
  const username = (process.env.ADMIN_INITIAL_USERNAME || '').trim();
  const email = (process.env.ADMIN_INITIAL_EMAIL || process.env.ADMIN_EMAIL || '').trim();
  const rawPassword = process.env.ADMIN_INITIAL_PASSWORD || process.env.ADMIN_PASSWORD || '';
  const hasConfiguredPassword = Boolean(
    rawPassword &&
      rawPassword !== 'ChangeMeInAdminPanel!' &&
      rawPassword !== 'MY_ADMIN_PASSWORD',
  );
  return {
    username,
    email,
    password: hasConfiguredPassword ? rawPassword : '',
    hasConfiguredPassword,
  };
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return { hash: derived, salt: usedSalt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  if (!storedHash || !salt) return false;
  try {
    const { hash } = hashPassword(password, salt);
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Converts SQLite-style `?` placeholders outside `'...'` string literals
 * to PostgreSQL `$1, $2, ...` positional parameters.
 */
function toPgPlaceholders(sql: string): string {
  let out = '';
  let idx = 1;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }
    if (!inSingleQuote && ch === '?') {
      out += `$${idx++}`;
      continue;
    }
    out += ch;
  }
  return out;
}

function withPgReturningId(sql: string): string {
  if (/\bRETURNING\b/i.test(sql)) return sql;
  const match = /^\s*INSERT\s+INTO\s+([a-z_]+)/i.exec(sql);
  if (match && SERIAL_ID_TABLES.has(match[1].toLowerCase())) {
    return `${sql.trim().replace(/;+$/, '')} RETURNING id`;
  }
  return sql;
}

function wrapPgQueryable(
  queryable: PgPool | PgPoolClient,
  isTransactionClient = false,
): DbClient {
  const client: DbClient = {
    dialect: 'postgres',
    isPersistent: true,
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const res = await queryable.query(toPgPlaceholders(sql), params);
      return (res.rows[0] as T | undefined) ?? undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const res = await queryable.query(toPgPlaceholders(sql), params);
      return res.rows as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<DbRunResult> {
      const preparedSql = withPgReturningId(toPgPlaceholders(sql));
      const res = await queryable.query(preparedSql, params);
      const insertedId =
        res.rows.length > 0 && res.rows[0] && typeof res.rows[0].id !== 'undefined'
          ? Number(res.rows[0].id)
          : 0;
      return {
        changes: res.rowCount ?? 0,
        lastInsertRowid: insertedId,
      };
    },
    async exec(sql: string): Promise<void> {
      await queryable.query(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      if (isTransactionClient) {
        return fn(client);
      }
      const pool = queryable as PgPool;
      const pgClient = await pool.connect();
      const txClient = wrapPgQueryable(pgClient, true);
      try {
        await pgClient.query('BEGIN');
        const result = await fn(txClient);
        await pgClient.query('COMMIT');
        return result;
      } catch (err) {
        await pgClient.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        pgClient.release();
      }
    },
  };
  return client;
}

function wrapSqliteDb(db: DatabaseSync, isPersistent: boolean, inTx = false): DbClient {
  const client: DbClient = {
    dialect: 'sqlite',
    isPersistent,
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const row = db.prepare(sql).get(...(params as Array<string | number | null | Uint8Array>));
      return (row as T | undefined) ?? undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      return db.prepare(sql).all(...(params as Array<string | number | null | Uint8Array>)) as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<DbRunResult> {
      const res = db.prepare(sql).run(...(params as Array<string | number | null | Uint8Array>));
      return {
        changes: Number(res.changes ?? 0),
        lastInsertRowid: Number(res.lastInsertRowid ?? 0),
      };
    },
    async exec(sql: string): Promise<void> {
      db.exec(sql);
    },
    async transaction<T>(fn: (tx: DbClient) => Promise<T>): Promise<T> {
      if (inTx) {
        return fn(client);
      }
      db.exec('BEGIN');
      const txClient = wrapSqliteDb(db, isPersistent, true);
      try {
        const result = await fn(txClient);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
  return client;
}

async function initPostgresSchemaAndSeed(db: DbClient): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS mosque_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      mosque_name_en TEXT NOT NULL DEFAULT 'MASJID-E-BILAL',
      mosque_name_ar TEXT NOT NULL DEFAULT 'مسجدِ بلال',
      zuhr_fixed_time TEXT NOT NULL DEFAULT '13:30',
      jumuah_bayan_time TEXT NOT NULL DEFAULT '12:30',
      jumuah_khutbah_time TEXT NOT NULL DEFAULT '13:15',
      jumuah_time TEXT NOT NULL DEFAULT '13:30',
      jumuah_show_all_week INTEGER NOT NULL DEFAULT 1,
      jumuah_note_en TEXT NOT NULL DEFAULT '',
      jumuah_note_ur TEXT NOT NULL DEFAULT '',
      maghrib_auto_enabled INTEGER NOT NULL DEFAULT 1,
      maghrib_offset_minutes INTEGER NOT NULL DEFAULT 0,
      maghrib_manual_override TEXT,
      karachi_city TEXT NOT NULL DEFAULT 'Karachi',
      karachi_country TEXT NOT NULL DEFAULT 'Pakistan',
      karachi_lat DOUBLE PRECISION NOT NULL DEFAULT 24.8607,
      karachi_lng DOUBLE PRECISION NOT NULL DEFAULT 67.0011,
      calculation_method INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS prayer_schedule (
      id SERIAL PRIMARY KEY,
      month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 31),
      fajr TEXT,
      asr TEXT,
      isha TEXT,
      is_default_pdf INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(month, day)
    );

    CREATE TABLE IF NOT EXISTS prayer_schedule_backups (
      id SERIAL PRIMARY KEY,
      label TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT 'manual',
      created_by TEXT NOT NULL DEFAULT 'admin',
      row_count INTEGER NOT NULL DEFAULT 0,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS prayer_schedule_history (
      id SERIAL PRIMARY KEY,
      admin_username TEXT NOT NULL DEFAULT 'admin',
      action TEXT NOT NULL,
      effective_date TEXT NOT NULL DEFAULT '',
      month INTEGER,
      day INTEGER,
      prayer TEXT NOT NULL DEFAULT 'schedule',
      old_value TEXT,
      new_value TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS app_metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS prayer_overrides (
      prayer_name TEXT PRIMARY KEY CHECK (prayer_name IN ('fajr', 'zuhr', 'asr', 'maghrib', 'isha')),
      override_time TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS daily_maghrib_times (
      karachi_date TEXT PRIMARY KEY,
      sunset_time TEXT NOT NULL,
      maghrib_api_time TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'aladhan',
      fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS hijri_date_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      adjustment_days INTEGER NOT NULL DEFAULT 0 CHECK (adjustment_days BETWEEN -30 AND 30),
      manual_override_enabled INTEGER NOT NULL DEFAULT 0,
      manual_hijri_day INTEGER,
      manual_hijri_month_en TEXT,
      manual_hijri_month_ar TEXT,
      manual_hijri_year INTEGER,
      cached_karachi_date TEXT,
      cached_hijri_day INTEGER,
      cached_hijri_month_number INTEGER,
      cached_hijri_month_en TEXT,
      cached_hijri_month_ar TEXT,
      cached_hijri_year INTEGER,
      cached_weekday_ar TEXT,
      mode TEXT NOT NULL DEFAULT 'auto',
      country_code TEXT NOT NULL DEFAULT 'PK',
      authority_name TEXT NOT NULL DEFAULT 'Central Ruet-e-Hilal Committee Pakistan',
      timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
      maghrib_transition_enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      last_sync_at TEXT,
      config_version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS hijri_country_settings (
      country_code TEXT PRIMARY KEY,
      country_name TEXT NOT NULL,
      timezone TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      aladhan_country TEXT NOT NULL DEFAULT '',
      calculation_method INTEGER NOT NULL DEFAULT 1,
      authority_name TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'auto',
      adjustment_days INTEGER NOT NULL DEFAULT 0 CHECK (adjustment_days BETWEEN -30 AND 30),
      manual_hijri_day INTEGER,
      manual_hijri_month_number INTEGER,
      manual_hijri_month_en TEXT,
      manual_hijri_month_ar TEXT,
      manual_hijri_year INTEGER,
      maghrib_transition_enabled INTEGER NOT NULL DEFAULT 1,
      cached_gregorian_date TEXT,
      cached_sunset_time TEXT,
      cached_maghrib_time TEXT,
      cached_hijri_day INTEGER,
      cached_hijri_month_number INTEGER,
      cached_hijri_month_en TEXT,
      cached_hijri_month_ar TEXT,
      cached_hijri_year INTEGER,
      cached_weekday_ar TEXT,
      updated_by TEXT NOT NULL DEFAULT '',
      last_sync_at TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS hijri_scheduled_changes (
      id SERIAL PRIMARY KEY,
      country_code TEXT NOT NULL DEFAULT 'PK',
      effective_gregorian_date TEXT NOT NULL,
      end_gregorian_date TEXT,
      change_type TEXT NOT NULL CHECK (change_type IN ('manual_date', 'adjustment', 'reset_auto')),
      adjustment_days INTEGER NOT NULL DEFAULT 0 CHECK (adjustment_days BETWEEN -30 AND 30),
      hijri_day INTEGER,
      hijri_month_number INTEGER,
      hijri_month_en TEXT,
      hijri_month_ar TEXT,
      hijri_year INTEGER,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'completed', 'cancelled')),
      created_by TEXT NOT NULL DEFAULT 'admin',
      applied_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS hijri_date_audit_log (
      id SERIAL PRIMARY KEY,
      country_code TEXT NOT NULL DEFAULT 'PK',
      previous_date TEXT NOT NULL DEFAULT '',
      new_date TEXT NOT NULL DEFAULT '',
      adjustment_applied INTEGER NOT NULL DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'auto',
      change_source TEXT NOT NULL DEFAULT 'manual',
      admin_username TEXT NOT NULL DEFAULT 'admin',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id SERIAL PRIMARY KEY,
      title_en TEXT NOT NULL,
      title_ur TEXT NOT NULL DEFAULT '',
      body_en TEXT NOT NULL,
      body_ur TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('important', 'timing', 'jumuah', 'eid', 'general')),
      priority TEXT NOT NULL DEFAULT 'normal',
      start_time TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      extended_category TEXT NOT NULL DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      start_date TEXT,
      expiry_date TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS eid_prayer (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_active INTEGER NOT NULL DEFAULT 0,
      eid_type TEXT NOT NULL DEFAULT 'fitr' CHECK (eid_type IN ('fitr', 'adha')),
      prayer_date TEXT NOT NULL DEFAULT '',
      prayer_time TEXT NOT NULL DEFAULT '',
      note_en TEXT NOT NULL DEFAULT '',
      note_ur TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'administrator',
      is_default_seeded INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at BIGINT NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notification_subscriptions (
      id SERIAL PRIMARY KEY,
      endpoint_or_token TEXT NOT NULL UNIQUE,
      device_label TEXT NOT NULL DEFAULT 'Web Browser',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notification_dispatches (
      id SERIAL PRIMARY KEY,
      announcement_id INTEGER,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS daily_astronomical_times (
      karachi_date TEXT PRIMARY KEY,
      fajr_start TEXT NOT NULL,
      sunrise TEXT NOT NULL,
      dhuhr_start TEXT NOT NULL,
      asr_hanafi TEXT NOT NULL,
      asr_standard TEXT NOT NULL,
      sunset TEXT NOT NULL,
      maghrib_start TEXT NOT NULL,
      isha_start TEXT NOT NULL,
      midnight TEXT NOT NULL,
      first_third TEXT NOT NULL,
      next_fajr_start TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'aladhan',
      fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS qaza_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled_on_public INTEGER NOT NULL DEFAULT 1,
      jurisprudence_policy TEXT NOT NULL DEFAULT 'hanafi' CHECK (jurisprudence_policy IN ('hanafi', 'standard')),
      zuhr_end_rule TEXT NOT NULL DEFAULT 'asr_hanafi' CHECK (zuhr_end_rule IN ('asr_hanafi', 'asr_standard')),
      maghrib_end_rule TEXT NOT NULL DEFAULT 'isha_start' CHECK (maghrib_end_rule IN ('isha_start')),
      isha_end_rule TEXT NOT NULL DEFAULT 'subh_sadiq' CHECK (isha_end_rule IN ('subh_sadiq', 'islamic_midnight', 'first_third')),
      warning_threshold_minutes INTEGER NOT NULL DEFAULT 20,
      manual_override_fajr_end TEXT,
      manual_override_zuhr_end TEXT,
      manual_override_asr_end TEXT,
      manual_override_maghrib_end TEXT,
      manual_override_isha_end TEXT,
      authority_verified_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ramadan_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_enabled INTEGER NOT NULL DEFAULT 0,
      year_hijri INTEGER NOT NULL DEFAULT 1447,
      taraweeh_time TEXT NOT NULL DEFAULT '',
      taraweeh_note_en TEXT NOT NULL DEFAULT '',
      taraweeh_note_ur TEXT NOT NULL DEFAULT '',
      khatam_date TEXT NOT NULL DEFAULT '',
      khatam_note_en TEXT NOT NULL DEFAULT '',
      khatam_note_ur TEXT NOT NULL DEFAULT '',
      laylat_qadr_note_en TEXT NOT NULL DEFAULT '',
      laylat_qadr_note_ur TEXT NOT NULL DEFAULT '',
      eid_note_en TEXT NOT NULL DEFAULT '',
      eid_note_ur TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ramadan_calendar (
      day_number INTEGER PRIMARY KEY CHECK (day_number BETWEEN 1 AND 30),
      gregorian_date TEXT NOT NULL DEFAULT '',
      sehri_end TEXT NOT NULL DEFAULT '',
      iftar_time TEXT NOT NULL DEFAULT '',
      note_en TEXT NOT NULL DEFAULT '',
      note_ur TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS mosque_info (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      about_en TEXT NOT NULL DEFAULT '',
      about_ur TEXT NOT NULL DEFAULT '',
      history_en TEXT NOT NULL DEFAULT '',
      history_ur TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      maps_url TEXT NOT NULL DEFAULT '',
      imam_name TEXT NOT NULL DEFAULT '',
      imam_bio_en TEXT NOT NULL DEFAULT '',
      imam_bio_ur TEXT NOT NULL DEFAULT '',
      facilities_en TEXT NOT NULL DEFAULT '',
      facilities_ur TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS mosque_events (
      id SERIAL PRIMARY KEY,
      title_en TEXT NOT NULL,
      title_ur TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      description_ur TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'program',
      event_date TEXT NOT NULL DEFAULT '',
      start_time TEXT NOT NULL DEFAULT '',
      end_time TEXT NOT NULL DEFAULT '',
      location_note TEXT NOT NULL DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id SERIAL PRIMARY KEY,
      sender_name TEXT NOT NULL,
      sender_email TEXT NOT NULL DEFAULT '',
      sender_phone TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'archived')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id SERIAL PRIMARY KEY,
      admin_username TEXT NOT NULL,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
    ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS is_default_seeded INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE announcements ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal';
    ALTER TABLE announcements ADD COLUMN IF NOT EXISTS start_time TEXT NOT NULL DEFAULT '';
    ALTER TABLE announcements ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE announcements ADD COLUMN IF NOT EXISTS extended_category TEXT NOT NULL DEFAULT '';
    ALTER TABLE hijri_date_settings ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'auto';
    ALTER TABLE hijri_date_settings ADD COLUMN IF NOT EXISTS country_code TEXT NOT NULL DEFAULT 'PK';
    ALTER TABLE hijri_date_settings ADD COLUMN IF NOT EXISTS authority_name TEXT NOT NULL DEFAULT 'Central Ruet-e-Hilal Committee Pakistan';
    ALTER TABLE hijri_date_settings ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Karachi';
    ALTER TABLE hijri_date_settings ADD COLUMN IF NOT EXISTS maghrib_transition_enabled INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE hijri_date_settings ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE hijri_date_settings ADD COLUMN IF NOT EXISTS last_sync_at TEXT;
    ALTER TABLE hijri_date_settings ADD COLUMN IF NOT EXISTS config_version INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE hijri_date_settings DROP CONSTRAINT IF EXISTS hijri_date_settings_adjustment_days_check;
    ALTER TABLE hijri_date_settings ADD CONSTRAINT hijri_date_settings_adjustment_days_check CHECK (adjustment_days BETWEEN -30 AND 30);
  `);

  await seedInitialData(db);
}

async function initSqliteSchemaAndSeed(sqliteDb: DatabaseSync, isPersistent: boolean): Promise<DbClient> {
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA foreign_keys = ON;');

  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS mosque_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      mosque_name_en TEXT NOT NULL DEFAULT 'MASJID-E-BILAL',
      mosque_name_ar TEXT NOT NULL DEFAULT 'مسجدِ بلال',
      zuhr_fixed_time TEXT NOT NULL DEFAULT '13:30',
      jumuah_bayan_time TEXT NOT NULL DEFAULT '12:30',
      jumuah_khutbah_time TEXT NOT NULL DEFAULT '13:15',
      jumuah_time TEXT NOT NULL DEFAULT '13:30',
      jumuah_show_all_week INTEGER NOT NULL DEFAULT 1,
      jumuah_note_en TEXT NOT NULL DEFAULT '',
      jumuah_note_ur TEXT NOT NULL DEFAULT '',
      maghrib_auto_enabled INTEGER NOT NULL DEFAULT 1,
      maghrib_offset_minutes INTEGER NOT NULL DEFAULT 0,
      maghrib_manual_override TEXT,
      karachi_city TEXT NOT NULL DEFAULT 'Karachi',
      karachi_country TEXT NOT NULL DEFAULT 'Pakistan',
      karachi_lat REAL NOT NULL DEFAULT 24.8607,
      karachi_lng REAL NOT NULL DEFAULT 67.0011,
      calculation_method INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS prayer_schedule (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      day INTEGER NOT NULL CHECK (day BETWEEN 1 AND 31),
      fajr TEXT,
      asr TEXT,
      isha TEXT,
      is_default_pdf INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(month, day)
    );

    CREATE TABLE IF NOT EXISTS prayer_schedule_backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT 'manual',
      created_by TEXT NOT NULL DEFAULT 'admin',
      row_count INTEGER NOT NULL DEFAULT 0,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS prayer_schedule_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_username TEXT NOT NULL DEFAULT 'admin',
      action TEXT NOT NULL,
      effective_date TEXT NOT NULL DEFAULT '',
      month INTEGER,
      day INTEGER,
      prayer TEXT NOT NULL DEFAULT 'schedule',
      old_value TEXT,
      new_value TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS prayer_overrides (
      prayer_name TEXT PRIMARY KEY CHECK (prayer_name IN ('fajr', 'zuhr', 'asr', 'maghrib', 'isha')),
      override_time TEXT,
      is_active INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS daily_maghrib_times (
      karachi_date TEXT PRIMARY KEY,
      sunset_time TEXT NOT NULL,
      maghrib_api_time TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'aladhan',
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hijri_date_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      adjustment_days INTEGER NOT NULL DEFAULT 0 CHECK (adjustment_days BETWEEN -30 AND 30),
      manual_override_enabled INTEGER NOT NULL DEFAULT 0,
      manual_hijri_day INTEGER,
      manual_hijri_month_en TEXT,
      manual_hijri_month_ar TEXT,
      manual_hijri_year INTEGER,
      cached_karachi_date TEXT,
      cached_hijri_day INTEGER,
      cached_hijri_month_number INTEGER,
      cached_hijri_month_en TEXT,
      cached_hijri_month_ar TEXT,
      cached_hijri_year INTEGER,
      cached_weekday_ar TEXT,
      mode TEXT NOT NULL DEFAULT 'auto',
      country_code TEXT NOT NULL DEFAULT 'PK',
      authority_name TEXT NOT NULL DEFAULT 'Central Ruet-e-Hilal Committee Pakistan',
      timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
      maghrib_transition_enabled INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT '',
      last_sync_at TEXT,
      config_version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hijri_country_settings (
      country_code TEXT PRIMARY KEY,
      country_name TEXT NOT NULL,
      timezone TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      aladhan_country TEXT NOT NULL DEFAULT '',
      calculation_method INTEGER NOT NULL DEFAULT 1,
      authority_name TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'auto',
      adjustment_days INTEGER NOT NULL DEFAULT 0 CHECK (adjustment_days BETWEEN -30 AND 30),
      manual_hijri_day INTEGER,
      manual_hijri_month_number INTEGER,
      manual_hijri_month_en TEXT,
      manual_hijri_month_ar TEXT,
      manual_hijri_year INTEGER,
      maghrib_transition_enabled INTEGER NOT NULL DEFAULT 1,
      cached_gregorian_date TEXT,
      cached_sunset_time TEXT,
      cached_maghrib_time TEXT,
      cached_hijri_day INTEGER,
      cached_hijri_month_number INTEGER,
      cached_hijri_month_en TEXT,
      cached_hijri_month_ar TEXT,
      cached_hijri_year INTEGER,
      cached_weekday_ar TEXT,
      updated_by TEXT NOT NULL DEFAULT '',
      last_sync_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hijri_scheduled_changes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      country_code TEXT NOT NULL DEFAULT 'PK',
      effective_gregorian_date TEXT NOT NULL,
      end_gregorian_date TEXT,
      change_type TEXT NOT NULL CHECK (change_type IN ('manual_date', 'adjustment', 'reset_auto')),
      adjustment_days INTEGER NOT NULL DEFAULT 0 CHECK (adjustment_days BETWEEN -30 AND 30),
      hijri_day INTEGER,
      hijri_month_number INTEGER,
      hijri_month_en TEXT,
      hijri_month_ar TEXT,
      hijri_year INTEGER,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'completed', 'cancelled')),
      created_by TEXT NOT NULL DEFAULT 'admin',
      applied_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hijri_date_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      country_code TEXT NOT NULL DEFAULT 'PK',
      previous_date TEXT NOT NULL DEFAULT '',
      new_date TEXT NOT NULL DEFAULT '',
      adjustment_applied INTEGER NOT NULL DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'auto',
      change_source TEXT NOT NULL DEFAULT 'manual',
      admin_username TEXT NOT NULL DEFAULT 'admin',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title_en TEXT NOT NULL,
      title_ur TEXT NOT NULL DEFAULT '',
      body_en TEXT NOT NULL,
      body_ur TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('important', 'timing', 'jumuah', 'eid', 'general')),
      is_published INTEGER NOT NULL DEFAULT 1,
      start_date TEXT,
      expiry_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS eid_prayer (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_active INTEGER NOT NULL DEFAULT 0,
      eid_type TEXT NOT NULL DEFAULT 'fitr' CHECK (eid_type IN ('fitr', 'adha')),
      prayer_date TEXT NOT NULL DEFAULT '',
      prayer_time TEXT NOT NULL DEFAULT '',
      note_en TEXT NOT NULL DEFAULT '',
      note_ur TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'administrator',
      is_default_seeded INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      endpoint_or_token TEXT NOT NULL UNIQUE,
      device_label TEXT NOT NULL DEFAULT 'Web Browser',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_dispatches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      announcement_id INTEGER,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS daily_astronomical_times (
      karachi_date TEXT PRIMARY KEY,
      fajr_start TEXT NOT NULL,
      sunrise TEXT NOT NULL,
      dhuhr_start TEXT NOT NULL,
      asr_hanafi TEXT NOT NULL,
      asr_standard TEXT NOT NULL,
      sunset TEXT NOT NULL,
      maghrib_start TEXT NOT NULL,
      isha_start TEXT NOT NULL,
      midnight TEXT NOT NULL,
      first_third TEXT NOT NULL,
      next_fajr_start TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'aladhan',
      fetched_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS qaza_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled_on_public INTEGER NOT NULL DEFAULT 1,
      jurisprudence_policy TEXT NOT NULL DEFAULT 'hanafi' CHECK (jurisprudence_policy IN ('hanafi', 'standard')),
      zuhr_end_rule TEXT NOT NULL DEFAULT 'asr_hanafi' CHECK (zuhr_end_rule IN ('asr_hanafi', 'asr_standard')),
      maghrib_end_rule TEXT NOT NULL DEFAULT 'isha_start' CHECK (maghrib_end_rule IN ('isha_start')),
      isha_end_rule TEXT NOT NULL DEFAULT 'subh_sadiq' CHECK (isha_end_rule IN ('subh_sadiq', 'islamic_midnight', 'first_third')),
      warning_threshold_minutes INTEGER NOT NULL DEFAULT 20,
      manual_override_fajr_end TEXT,
      manual_override_zuhr_end TEXT,
      manual_override_asr_end TEXT,
      manual_override_maghrib_end TEXT,
      manual_override_isha_end TEXT,
      authority_verified_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ramadan_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_enabled INTEGER NOT NULL DEFAULT 0,
      year_hijri INTEGER NOT NULL DEFAULT 1447,
      taraweeh_time TEXT NOT NULL DEFAULT '',
      taraweeh_note_en TEXT NOT NULL DEFAULT '',
      taraweeh_note_ur TEXT NOT NULL DEFAULT '',
      khatam_date TEXT NOT NULL DEFAULT '',
      khatam_note_en TEXT NOT NULL DEFAULT '',
      khatam_note_ur TEXT NOT NULL DEFAULT '',
      laylat_qadr_note_en TEXT NOT NULL DEFAULT '',
      laylat_qadr_note_ur TEXT NOT NULL DEFAULT '',
      eid_note_en TEXT NOT NULL DEFAULT '',
      eid_note_ur TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ramadan_calendar (
      day_number INTEGER PRIMARY KEY CHECK (day_number BETWEEN 1 AND 30),
      gregorian_date TEXT NOT NULL DEFAULT '',
      sehri_end TEXT NOT NULL DEFAULT '',
      iftar_time TEXT NOT NULL DEFAULT '',
      note_en TEXT NOT NULL DEFAULT '',
      note_ur TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS mosque_info (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      about_en TEXT NOT NULL DEFAULT '',
      about_ur TEXT NOT NULL DEFAULT '',
      history_en TEXT NOT NULL DEFAULT '',
      history_ur TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      whatsapp TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      maps_url TEXT NOT NULL DEFAULT '',
      imam_name TEXT NOT NULL DEFAULT '',
      imam_bio_en TEXT NOT NULL DEFAULT '',
      imam_bio_ur TEXT NOT NULL DEFAULT '',
      facilities_en TEXT NOT NULL DEFAULT '',
      facilities_ur TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS mosque_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title_en TEXT NOT NULL,
      title_ur TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      description_ur TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'program',
      event_date TEXT NOT NULL DEFAULT '',
      start_time TEXT NOT NULL DEFAULT '',
      end_time TEXT NOT NULL DEFAULT '',
      location_note TEXT NOT NULL DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_name TEXT NOT NULL,
      sender_email TEXT NOT NULL DEFAULT '',
      sender_phone TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'archived')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_username TEXT NOT NULL,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const adminCols = sqliteDb.prepare(`PRAGMA table_info(admin_users)`).all() as Array<{ name: string }>;
  if (!adminCols.some((c) => c.name === 'is_default_seeded')) {
    sqliteDb.exec(`ALTER TABLE admin_users ADD COLUMN is_default_seeded INTEGER NOT NULL DEFAULT 1;`);
  }
  if (!adminCols.some((c) => c.name === 'email')) {
    sqliteDb.exec(`ALTER TABLE admin_users ADD COLUMN email TEXT NOT NULL DEFAULT '';`);
  }

  const mosqueCols = sqliteDb.prepare(`PRAGMA table_info(mosque_settings)`).all() as Array<{ name: string }>;
  if (!mosqueCols.some((c) => c.name === 'jumuah_bayan_time')) {
    sqliteDb.exec(`ALTER TABLE mosque_settings ADD COLUMN jumuah_bayan_time TEXT NOT NULL DEFAULT '12:30';`);
  }
  if (!mosqueCols.some((c) => c.name === 'jumuah_khutbah_time')) {
    sqliteDb.exec(`ALTER TABLE mosque_settings ADD COLUMN jumuah_khutbah_time TEXT NOT NULL DEFAULT '13:15';`);
  }

  const annCols = sqliteDb.prepare(`PRAGMA table_info(announcements)`).all() as Array<{ name: string }>;
  if (!annCols.some((c) => c.name === 'priority')) {
    sqliteDb.exec(`ALTER TABLE announcements ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal';`);
  }
  if (!annCols.some((c) => c.name === 'start_time')) {
    sqliteDb.exec(`ALTER TABLE announcements ADD COLUMN start_time TEXT NOT NULL DEFAULT '';`);
  }
  if (!annCols.some((c) => c.name === 'image_url')) {
    sqliteDb.exec(`ALTER TABLE announcements ADD COLUMN image_url TEXT NOT NULL DEFAULT '';`);
  }
  if (!annCols.some((c) => c.name === 'extended_category')) {
    sqliteDb.exec(`ALTER TABLE announcements ADD COLUMN extended_category TEXT NOT NULL DEFAULT '';`);
  }

  // Upgrade existing SQLite hijri_date_settings table to relax old (-1, 0, 1) CHECK constraint
  // and add centralized configuration columns while preserving row 1 data.
  const hijriTableDef = sqliteDb
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'hijri_date_settings'`)
    .get() as { sql?: string } | undefined;
  if (hijriTableDef?.sql && /IN\s*\(\s*-1\s*,\s*0\s*,\s*1\s*\)/i.test(hijriTableDef.sql)) {
    sqliteDb.exec(`BEGIN;`);
    try {
      sqliteDb.exec(`
        CREATE TABLE hijri_date_settings_new (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          adjustment_days INTEGER NOT NULL DEFAULT 0 CHECK (adjustment_days BETWEEN -30 AND 30),
          manual_override_enabled INTEGER NOT NULL DEFAULT 0,
          manual_hijri_day INTEGER,
          manual_hijri_month_en TEXT,
          manual_hijri_month_ar TEXT,
          manual_hijri_year INTEGER,
          cached_karachi_date TEXT,
          cached_hijri_day INTEGER,
          cached_hijri_month_number INTEGER,
          cached_hijri_month_en TEXT,
          cached_hijri_month_ar TEXT,
          cached_hijri_year INTEGER,
          cached_weekday_ar TEXT,
          mode TEXT NOT NULL DEFAULT 'auto',
          country_code TEXT NOT NULL DEFAULT 'PK',
          authority_name TEXT NOT NULL DEFAULT 'Central Ruet-e-Hilal Committee Pakistan',
          timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
          maghrib_transition_enabled INTEGER NOT NULL DEFAULT 1,
          updated_by TEXT NOT NULL DEFAULT '',
          last_sync_at TEXT,
          config_version INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO hijri_date_settings_new (
          id, adjustment_days, manual_override_enabled, manual_hijri_day,
          manual_hijri_month_en, manual_hijri_month_ar, manual_hijri_year,
          cached_karachi_date, cached_hijri_day, cached_hijri_month_number,
          cached_hijri_month_en, cached_hijri_month_ar, cached_hijri_year,
          cached_weekday_ar, updated_at
        )
        SELECT
          id, adjustment_days, manual_override_enabled, manual_hijri_day,
          manual_hijri_month_en, manual_hijri_month_ar, manual_hijri_year,
          cached_karachi_date, cached_hijri_day, cached_hijri_month_number,
          cached_hijri_month_en, cached_hijri_month_ar, cached_hijri_year,
          cached_weekday_ar, updated_at
        FROM hijri_date_settings;
        DROP TABLE hijri_date_settings;
        ALTER TABLE hijri_date_settings_new RENAME TO hijri_date_settings;
      `);
      sqliteDb.exec(`COMMIT;`);
    } catch (err) {
      sqliteDb.exec(`ROLLBACK;`);
      throw err;
    }
  } else {
    const hijriCols = sqliteDb.prepare(`PRAGMA table_info(hijri_date_settings)`).all() as Array<{ name: string }>;
    if (!hijriCols.some((c) => c.name === 'mode')) {
      sqliteDb.exec(`ALTER TABLE hijri_date_settings ADD COLUMN mode TEXT NOT NULL DEFAULT 'auto';`);
    }
    if (!hijriCols.some((c) => c.name === 'country_code')) {
      sqliteDb.exec(`ALTER TABLE hijri_date_settings ADD COLUMN country_code TEXT NOT NULL DEFAULT 'PK';`);
    }
    if (!hijriCols.some((c) => c.name === 'authority_name')) {
      sqliteDb.exec(`ALTER TABLE hijri_date_settings ADD COLUMN authority_name TEXT NOT NULL DEFAULT 'Central Ruet-e-Hilal Committee Pakistan';`);
    }
    if (!hijriCols.some((c) => c.name === 'timezone')) {
      sqliteDb.exec(`ALTER TABLE hijri_date_settings ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Karachi';`);
    }
    if (!hijriCols.some((c) => c.name === 'maghrib_transition_enabled')) {
      sqliteDb.exec(`ALTER TABLE hijri_date_settings ADD COLUMN maghrib_transition_enabled INTEGER NOT NULL DEFAULT 1;`);
    }
    if (!hijriCols.some((c) => c.name === 'updated_by')) {
      sqliteDb.exec(`ALTER TABLE hijri_date_settings ADD COLUMN updated_by TEXT NOT NULL DEFAULT '';`);
    }
    if (!hijriCols.some((c) => c.name === 'last_sync_at')) {
      sqliteDb.exec(`ALTER TABLE hijri_date_settings ADD COLUMN last_sync_at TEXT;`);
    }
    if (!hijriCols.some((c) => c.name === 'config_version')) {
      sqliteDb.exec(`ALTER TABLE hijri_date_settings ADD COLUMN config_version INTEGER NOT NULL DEFAULT 1;`);
    }
  }

  const client = wrapSqliteDb(sqliteDb, isPersistent);
  await seedInitialData(client);
  return client;
}

async function seedInitialData(db: DbClient): Promise<void> {
  await db.run(`INSERT INTO mosque_settings (id) VALUES (1) ON CONFLICT DO NOTHING`);
  await db.run(`INSERT INTO hijri_date_settings (id) VALUES (1) ON CONFLICT DO NOTHING`);
  await db.run(`INSERT INTO eid_prayer (id) VALUES (1) ON CONFLICT DO NOTHING`);
  await db.run(`INSERT INTO qaza_settings (id) VALUES (1) ON CONFLICT DO NOTHING`);
  await db.run(`INSERT INTO ramadan_settings (id) VALUES (1) ON CONFLICT DO NOTHING`);
  await db.run(`INSERT INTO mosque_info (id) VALUES (1) ON CONFLICT DO NOTHING`);

  // Seed per-country Islamic date defaults once; never overwrite saved Admin Panel values.
  const existingLegacyHijri = await db.get<{
    adjustment_days: number;
    manual_override_enabled: number;
    manual_hijri_day: number | null;
    manual_hijri_month_en: string | null;
    manual_hijri_month_ar: string | null;
    manual_hijri_year: number | null;
    cached_karachi_date: string | null;
    cached_hijri_day: number | null;
    cached_hijri_month_number: number | null;
    cached_hijri_month_en: string | null;
    cached_hijri_month_ar: string | null;
    cached_hijri_year: number | null;
    cached_weekday_ar: string | null;
  }>(`SELECT * FROM hijri_date_settings WHERE id = 1`);

  for (const profile of SUPPORTED_COUNTRIES) {
    const isPk = profile.code === 'PK';
    const legacyMode =
      isPk && existingLegacyHijri
        ? Number(existingLegacyHijri.manual_override_enabled) === 1
          ? 'manual'
          : Number(existingLegacyHijri.adjustment_days || 0) !== 0
            ? 'adjustment'
            : DEFAULT_ISLAMIC_DATE_CONFIG.calculationMode
        : 'auto';
    const initialAdj =
      isPk && existingLegacyHijri
        ? Number(existingLegacyHijri.adjustment_days || 0)
        : profile.defaultAdjustmentDays;
    const initialManual =
      isPk && existingLegacyHijri && Number(existingLegacyHijri.manual_override_enabled) === 1
        ? {
            day: existingLegacyHijri.manual_hijri_day,
            monthEn: existingLegacyHijri.manual_hijri_month_en,
            monthAr: existingLegacyHijri.manual_hijri_month_ar,
            year: existingLegacyHijri.manual_hijri_year,
          }
        : isPk && DEFAULT_ISLAMIC_DATE_CONFIG.manualHijriDate
          ? DEFAULT_ISLAMIC_DATE_CONFIG.manualHijriDate
          : null;

    await db.run(
      `INSERT INTO hijri_country_settings (
         country_code, country_name, timezone, city, aladhan_country,
         calculation_method, authority_name, mode, adjustment_days,
         manual_hijri_day, manual_hijri_month_en, manual_hijri_month_ar, manual_hijri_year,
         maghrib_transition_enabled,
         cached_gregorian_date, cached_hijri_day, cached_hijri_month_number,
         cached_hijri_month_en, cached_hijri_month_ar, cached_hijri_year, cached_weekday_ar
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(country_code) DO NOTHING`,
      profile.code,
      profile.nameEn,
      isPk ? DEFAULT_ISLAMIC_DATE_CONFIG.defaultTimezone : profile.timezone,
      profile.defaultCity,
      profile.aladhanCountry,
      profile.calculationMethod,
      isPk ? DEFAULT_ISLAMIC_DATE_CONFIG.dateAuthority : profile.defaultAuthority,
      legacyMode,
      initialAdj,
      initialManual?.day ?? null,
      initialManual?.monthEn ?? null,
      initialManual?.monthAr ?? null,
      initialManual?.year ?? null,
      (isPk ? DEFAULT_ISLAMIC_DATE_CONFIG.maghribTransitionEnabled : profile.defaultMaghribTransition)
        ? 1
        : 0,
      isPk ? existingLegacyHijri?.cached_karachi_date ?? null : null,
      isPk ? existingLegacyHijri?.cached_hijri_day ?? null : null,
      isPk ? existingLegacyHijri?.cached_hijri_month_number ?? null : null,
      isPk ? existingLegacyHijri?.cached_hijri_month_en ?? null : null,
      isPk ? existingLegacyHijri?.cached_hijri_month_ar ?? null : null,
      isPk ? existingLegacyHijri?.cached_hijri_year ?? null : null,
      isPk ? existingLegacyHijri?.cached_weekday_ar ?? null : null,
    );
  }

  await db.run(
    `UPDATE mosque_settings SET jumuah_time = '13:30', jumuah_show_all_week = 1 WHERE id = 1 AND (jumuah_time IS NULL OR jumuah_time = '')`,
  );
  await db.run(
    `UPDATE mosque_settings
     SET jumuah_time = '13:30',
         jumuah_bayan_time = '12:30',
         jumuah_khutbah_time = '13:15',
         jumuah_show_all_week = 1,
         jumuah_note_en = '',
         jumuah_note_ur = ''
     WHERE id = 1 AND jumuah_note_en LIKE 'Bayan Starts: 12:30 PM%'`,
  );

  const prayers = ['fajr', 'zuhr', 'asr', 'maghrib', 'isha'];
  for (const p of prayers) {
    await db.run(
      `INSERT INTO prayer_overrides (prayer_name, override_time, is_active) VALUES (?, NULL, 0) ON CONFLICT DO NOTHING`,
      p,
    );
  }

  const scheduleCountRow = await db.get<{ count: number | string }>(
    `SELECT COUNT(*) AS count FROM prayer_schedule`,
  );
  const scheduleCount = Number(scheduleCountRow?.count ?? 0);
  const storedVersionRow = await db.get<{ value: string }>(
    `SELECT value FROM app_metadata WHERE key = 'official_schedule_version'`,
  );

  if (scheduleCount === 0 || storedVersionRow?.value !== OFFICIAL_SCHEDULE_VERSION) {
    await restorePdfSchedule(
      db,
      scheduleCount === 0 ? 'system' : 'system-migration',
      scheduleCount === 0
        ? `Initial seed (${OFFICIAL_SCHEDULE_VERSION})`
        : `Auto-backup before migrating to official schedule ${OFFICIAL_SCHEDULE_VERSION}`,
    );
    await db.run(
      `INSERT INTO app_metadata (key, value, updated_at)
       VALUES ('official_schedule_version', ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
      OFFICIAL_SCHEDULE_VERSION,
    );
  }

  await syncEnvAdminAccount(db);
}

/**
 * Syncs environment-configured admin credentials cleanly WITHOUT removing or
 * overwriting existing custom-changed administrator accounts (`is_default_seeded = 0`).
 * Works identically for username='admin', custom usernames, or email addresses.
 */
export async function syncEnvAdminAccount(db: DbClient): Promise<void> {
  const { username: envUsername, email: envEmail, password: envPassword, hasConfiguredPassword } =
    getEnvAdminConfig();

  if (!hasConfiguredPassword) {
    return;
  }

  const targetUsername = envUsername || (envEmail ? envEmail.split('@')[0] : 'admin');

  const existing = await db.get<{
    id: number;
    username: string;
    email: string;
    is_default_seeded: number;
  }>(
    `SELECT id, username, email, is_default_seeded
     FROM admin_users
     WHERE LOWER(username) = LOWER(?)
        OR (? != '' AND LOWER(email) = LOWER(?))
     LIMIT 1`,
    targetUsername,
    envEmail,
    envEmail,
  );

  if (!existing) {
    const { hash, salt } = hashPassword(envPassword);
    await db.run(
      `INSERT INTO admin_users (username, email, password_hash, salt, role, is_default_seeded)
       VALUES (?, ?, ?, ?, 'administrator', 1)`,
      targetUsername,
      envEmail,
      hash,
      salt,
    );
    return;
  }

  if (Number(existing.is_default_seeded) === 1) {
    const { hash, salt } = hashPassword(envPassword);
    let nextUsername = existing.username;
    if (envUsername && envUsername.toLowerCase() !== existing.username.toLowerCase()) {
      const collision = await db.get<{ id: number }>(
        `SELECT id FROM admin_users WHERE LOWER(username) = LOWER(?) AND id != ? LIMIT 1`,
        envUsername,
        existing.id,
      );
      if (!collision) {
        nextUsername = envUsername;
      }
    }
    await db.run(
      `UPDATE admin_users
       SET username = ?,
           password_hash = ?,
           salt = ?,
           email = CASE WHEN ? != '' THEN ? ELSE email END
       WHERE id = ?`,
      nextUsername,
      hash,
      salt,
      envEmail,
      envEmail,
      existing.id,
    );
  } else if (envEmail && !existing.email) {
    await db.run(`UPDATE admin_users SET email = ? WHERE id = ?`, envEmail, existing.id);
  }
}

export function buildPostgresPoolConfig(rawUrl: string): {
  connectionString: string;
  ssl?: boolean | { rejectUnauthorized: boolean };
} {
  let connectionString = rawUrl;
  let ssl: boolean | { rejectUnauthorized: boolean } | undefined = {
    rejectUnauthorized: true,
  };

  try {
    const parsed = new URL(rawUrl);

    const sslModeKeys: string[] = [];
    let sslMode: string | undefined;
    let useLibpqCompat = false;

    for (const [key, value] of parsed.searchParams.entries()) {
      const lowerKey = key.toLowerCase();
      if (lowerKey === 'sslmode') {
        sslModeKeys.push(key);
        sslMode = value.trim().toLowerCase();
      } else if (lowerKey === 'uselibpqcompat' && value.trim().toLowerCase() === 'true') {
        useLibpqCompat = true;
      }
    }

    const hostname = parsed.hostname.toLowerCase().replace(/^\[(.+)\]$/, '$1');
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

    if (useLibpqCompat) {
      // Respect explicit libpq compatibility mode configured in the environment.
      ssl = undefined;
    } else if (sslMode === 'disable' || isLocal) {
      for (const key of sslModeKeys) {
        parsed.searchParams.delete(key);
      }
      if (sslMode === 'disable') {
        parsed.searchParams.set('sslmode', 'disable');
      }
      connectionString = parsed.toString();
      ssl = false;
    } else if (sslMode === 'no-verify') {
      for (const key of sslModeKeys) {
        parsed.searchParams.delete(key);
      }
      parsed.searchParams.set('sslmode', 'no-verify');
      connectionString = parsed.toString();
      ssl = { rejectUnauthorized: false };
    } else {
      // pg v8 treats prefer/require/verify-ca as verify-full; normalize explicitly
      // so pg-connection-string does not emit deprecation warnings and TLS stays strict.
      for (const key of sslModeKeys) {
        parsed.searchParams.delete(key);
      }
      parsed.searchParams.set('sslmode', 'verify-full');
      connectionString = parsed.toString();
      ssl = { rejectUnauthorized: true };
    }
  } catch {
    if (!/[?&]uselibpqcompat=true(?:&|$)/i.test(rawUrl)) {
      connectionString = rawUrl.replace(
        /([?&])sslmode=(?:prefer|require|verify-ca)(?=&|$)/gi,
        '$1sslmode=verify-full',
      );
    }
    ssl = { rejectUnauthorized: true };
  }

  return ssl !== undefined ? { connectionString, ssl } : { connectionString };
}

export async function getDb(): Promise<DbClient> {
  if (globalThis.__masjidDbClient) {
    return globalThis.__masjidDbClient;
  }
  if (globalThis.__masjidDbInitPromise) {
    return globalThis.__masjidDbInitPromise;
  }

  const initPromise = (async (): Promise<DbClient> => {
    const pgUrl = getPostgresConnectionString();
    if (pgUrl) {
      try {
        const { Pool } = await import('pg');
        const poolConfig = buildPostgresPoolConfig(pgUrl);

        const pool =
          globalThis.__masjidPgPool ||
          new Pool({
            ...poolConfig,
            max: 5,
            idleTimeoutMillis: 20_000,
            connectionTimeoutMillis: 5_000,
          });
        globalThis.__masjidPgPool = pool;

        const pgClient = wrapPgQueryable(pool);
        await initPostgresSchemaAndSeed(pgClient);
        globalThis.__masjidDbClient = pgClient;
        return pgClient;
      } catch (pgErr) {
        if (globalThis.__masjidPgPool) {
          const failedPool = globalThis.__masjidPgPool;
          globalThis.__masjidPgPool = undefined;
          failedPool.end().catch(() => {});
        }
        console.warn(
          '[AI Studio] PostgreSQL connection failed, falling back to local SQLite database:',
          pgErr,
        );
      }
    }

    // Fallback to SQLite (persistent local file on dev/AI Studio; ephemeral /tmp on Vercel without DATABASE_URL)
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const req = createRequire(import.meta.url);
    const { DatabaseSync: SqliteDatabaseSync } = req('node:sqlite') as {
      DatabaseSync: typeof NodeDatabaseSync;
    };
    const sqliteDb = new SqliteDatabaseSync(DB_PATH);
    const client = await initSqliteSchemaAndSeed(sqliteDb, !IS_SERVERLESS);
    globalThis.__masjidDbClient = client;
    return client;
  })();

  globalThis.__masjidDbInitPromise = initPromise;
  try {
    return await initPromise;
  } catch (err) {
    globalThis.__masjidDbInitPromise = undefined;
    throw err;
  }
}

export async function createScheduleBackup(
  db: DbClient,
  label: string,
  reason: string,
  createdBy = 'admin',
): Promise<number> {
  const currentRows = await db.all(
    `SELECT month, day, fajr, asr, isha, is_default_pdf
     FROM prayer_schedule
     ORDER BY month ASC, day ASC`,
  );
  const result = await db.run(
    `INSERT INTO prayer_schedule_backups (label, reason, created_by, row_count, snapshot_json)
     VALUES (?, ?, ?, ?, ?)`,
    String(label || '').trim().slice(0, 140) || `Backup (${reason})`,
    String(reason || 'manual').slice(0, 60),
    String(createdBy || 'admin').slice(0, 80),
    currentRows.length,
    JSON.stringify(currentRows),
  );
  return Number(result.lastInsertRowid);
}

export async function logScheduleHistory(
  db: DbClient,
  entry: {
    adminUsername: string;
    action: string;
    effectiveDate: string;
    month?: number | null;
    day?: number | null;
    prayer: string;
    oldValue?: string | null;
    newValue?: string | null;
  },
): Promise<void> {
  try {
    await db.run(
      `INSERT INTO prayer_schedule_history (
         admin_username, action, effective_date, month, day, prayer, old_value, new_value
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      String(entry.adminUsername || 'admin').slice(0, 80),
      String(entry.action || 'update').slice(0, 40),
      String(entry.effectiveDate || '').slice(0, 40),
      entry.month ?? null,
      entry.day ?? null,
      String(entry.prayer || 'schedule').slice(0, 24),
      entry.oldValue ?? null,
      entry.newValue ?? null,
    );
  } catch {
    // Never abort the primary schedule write if history logging fails
  }
}

export async function touchScheduleUpdatedAt(db: DbClient): Promise<void> {
  await db.run(
    `INSERT INTO app_metadata (key, value, updated_at)
     VALUES ('schedule_updated_at', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP`,
  );
}

export async function getScheduleMeta(db: DbClient): Promise<{
  version: string;
  updatedAt: string;
  rowCount: number;
}> {
  const countRow = (await db.get<{ count: number | string; max_updated: string | null }>(
    `SELECT COUNT(*) AS count, MAX(updated_at) AS max_updated FROM prayer_schedule`,
  )) ?? { count: 0, max_updated: null };
  const metaUpdated = await db.get<{ value: string }>(
    `SELECT value FROM app_metadata WHERE key = 'schedule_updated_at'`,
  );
  const metaVersion = await db.get<{ value: string }>(
    `SELECT value FROM app_metadata WHERE key = 'official_schedule_version'`,
  );
  const count = Number(countRow.count ?? 0);
  const updatedAt = metaUpdated?.value || countRow.max_updated || new Date().toISOString();
  return {
    version: `${metaVersion?.value || OFFICIAL_SCHEDULE_VERSION}:${updatedAt}:${count}`,
    updatedAt,
    rowCount: count,
  };
}

export async function restorePdfSchedule(
  db: DbClient,
  adminUsername = 'system',
  backupLabel = 'Auto-backup before restoring official PDF schedule',
): Promise<number | null> {
  const existingRow = await db.get<{ count: number | string }>(
    `SELECT COUNT(*) AS count FROM prayer_schedule`,
  );
  const existingCount = Number(existingRow?.count ?? 0);

  return db.transaction(async (tx) => {
    let backupId: number | null = null;
    if (existingCount > 0) {
      backupId = await createScheduleBackup(tx, backupLabel, 'before_restore_pdf', adminUsername);
    }
    await tx.run(`DELETE FROM prayer_schedule`);
    for (const row of PDF_ANNUAL_SCHEDULE) {
      await tx.run(
        `INSERT INTO prayer_schedule (month, day, fajr, asr, isha, is_default_pdf, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)`,
        row.month,
        row.day,
        row.fajr,
        row.asr,
        row.isha,
      );
    }
    await touchScheduleUpdatedAt(tx);
    if (existingCount > 0) {
      await logScheduleHistory(tx, {
        adminUsername,
        action: 'restore_pdf',
        effectiveDate: `All ${PDF_ANNUAL_SCHEDULE.length} official dates`,
        prayer: 'schedule',
        oldValue: `${existingCount} rows (backup #${backupId})`,
        newValue: `${PDF_ANNUAL_SCHEDULE.length} official rows (${OFFICIAL_SCHEDULE_VERSION})`,
      });
    }
    return backupId;
  });
}

export async function logAdminActivity(
  db: DbClient,
  adminUsername: string,
  action: string,
  module: string,
  details = '',
): Promise<void> {
  try {
    await db.run(
      `INSERT INTO admin_audit_log (admin_username, action, module, details) VALUES (?, ?, ?, ?)`,
      String(adminUsername || 'admin').slice(0, 80),
      String(action || 'update').slice(0, 80),
      String(module || 'system').slice(0, 80),
      String(details || '').slice(0, 300),
    );
  } catch {
    // Never break the primary admin mutation if audit logging fails
  }
}
