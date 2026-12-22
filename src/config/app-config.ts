/**
 * Centralized non-sensitive application configuration for Masjid-e-Bilal.
 * Sensitive credentials and runtime secrets belong strictly in server-side
 * environment variables (never in client bundles).
 */
export const APP_CONFIG = {
  nameEn: 'Masjid-e-Bilal',
  nameAr: 'مسجدِ بلال',
  shortName: 'Masjid Bilal',
  productionUrl: 'https://masjidebilal.vercel.app',
  defaultCity: 'Karachi',
  defaultCountry: 'Pakistan',
  defaultTimezone: 'Asia/Karachi',
  aladhanMethodId: 1,
  fixedZuhr24: '13:30',
  fixedZuhr12: '1:30 PM',
  assetVersion: '20261219b',
  iconVersion: '20261219',
  logoMarkUrl: '/assets/logo-mark.webp?v=20261219b',
  storageKeys: {
    language: 'masjid_lang',
    reduceMotion: 'masjid_reduce_motion',
    textScale: 'masjid_text_scale',
    alertsSubscribed: 'masjid_alerts_subscribed',
    lastDispatchId: 'masjid_last_dispatch_id',
    hijriSyncChannel: 'masjid_hijri_sync',
  },
  routes: {
    home: '/',
    ramadan: '/ramadan',
    community: '/community',
    display: '/display',
    admin: '/admin',
    privacy: '/privacy',
    terms: '/terms',
  },
} as const;
