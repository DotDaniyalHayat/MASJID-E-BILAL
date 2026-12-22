export type Language = 'en' | 'ur';

export interface PrayerItem {
  key: 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha';
  nameEn: string;
  nameUr: string;
  nameAr: string;
  time24: string;
  time12: string;
  sourceLabelEn: string;
  sourceLabelUr: string;
  isOverridden: boolean;
  effectiveFrom?: { month: number; day: number };
  sunsetTime24?: string;
  sunsetTime12?: string;
  offsetMinutes?: number;
  status?: 'live' | 'cached' | 'manual' | 'unavailable';
  // Prayer Ending Time & Qaza fields
  astroStart24: string;
  astroStart12: string;
  endTime24: string;
  endTime12: string;
  qazaStarts24: string;
  qazaStarts12: string;
  endSourceType: 'aladhan' | 'cached' | 'manual' | 'unavailable';
  endSourceLabelEn: string;
  endSourceLabelUr: string;
  endRuleLabelEn: string;
  endRuleLabelUr: string;
  endNoteEn?: string;
  endNoteUr?: string;
  isEndOverridden: boolean;
  crossesMidnight?: boolean;
}

export type AnnouncementCategory =
  | 'important'
  | 'timing'
  | 'jumuah'
  | 'eid'
  | 'ramadan'
  | 'taraweeh'
  | 'lecture'
  | 'quran_class'
  | 'funeral'
  | 'nikah'
  | 'program'
  | 'emergency'
  | 'general';

export interface AnnouncementItem {
  id: number;
  title_en: string;
  title_ur: string;
  body_en: string;
  body_ur: string;
  category: AnnouncementCategory | string;
  extended_category?: string;
  priority?: 'normal' | 'high' | 'emergency';
  start_time?: string;
  image_url?: string;
  is_published?: number;
  start_date: string | null;
  expiry_date: string | null;
  created_at: string;
}

export interface QazaConfig {
  enabledOnPublic: boolean;
  jurisprudencePolicy: 'hanafi' | 'standard';
  zuhrEndRule: 'asr_hanafi' | 'asr_standard';
  maghribEndRule: 'isha_start';
  ishaEndRule: 'subh_sadiq' | 'islamic_midnight' | 'first_third';
  warningThresholdMinutes: number;
  authorityVerifiedNote: string;
  astronomicalSource: 'aladhan' | 'cached' | 'unavailable';
  astronomicalFetchedAt: string;
  updatedAt: string;
  astronomicalSnapshot: {
    fajrStart12: string;
    sunrise12: string;
    dhuhrStart12: string;
    asrHanafi12: string;
    asrStandard12: string;
    sunset12: string;
    ishaStart12: string;
    midnight12: string;
    firstThird12: string;
    nextFajrStart12: string;
  };
}

export interface TimetablePayload {
  mosque: {
    nameEn: string;
    nameAr: string;
    timezone: string;
    city: string;
    country: string;
  };
  date: {
    karachiIso: string;
    weekdayEn: string;
    weekdayIndex: number;
    formattedGregorianEn: string;
    formattedGregorianUr: string;
    serverEpochMs: number;
    hijri: {
      day: number;
      monthNumber: number;
      monthEn: string;
      monthAr: string;
      year: number;
      weekdayAr: string;
      source: 'aladhan' | 'cached' | 'manual' | 'unavailable';
      adjustmentDays: number;
      manualOverrideEnabled: boolean;
      mode?: 'auto' | 'adjustment' | 'manual';
      countryCode?: string;
      countryName?: string;
      authorityName?: string;
      timezone?: string;
      maghribTransitionEnabled?: boolean;
      afterMaghrib?: boolean;
      maghribTime24?: string;
      scheduledChangeActive?: boolean;
      scheduledChangeLabel?: string;
      configVersion?: number;
      lastUpdatedAt?: string;
      autoCalculated?: {
        day: number;
        monthNumber: number;
        monthEn: string;
        monthAr: string;
        year: number;
      };
    };
  };
  prayers: PrayerItem[];
  maghribMeta: {
    autoEnabled: boolean;
    sunsetTime24: string;
    sunsetTime12: string;
    offsetMinutes: number;
    jamaatTime24: string;
    jamaatTime12: string;
    status: 'live' | 'cached' | 'manual' | 'unavailable';
    fetchedAt: string;
    calculationMethod: number;
  };
  qazaConfig: QazaConfig;
  jumuah: {
    visible: boolean;
    isFriday: boolean;
    configured: boolean;
    bayanTime24: string;
    bayanTime12: string;
    khutbahTime24: string;
    khutbahTime12: string;
    time24: string;
    time12: string;
    showAllWeek: boolean;
    noteEn: string;
    noteUr: string;
  };
  eid: {
    isActive: boolean;
    eidType: 'fitr' | 'adha';
    prayerDate: string;
    prayerTime24: string;
    prayerTime12: string;
    noteEn: string;
    noteUr: string;
  };
  announcements: AnnouncementItem[];
  scheduleMeta?: {
    version: string;
    updatedAt: string;
    rowCount: number;
  };
}

