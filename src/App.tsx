import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AtmosphericSky } from './components/layout/AtmosphericSky';
import { NotFoundPage } from './components/common/NotFoundPage';
import { PublicTimetable } from './features/prayer-times/PublicTimetable';
import { usePrayerAtmosphere } from './hooks/usePrayerAtmosphere';
import type {
  AppRoute,
  Language,
  PublicPlatformPayload,
  TimetablePayload,
} from './types/timetable';
import type { ShareCardPayload } from './features/community/ShareCardModal';
import { APP_CONFIG } from './config/app-config';
import { DEFAULT_ISLAMIC_DATE_CONFIG } from './config/islamic-date-config';
import { LEGAL_CONTENT } from './constants/legalContent';
import { OFFICIAL_SCHEDULE_VERSION } from './utils/annualScheduleData';
import {
  APP_BUILD_ID,
  APP_BUILD_STORAGE_KEY,
  TIMETABLE_CACHE_STORAGE_KEY,
} from './utils/cacheVersion';
import { buildInstantInitialTimetable } from './utils/instantTimetable';
import { getKarachiNow } from './utils/karachiClock';

const AdminPanel = lazy(() =>
  import('./features/admin/AdminPanel').then((m) => ({ default: m.AdminPanel })),
);
const RamadanSection = lazy(() =>
  import('./features/ramadan/RamadanSection').then((m) => ({ default: m.RamadanSection })),
);
const CommunityPage = lazy(() =>
  import('./features/community/CommunityPage').then((m) => ({ default: m.CommunityPage })),
);
const LegalPage = lazy(() =>
  import('./features/community/LegalPage').then((m) => ({ default: m.LegalPage })),
);
const DigitalDisplay = lazy(() =>
  import('./features/tv-display/DigitalDisplay').then((m) => ({ default: m.DigitalDisplay })),
);
const MonthlyCalendarModal = lazy(() =>
  import('./features/prayer-times/MonthlyCalendarModal').then((m) => ({ default: m.MonthlyCalendarModal })),
);
const ShareCardModal = lazy(() =>
  import('./features/community/ShareCardModal').then((m) => ({ default: m.ShareCardModal })),
);
const SmartSearchModal = lazy(() =>
  import('./components/common/SmartSearchModal').then((m) => ({ default: m.SmartSearchModal })),
);

function parseRouteFromPath(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/index.html') return 'home';
  if (clean === '/ramadan') return 'ramadan';
  if (clean === '/community' || clean === '/about' || clean === '/contact') return 'community';
  if (clean === '/display' || clean === '/tv') return 'display';
  if (clean === '/admin') return 'admin';
  if (clean === '/privacy' || clean === '/privacy-policy') return 'privacy';
  if (clean === '/terms' || clean === '/terms-and-conditions') return 'terms';
  return 'notfound';
}

function getRoutePath(route: AppRoute): string {
  switch (route) {
    case 'home':
      return APP_CONFIG.routes.home;
    case 'ramadan':
      return APP_CONFIG.routes.ramadan;
    case 'community':
      return APP_CONFIG.routes.community;
    case 'display':
      return APP_CONFIG.routes.display;
    case 'admin':
      return APP_CONFIG.routes.admin;
    case 'privacy':
      return APP_CONFIG.routes.privacy;
    case 'terms':
      return APP_CONFIG.routes.terms;
    default:
      return APP_CONFIG.routes.home;
  }
}

const EMPTY_PLATFORM: PublicPlatformPayload = {
  ramadan: {
    settings: {
      is_enabled: 0,
      year_hijri: 1447,
      taraweeh_time: '',
      taraweeh_note_en: '',
      taraweeh_note_ur: '',
      khatam_date: '',
      khatam_note_en: '',
      khatam_note_ur: '',
      laylat_qadr_note_en: '',
      laylat_qadr_note_ur: '',
      eid_note_en: '',
      eid_note_ur: '',
    },
    calendar: [],
  },
  mosqueInfo: {
    about_en: '',
    about_ur: '',
    history_en: '',
    history_ur: '',
    address: '',
    phone: '',
    whatsapp: '',
    email: '',
    maps_url: '',
    imam_name: '',
    imam_bio_en: '',
    imam_bio_ur: '',
    facilities_en: '',
    facilities_ur: '',
  },
  events: [],
  karachiDate: '',
};

