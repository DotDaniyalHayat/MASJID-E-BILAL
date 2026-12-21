declare const __APP_BUILD_ID__: string | undefined;

export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.length > 0
    ? __APP_BUILD_ID__
    : 'dev';

export const APP_BUILD_STORAGE_KEY = 'masjid_app_build_id';
export const TIMETABLE_CACHE_STORAGE_KEY = 'masjid_cached_timetable';

const LEGACY_THEME_STORAGE_KEYS = [
  'masjid_theme',
  'masjid_active_theme',
  'masjid_atmosphere',
  'masjid_atmosphere_phase',
  'masjid_sky_phase',
  'masjid_atmosphere_override',
  'masjid_ui_theme',
  'masjid_sw_version',
  'atmosphere_phase',
  'color-theme',
  'theme',
];

function safeClearKeys(storage: Storage | undefined, keys: string[]): void {
  if (!storage) return;
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage access errors (private browsing / restricted storage)
    }
  }
}

/**
 * Purges old Workbox / runtime cache buckets from older deploys while preserving
 * current build caches and third-party font caches.
 */
export async function purgeStaleBrowserCaches(activeBuildId: string = APP_BUILD_ID): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cacheNames = await window.caches.keys();
    const deletions = cacheNames
      .filter((name) => {
        if (name === 'google-fonts-cache' || name === 'gstatic-fonts-cache') {
          return false;
        }
        const isAppCache =
          name.startsWith('masjid-') ||
          name.startsWith('workbox-') ||
          name.includes('precache');
        return isAppCache && !name.includes(activeBuildId);
      })
      .map((name) => window.caches.delete(name));
    await Promise.all(deletions);
  } catch {
    // Ignore cache API errors
  }
}

/**
 * Synchronously checks build version on app boot before React mounts.
 * When a new deployment is detected, invalidates legacy theme keys and cached
 * timetable payloads cleanly while preserving language, motion, text scale, alerts,
 * and admin session state.
 */
export function syncBuildCacheAndThemeStorage(): {
  versionChanged: boolean;
  previousBuildId: string | null;
  currentBuildId: string;
} {
  if (typeof window === 'undefined') {
    return {
      versionChanged: false,
      previousBuildId: null,
      currentBuildId: APP_BUILD_ID,
    };
  }

  let previousBuildId: string | null = null;
  try {
    previousBuildId = window.localStorage.getItem(APP_BUILD_STORAGE_KEY);
  } catch {
    previousBuildId = null;
  }

  const versionChanged =
    APP_BUILD_ID !== 'dev' && previousBuildId !== null && previousBuildId !== APP_BUILD_ID;

  // Always clear deprecated legacy theme keys so stale theme flags cannot flash
  safeClearKeys(window.localStorage, LEGACY_THEME_STORAGE_KEYS);
  safeClearKeys(window.sessionStorage, LEGACY_THEME_STORAGE_KEYS);

  if (versionChanged || (APP_BUILD_ID !== 'dev' && previousBuildId === null)) {
    // Force fresh timetable fetch on new build deploy
    safeClearKeys(window.localStorage, [TIMETABLE_CACHE_STORAGE_KEY]);
    try {
      window.localStorage.setItem(APP_BUILD_STORAGE_KEY, APP_BUILD_ID);
    } catch {
      // Ignore storage quota errors
    }
  }

  if (APP_BUILD_ID !== 'dev') {
    void purgeStaleBrowserCaches(APP_BUILD_ID);
  }

  return {
    versionChanged,
    previousBuildId,
    currentBuildId: APP_BUILD_ID,
  };
}