export interface AnnualScheduleRow {
  id: number;
  month: number;
  day: number;
  fajr: string | null;
  asr: string | null;
  isha: string | null;
  is_default_pdf: number;
  updated_at?: string;
}

export interface ScheduleBackupItem {
  id: number;
  label: string;
  reason: string;
  created_by: string;
  row_count: number;
  created_at: string;
}

export interface ScheduleHistoryItem {
  id: number;
  admin_username: string;
  action: string;
  effective_date: string;
  month: number | null;
  day: number | null;
  prayer: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
}

export interface RamadanSettings {
  is_enabled: number;
  year_hijri: number;
  taraweeh_time: string;
  taraweeh_note_en: string;
  taraweeh_note_ur: string;
  khatam_date: string;
  khatam_note_en: string;
  khatam_note_ur: string;
  laylat_qadr_note_en: string;
  laylat_qadr_note_ur: string;
  eid_note_en: string;
  eid_note_ur: string;
}

export interface RamadanDayRow {
  day_number: number;
  gregorian_date: string;
  sehri_end: string;
  iftar_time: string;
  note_en: string;
  note_ur: string;
}

export interface MosqueInfo {
  about_en: string;
  about_ur: string;
  history_en: string;
  history_ur: string;
  address: string;
  phone: string;
  whatsapp: string;
  email: string;
  maps_url: string;
  imam_name: string;
  imam_bio_en: string;
  imam_bio_ur: string;
  facilities_en: string;
  facilities_ur: string;
}

export interface MosqueEventItem {
  id: number;
  title_en: string;
  title_ur: string;
  description_en: string;
  description_ur: string;
  category: string;
  event_date: string;
  start_time: string;
  end_time: string;
  location_note: string;
  is_published: number;
  created_at?: string;
}

export interface ContactMessageItem {
  id: number;
  sender_name: string;
  sender_email: string;
  sender_phone: string;
  subject: string;
  message: string;
  status: 'unread' | 'read' | 'archived';
  created_at: string;
}

export interface AuditLogItem {
  id: number;
  admin_username: string;
  action: string;
  module: string;
  details: string;
  created_at: string;
}

export interface PublicPlatformPayload {
  ramadan: {
    settings: RamadanSettings;
    calendar: RamadanDayRow[];
  };
  mosqueInfo: MosqueInfo;
  events: MosqueEventItem[];
  karachiDate: string;
}

export interface MonthlyCalendarDay {
  dateIso: string;
  day: number;
  weekday: string;
  hijriDay: string;
  hijriMonthEn: string;
  hijriMonthAr: string;
  fajrJamaat: string;
  zuhrJamaat: string;
  asrJamaat: string;
  maghribJamaat: string;
  ishaJamaat: string;
  fajrAzan: string;
  sunrise: string;
  dhuhrAzan: string;
  asrAzan: string;
  sunset: string;
  maghribAzan: string;
  ishaAzan: string;
}

export type AppRoute =
  | 'home'
  | 'ramadan'
  | 'community'
  | 'display'
  | 'admin'
  | 'privacy'
  | 'terms'
  | 'notfound';