function getInitialTimetable(): TimetablePayload {
  try {
    const cachedBuild = localStorage.getItem(APP_BUILD_STORAGE_KEY);
    if (APP_BUILD_ID !== 'dev' && cachedBuild !== APP_BUILD_ID) {
      localStorage.removeItem(TIMETABLE_CACHE_STORAGE_KEY);
      return buildInstantInitialTimetable();
    }
    const cached = localStorage.getItem(TIMETABLE_CACHE_STORAGE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as TimetablePayload;
      const todayKarachi = getKarachiNow().isoDate;
      const versionMatch =
        typeof parsed?.scheduleMeta?.version === 'string' &&
        parsed.scheduleMeta.version.startsWith(OFFICIAL_SCHEDULE_VERSION);
      if (parsed?.date?.karachiIso === todayKarachi && versionMatch) {
        return parsed;
      }
      localStorage.removeItem(TIMETABLE_CACHE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage parse/access errors
  }
  return buildInstantInitialTimetable();
}

const PageLoader = () => (
  <div className="min-h-dvh flex items-center justify-center p-4 bg-[#071A3D]">
    <div className="w-8 h-8 rounded-full border-2 border-[#93C5FD]/25 border-t-[#93C5FD] animate-spin" />
  </div>
);

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parseRouteFromPath(window.location.pathname) : 'home',
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [monthlyOpen, setMonthlyOpen] = useState(false);
  const [shareCard, setShareCard] = useState<ShareCardPayload | null>(null);
  const [platform, setPlatform] = useState<PublicPlatformPayload>(EMPTY_PLATFORM);

  const [language, setLanguage] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('masjid_lang');
      return saved === 'ur' ? 'ur' : 'en';
    } catch {
      return 'en';
    }
  });
  const [reduceMotion, setReduceMotion] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('masjid_reduce_motion');
      if (saved !== null) return saved === 'true';
      return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    } catch {
      return false;
    }
  });
  const [textScale, setTextScale] = useState<'normal' | 'large' | 'xl'>(() => {
    try {
      const saved = localStorage.getItem('masjid_text_scale');
      if (saved === 'large' || saved === 'xl') return saved;
    } catch {
      // ignore
    }
    return 'normal';
  });

  const [timetable, setTimetable] = useState<TimetablePayload>(() => getInitialTimetable());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef<Promise<void> | null>(null);
  const atmosphere = usePrayerAtmosphere(timetable, route !== 'admin');

  useEffect(() => {
    const pct = textScale === 'xl' ? '112%' : textScale === 'large' ? '106%' : '100%';
    document.documentElement.style.fontSize = pct;
  }, [textScale]);

  useEffect(() => {
    const onPopState = () => setRoute(parseRouteFromPath(window.location.pathname));
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setMonthlyOpen(false);
        setShareCard(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const metaByRoute: Record<
      AppRoute,
      { title: string; description: string; path: string; robots: string }
    > = {
      home: {
        title: `${APP_CONFIG.nameEn} | ${APP_CONFIG.nameAr} | Daily Prayer Timetable`,
        description:
          "Official daily prayer timetable, Karachi Maghrib timings, Hijri calendar, Jumu'ah, Eid, and announcements for Masjid-e-Bilal (مسجدِ بلال).",
        path: '/',
        robots: 'index, follow',
      },
      ramadan: {
        title: `Ramadan Timetable | ${APP_CONFIG.nameEn}`,
        description:
          'Official Ramadan Sehri, Iftar, Taraweeh, and Khatam schedule for Masjid-e-Bilal in Karachi, Pakistan.',
        path: '/ramadan',
        robots: 'index, follow',
      },
      community: {
        title: `About, Events & Contact | ${APP_CONFIG.nameEn}`,
        description:
          'About Masjid-e-Bilal, upcoming mosque programs, facilities, and contact form for mosque administration.',
        path: '/community',
        robots: 'index, follow',
      },
      display: {
        title: `Digital TV Display | ${APP_CONFIG.nameEn}`,
        description:
          'Full-screen prayer timetable TV display with live Pakistan clock, official Hijri date, and next prayer countdown.',
        path: '/display',
        robots: 'noindex, follow',
      },
      admin: {
        title: `Admin Panel | ${APP_CONFIG.nameEn}`,
        description: 'Authorized administration panel for Masjid-e-Bilal prayer timings and settings.',
        path: '/admin',
        robots: 'noindex, nofollow',
      },
      privacy: {
        title: `${LEGAL_CONTENT.privacy.titleEn} | ${APP_CONFIG.nameEn}`,
        description: LEGAL_CONTENT.privacy.descriptionEn,
        path: '/privacy',
        robots: 'index, follow',
      },
      terms: {
        title: `${LEGAL_CONTENT.terms.titleEn} | ${APP_CONFIG.nameEn}`,
        description: LEGAL_CONTENT.terms.descriptionEn,
        path: '/terms',
        robots: 'index, follow',
      },
      notfound: {
        title: `Page Not Found | ${APP_CONFIG.nameEn}`,
        description: 'The requested page could not be found on Masjid-e-Bilal.',
        path: window.location.pathname,
        robots: 'noindex, nofollow',
      },
    };
    const meta = metaByRoute[route];
    document.title = meta.title;

    const upsertMeta = (selector: string, attr: 'name' | 'property', key: string, content: string) => {
      let el = document.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    const base = window.location.origin.includes('vercel.app')
      ? APP_CONFIG.productionUrl
      : window.location.origin;
    const canonicalUrl = `${base}${meta.path}`;

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = canonicalUrl;

    upsertMeta('meta[name="description"]', 'name', 'description', meta.description);
    upsertMeta('meta[name="robots"]', 'name', 'robots', meta.robots);
    upsertMeta('meta[property="og:title"]', 'property', 'og:title', meta.title);
    upsertMeta('meta[property="og:description"]', 'property', 'og:description', meta.description);
    upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
    upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', meta.title);
    upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', meta.description);
  }, [route]);

  const fetchTimetable = useCallback((forceFresh = false) => {
    if (inFlightRef.current && !forceFresh) {
      return inFlightRef.current;
    }

    const task = (async () => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);
      try {
        setError('');
        const endpoint = forceFresh
          ? `/api/timetable/today?fresh=1&_t=${Date.now()}`
          : '/api/timetable/today';
        const res = await fetch(endpoint, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok) throw new Error('Unable to load daily prayer timetable');
        const data = (await res.json()) as TimetablePayload;
        setTimetable(data);
        try {
          localStorage.setItem('masjid_cached_timetable', JSON.stringify(data));
        } catch {
          // Ignore storage quota errors
        }
      } catch {
        try {
          const { buildClientFallbackTimetable } = await import('./utils/fallbackTimetable');
          const fallback = await buildClientFallbackTimetable();
          setTimetable(fallback);
          setError('');
        } catch (fallbackErr) {
          setError((fallbackErr as Error).message || 'Network error');
        }
      } finally {
        window.clearTimeout(timer);
        setLoading(false);
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = task;
    return task;
  }, []);

  const fetchPlatform = useCallback(async () => {
    try {
      const res = await fetch('/api/platform/public', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as PublicPlatformPayload;
      setPlatform(json);
    } catch {
      // keep existing state cleanly
    }
  }, []);

  const hijriVersionRef = useRef<string>('');

  useEffect(() => {
    fetchTimetable(false);
    fetchPlatform();

    const checkHijriVersion = async () => {
      try {
        const res = await fetch(`/api/hijri/version?_t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const v = (await res.json()) as {
          configVersion?: number;
          karachiIso?: string;
          afterMaghrib?: boolean;
          day?: number;
          monthEn?: string;
        };
        const sig = `${v.configVersion ?? 0}|${v.karachiIso ?? ''}|${Boolean(v.afterMaghrib)}|${v.day ?? 0}|${v.monthEn ?? ''}`;
        if (hijriVersionRef.current && hijriVersionRef.current !== sig) {
          fetchTimetable(true);
        }
        hijriVersionRef.current = sig;
      } catch {
        // Ignore transient network errors during background version check
      }
    };

    const versionInterval = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        void checkHijriVersion();
      }
    }, DEFAULT_ISLAMIC_DATE_CONFIG.syncPollIntervalMs);

    const interval = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        fetchTimetable(false);
        fetchPlatform();
      }
    }, 1000 * 60 * 2);

    const onVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void checkHijriVersion();
        fetchTimetable(true);
        fetchPlatform();
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('masjid_hijri_sync');
        bc.onmessage = () => {
          fetchTimetable(true);
          fetchPlatform();
        };
      }
    } catch {
      bc = null;
    }

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    return () => {
      window.clearInterval(versionInterval);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      try {
        bc?.close();
      } catch {
        // ignore
      }
    };
  }, [fetchTimetable, fetchPlatform]);

  const navigate = useCallback(
    (nextRoute: AppRoute, options?: { sectionId?: string }) => {
      setRoute(nextRoute);
      const nextPath = getRoutePath(nextRoute);
      if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
        window.history.pushState({}, '', nextPath);
      }
      if (options?.sectionId) {
        window.setTimeout(() => {
          document.getElementById(options.sectionId!)?.scrollIntoView({ behavior: 'smooth' });
        }, 120);
      } else {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [],
  );

  const handleLanguageChange = useCallback((lang: Language) => {
    setLanguage(lang);
    try {
      localStorage.setItem('masjid_lang', lang);
    } catch {
      // ignore
    }
  }, []);

  const handleToggleReduceMotion = useCallback(() => {
    setReduceMotion((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('masjid_reduce_motion', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleCycleTextScale = useCallback(() => {
    setTextScale((prev) => {
      const next = prev === 'normal' ? 'large' : prev === 'large' ? 'xl' : 'normal';
      try {
        localStorage.setItem('masjid_text_scale', next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleDataUpdated = useCallback(() => {
    fetchTimetable(true);
    fetchPlatform();
  }, [fetchTimetable, fetchPlatform]);

  const handleRefresh = useCallback(() => fetchTimetable(true), [fetchTimetable]);

  return (
    <>
      {route !== 'admin' && (
        <AtmosphericSky phase={atmosphere.phase} reduceMotion={reduceMotion} />
      )}

      {route === 'admin' && (
        <Suspense fallback={<PageLoader />}>
          <AdminPanel
            onBackToSite={() => navigate('home')}
            onDataUpdated={handleDataUpdated}
          />
        </Suspense>
      )}

      {route === 'display' && (
        <div className="atm-content-layer">
          <Suspense fallback={<PageLoader />}>
            <DigitalDisplay
              data={timetable}
              atmosphere={atmosphere}
              onExit={() => navigate('home')}
              onRefresh={handleRefresh}
            />
          </Suspense>
        </div>
      )}

      {route === 'notfound' && (
        <div className="atm-content-layer">
          <NotFoundPage onNavigate={navigate} />
        </div>
      )}

      {(route === 'ramadan' || route === 'community' || route === 'privacy' || route === 'terms') && (
        <div
          className="min-h-dvh text-[#f5f5f7] pt-5 sm:pt-7 logo-watermark-bg atm-content-layer"
          dir={language === 'ur' ? 'rtl' : 'ltr'}
        >
          <Suspense fallback={<PageLoader />}>
            {route === 'ramadan' && (
              <RamadanSection
                language={language}
                settings={platform.ramadan.settings}
                calendar={platform.ramadan.calendar}
                announcements={timetable.announcements}
                onShareCard={setShareCard}
                onBackHome={() => navigate('home')}
              />
            )}
            {route === 'community' && (
              <CommunityPage
                language={language}
                mosqueInfo={platform.mosqueInfo}
                events={platform.events}
                onBackHome={() => navigate('home')}
              />
            )}
            {(route === 'privacy' || route === 'terms') && (
              <LegalPage
                type={route}
                language={language}
                onNavigate={(r) => navigate(r)}
              />
            )}
          </Suspense>
        </div>
      )}

      {route === 'home' && (
        <div className="atm-content-layer">
          <PublicTimetable
            data={timetable}
            loading={loading}
            error={error}
            language={language}
            onLanguageChange={handleLanguageChange}
            reduceMotion={reduceMotion}
            onToggleReduceMotion={handleToggleReduceMotion}
            onOpenAdmin={() => navigate('admin')}
            onRefresh={handleRefresh}
            onNavigate={(r) => navigate(r)}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenMonthlyCalendar={() => setMonthlyOpen(true)}
            onShareCard={setShareCard}
            ramadanEnabled={Boolean(platform.ramadan.settings.is_enabled)}
            textScale={textScale}
            onCycleTextScale={handleCycleTextScale}
          />
        </div>
      )}

      {/* Lazy-loaded global modals */}
      {monthlyOpen && (
        <Suspense fallback={null}>
          <MonthlyCalendarModal
            open={monthlyOpen}
            onClose={() => setMonthlyOpen(false)}
            language={language}
          />
        </Suspense>
      )}
      {shareCard && (
        <Suspense fallback={null}>
          <ShareCardModal
            card={shareCard}
            language={language}
            onClose={() => setShareCard(null)}
          />
        </Suspense>
      )}
      {searchOpen && (
        <Suspense fallback={null}>
          <SmartSearchModal
            open={searchOpen}
            onClose={() => setSearchOpen(false)}
            language={language}
            timetable={timetable}
            events={platform.events}
            onNavigate={navigate}
          />
        </Suspense>
      )}
    </>
  );
}
