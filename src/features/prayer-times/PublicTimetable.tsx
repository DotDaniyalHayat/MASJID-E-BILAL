import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellOff,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Sparkles,
  Tv,
  Users,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import {
  SUPPORTED_COUNTRIES,
  isTimeAfterMaghrib,
  type SupportedCountryCode,
} from '../../config/islamic-date-config';
import type { AppRoute, Language, TimetablePayload } from '../../types/timetable';
import type { ShareCardPayload } from '../community/ShareCardModal';
import { COPY, MONTH_NAMES_EN, MONTH_NAMES_UR } from '../../utils/i18n';
import {
  computeNextPrayer,
  formatTime24ToUrduPhrase,
  getActivePrayerState,
  getKarachiNow,
  type KarachiClockSnapshot,
} from '../../utils/karachiClock';
import { KarachiClockDisplay } from './KarachiClockDisplay';
import { SunSpotLayer } from '../../atmosphere';
import { MosqueEmblem } from '../../components/common/MosqueEmblem';
import { PrayerCard } from './PrayerCard';

const AnnualScheduleModal = lazy(() =>
  import('./AnnualScheduleModal').then((m) => ({ default: m.AnnualScheduleModal })),
);
const LegalModal = lazy(() =>
  import('../community/LegalModal').then((m) => ({ default: m.LegalModal })),
);

interface PublicTimetableProps {
  data: TimetablePayload | null;
  loading: boolean;
  error: string;
  language: Language;
  onLanguageChange: (lang: Language) => void;
  reduceMotion: boolean;
  onToggleReduceMotion: () => void;
  onOpenAdmin: () => void;
  onRefresh: () => void;
  onNavigate?: (route: AppRoute) => void;
  onOpenSearch?: () => void;
  onOpenMonthlyCalendar?: () => void;
  onShareCard?: (card: ShareCardPayload) => void;
  ramadanEnabled?: boolean;
  textScale?: 'normal' | 'large' | 'xl';
  onCycleTextScale?: () => void;
}

export const PublicTimetable: React.FC<PublicTimetableProps> = ({
  data,
  loading,
  error,
  language,
  onLanguageChange,
  reduceMotion,
  onToggleReduceMotion,
  onOpenAdmin,
  onRefresh,
  onNavigate,
  onOpenSearch,
  onOpenMonthlyCalendar,
  onShareCard,
  ramadanEnabled,
  textScale = 'normal',
  onCycleTextScale,
}) => {
  const t = COPY[language];
  const isUrdu = language === 'ur';
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [minuteClock, setMinuteClock] = useState<KarachiClockSnapshot>(() => getKarachiNow());
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [expandedActiveKey, setExpandedActiveKey] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const desktopMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const closeMenus = () => {
      setQuickMenuOpen(false);
      setMobileMenuOpen(false);
    };
    window.addEventListener('popstate', closeMenus);
    return () => window.removeEventListener('popstate', closeMenus);
  }, []);

  useEffect(() => {
    if (!quickMenuOpen && !mobileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (
        headerRef.current?.contains(target) ||
        desktopMenuRef.current?.contains(target) ||
        mobileDrawerRef.current?.contains(target)
      ) {
        return;
      }
      setQuickMenuOpen(false);
      setMobileMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuickMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [quickMenuOpen, mobileMenuOpen]);

  useEffect(() => {
    if (!showIOSGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showIOSGuide]);

  const toggleActivePrayerDetails = (key: string) => {
    setExpandedActiveKey((prev) => (prev === key ? null : key));
  };

  const scrollToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
    setQuickMenuOpen(false);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }
  };

  // Visitor browser alert subscription state (opt-in only, never auto-requested)
  const [alertsSubscribed, setAlertsSubscribed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('masjid_alerts_subscribed') === 'true';
    } catch {
      return false;
    }
  });
  const [alertFeedback, setAlertFeedback] = useState('');

  const handleMinuteTick = useCallback((snapshot: KarachiClockSnapshot) => {
    setMinuteClock(snapshot);
  }, []);

  // Poll for newly published mosque notifications when visitor opted in
  useEffect(() => {
    if (!alertsSubscribed) return;
    let lastId = Number(localStorage.getItem('masjid_last_dispatch_id') || '0');
    const checkDispatches = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const res = await fetch(`/api/notifications/latest?sinceId=${lastId}`);
        if (!res.ok) return;
        const json = (await res.json()) as {
          dispatches?: Array<{ id: number; title: string; body: string }>;
        };
        const items = json.dispatches || [];
        if (items.length > 0) {
          const newest = items[0];
          lastId = newest.id;
          localStorage.setItem('masjid_last_dispatch_id', String(newest.id));
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(`Masjid-e-Bilal: ${newest.title}`, {
              body: newest.body,
              icon: '/pwa-192x192.png?v=20261219',
            });
          }
        }
      } catch {
        // Silent network retry
      }
    };
    const timer = window.setInterval(checkDispatches, 30000);
    return () => window.clearInterval(timer);
  }, [alertsSubscribed]);

  // Visitor-only Hijri country view (never modifies mosque's official Pakistan date or TV Display)
  const [visitorCountry, setVisitorCountry] = useState<SupportedCountryCode>('PK');
  const [visitorHijri, setVisitorHijri] = useState<TimetablePayload['date']['hijri'] | null>(null);

  const visitorMaghribFlipped = useMemo(() => {
    if (visitorCountry === 'PK' || !visitorHijri?.maghribTransitionEnabled) return false;
    return isTimeAfterMaghrib(
      new Date(),
      visitorHijri.timezone || 'UTC',
      visitorHijri.maghribTime24,
    );
  }, [visitorCountry, visitorHijri?.maghribTransitionEnabled, visitorHijri?.timezone, visitorHijri?.maghribTime24, minuteClock]);

  useEffect(() => {
    if (visitorCountry === 'PK') {
      setVisitorHijri(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/hijri/current?country=${encodeURIComponent(visitorCountry)}&_t=${Date.now()}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!cancelled && json && json.day) {
          setVisitorHijri(json as TimetablePayload['date']['hijri']);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    visitorCountry,
    data?.date?.hijri?.configVersion,
    data?.date?.hijri?.afterMaghrib,
    visitorMaghribFlipped,
  ]);

  const displayedHijri =
    visitorCountry !== 'PK' && visitorHijri ? visitorHijri : data?.date?.hijri;

  const countdown = useMemo(() => {
    if (!data) return null;
    return computeNextPrayer(data.prayers, minuteClock);
  }, [data, minuteClock]);

  const qazaEnabled = Boolean(data?.qazaConfig?.enabledOnPublic);

  const activePrayerState = useMemo(() => {
    if (!data || !qazaEnabled) {
      return {
        activePrayer: null,
        endingStatus: { isInActiveWindow: false, isEndingSoon: false, remainingMinutes: 0 },
      };
    }
    return getActivePrayerState(
      data.prayers,
      minuteClock,
      data.qazaConfig?.warningThresholdMinutes ?? 20,
      data.qazaConfig?.ishaEndRule,
    );
  }, [data, qazaEnabled, minuteClock]);

  const handleToggleAlerts = async () => {
    setAlertFeedback('');
    if (alertsSubscribed) {
      const token = localStorage.getItem('masjid_sub_token') || '';
      if (token) {
        await fetch('/api/notifications/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpointOrToken: token }),
        }).catch(() => {});
      }
      localStorage.setItem('masjid_alerts_subscribed', 'false');
      setAlertsSubscribed(false);
      return;
    }

    if (typeof Notification === 'undefined') {
      setAlertFeedback(
        isUrdu
          ? 'اس براؤزر میں اطلاعات دستیاب نہیں ہیں۔'
          : 'Browser notifications are not supported on this device.',
      );
      return;
    }

    if (Notification.permission === 'denied') {
      setAlertFeedback(
        isUrdu
          ? 'اطلاعات کی اجازت براؤزر میں بند ہے؛ براہ کرم براؤزر سیٹنگز سے فعال کریں۔'
          : 'Notifications are currently blocked in browser settings.',
      );
      return;
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      try {
        localStorage.setItem('masjid_alerts_declined', 'true');
      } catch {
        // ignore
      }
      setAlertFeedback(
        isUrdu
          ? 'براہ کرم براؤزر سیٹنگز سے اطلاعات کی اجازت دیں۔'
          : 'Notification permission was declined.',
      );
      return;
    }

    let token = localStorage.getItem('masjid_sub_token');
    if (!token) {
      token = `web-${crypto.randomUUID()}`;
      localStorage.setItem('masjid_sub_token', token);
    }

    await fetch('/api/notifications/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpointOrToken: token,
        deviceLabel: navigator.userAgent.slice(0, 60),
      }),
    }).catch(() => {});

    localStorage.setItem('masjid_alerts_subscribed', 'true');
    setAlertsSubscribed(true);
  };

  const formatEffectiveMonthDay = (month: number, day: number) => {
    const mName = isUrdu ? MONTH_NAMES_UR[month - 1] : MONTH_NAMES_EN[month - 1];
    return `${String(day).padStart(2, '0')} ${mName}`;
  };

  const weekdayText = data
    ? isUrdu
      ? t.weekdays[data.date.weekdayEn] || data.date.weekdayEn
      : data.date.weekdayEn
    : '';

  const activePrayer = qazaEnabled ? activePrayerState.activePrayer : null;
  const upcomingPrayer = countdown?.nextPrayer || null;
  const featuredMobilePrayer = activePrayer || upcomingPrayer || data?.prayers[0] || null;
  const remainingMobilePrayers = useMemo(() => {
    if (!data) return [];
    if (!featuredMobilePrayer) return data.prayers;
    return data.prayers.filter((p) => p.key !== featuredMobilePrayer.key);
  }, [data, featuredMobilePrayer]);

  const sunriseDisplay = data?.qazaConfig?.astronomicalSnapshot?.sunrise12 || '-';
  const jumuahNoteText = data ? (isUrdu ? data.jumuah.noteUr : data.jumuah.noteEn) : '';

  return (
    <div
      className={`min-h-dvh text-[#f5f5f7] flex flex-col logo-watermark-bg atm-text-crisp ${
        reduceMotion ? 'reduce-motion' : ''
      }`}
      dir={isUrdu ? 'rtl' : 'ltr'}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[10060] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-[#2563EB] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        {isUrdu ? 'مرکزی مواد پر جائیں' : 'Skip to main content'}
      </a>
      {/* Always-Pinned Floating Liquid Glass Header (rendered via React portal on document.body) */}
      {(() => {
        const floatingHeader = (
          <header ref={headerRef} className="liquid-glass-header" dir="ltr">
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4 min-h-[70px] sm:min-h-[82px] py-2 px-3 sm:px-5">
              {/* LEFT: Mobile/Tablet Menu Trigger + Desktop Left Navigation */}
              <div className="justify-self-start flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    setMobileMenuOpen((prev) => !prev);
                  }}
                  aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  aria-expanded={mobileMenuOpen}
                  aria-controls="mobile-navigation-drawer"
                  className="lg:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl liquid-glass-control hover:bg-white/15 text-white transition-all cursor-pointer shrink-0"
                >
                  {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                </button>

                <nav
                  aria-label="Primary navigation left"
                  className="hidden lg:flex items-center gap-1"
                >
                  <button
                    type="button"
                    onClick={() => scrollToSection('section-timings')}
                    className={`min-h-[38px] px-3 rounded-xl text-sm font-medium text-slate-100 hover:text-white hover:bg-white/12 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      isUrdu ? 'font-urdu leading-snug' : ''
                    }`}
                  >
                    {t.navTimings}
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollToSection('section-jumuah')}
                    className={`min-h-[38px] px-3 rounded-xl text-sm font-medium text-slate-100 hover:text-white hover:bg-white/12 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      isUrdu ? 'font-urdu leading-snug' : ''
                    }`}
                  >
                    {t.navJumuah}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      setShowScheduleModal(true);
                    }}
                    className={`min-h-[38px] px-3 rounded-xl text-sm font-medium text-slate-100 hover:text-white hover:bg-white/12 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                      isUrdu ? 'font-urdu leading-snug' : ''
                    }`}
                  >
                    {t.navSchedule}
                  </button>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => setQuickMenuOpen((prev) => !prev)}
                      aria-expanded={quickMenuOpen}
                      aria-controls="platform-quick-menu"
                      className={`min-h-[38px] px-3 rounded-xl text-sm font-medium inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        quickMenuOpen
                          ? 'bg-white/20 text-white shadow-inner'
                          : 'text-slate-100 hover:text-white hover:bg-white/12'
                      } ${isUrdu ? 'font-urdu leading-snug' : ''}`}
                    >
                      <span>{isUrdu ? 'مینو' : 'Menu'}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#93C5FD] transition-transform duration-200 ${
                          quickMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                </nav>
              </div>

              {/* CENTER: Prominent Centered Official Logo & Title Stack */}
              <div className="justify-self-center flex flex-col items-center justify-center text-center min-w-0 pointer-events-none select-none px-2">
                <img
                  src="/assets/logo-mark.webp?v=20261219b"
                  alt="Masjid-e-Bilal Official Logo"
                  width={36}
                  height={44}
                  decoding="async"
                  fetchPriority="high"
                  className="h-8 sm:h-10 w-auto mx-auto object-contain shrink-0 drop-shadow-[0_2px_10px_rgba(96,165,250,0.45)]"
                />
                <h1 className="font-masjid text-xs sm:text-sm md:text-[15px] font-bold tracking-[0.08em] sm:tracking-[0.11em] text-white whitespace-nowrap leading-tight mt-0.5 drop-shadow-[0_2px_8px_rgba(255,255,255,0.25)]">
                  MASJID-E-BILAL
                </h1>
                <div
                  className="font-calligraphy text-[11px] sm:text-[13px] text-[#DBEAFE] leading-snug whitespace-nowrap"
                  dir="rtl"
                  lang="ar"
                >
                  مسجدِ بلال
                </div>
              </div>

              {/* RIGHT: Utility Controls (Notices, Animations On, English / اردو, Install, Settings) */}
              <div className="justify-self-end flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => scrollToSection('section-notices')}
                  className={`hidden lg:inline-flex items-center min-h-[38px] px-3 rounded-xl text-sm font-medium text-slate-100 hover:text-white hover:bg-white/12 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    isUrdu ? 'font-urdu leading-snug' : ''
                  }`}
                >
                  {t.navNotices}
                </button>

                {/* Animations On / Reduced motion toggle */}
                <button
                  type="button"
                  onClick={onToggleReduceMotion}
                  title={reduceMotion ? t.standardMotion : t.reduceMotion}
                  aria-label={reduceMotion ? t.standardMotion : t.reduceMotion}
                  className={`hidden xl:flex min-h-[38px] px-3 items-center gap-1.5 rounded-xl border text-[13px] font-medium transition-all cursor-pointer shrink-0 ${
                    reduceMotion
                      ? 'border-blue-400 bg-blue-500/20 text-blue-100 shadow-inner'
                      : 'liquid-glass-control text-slate-200 hover:text-white hover:bg-white/15'
                  }`}
                >
                  <Sparkles className="w-4 h-4 shrink-0 text-[#93C5FD]" />
                  <span className={`whitespace-nowrap ${isUrdu ? 'font-urdu leading-snug' : ''}`}>
                    {reduceMotion ? t.reduceMotion : t.standardMotion}
                  </span>
                </button>

                {/* Language Switch: English | اردو */}
                <div
                  className="flex items-center p-0.5 rounded-xl bg-black/30 border border-white/18 shadow-inner shrink-0"
                  role="group"
                  aria-label="Language switch"
                >
                  <button
                    type="button"
                    onClick={() => onLanguageChange('en')}
                    className={`min-h-[34px] px-2.5 sm:px-3 rounded-lg text-xs sm:text-[13px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      language === 'en'
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <span className="sm:hidden">EN</span>
                    <span className="hidden sm:inline">English</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLanguageChange('ur')}
                    className={`min-h-[34px] px-2.5 sm:px-3 rounded-lg text-xs sm:text-[13px] font-urdu leading-snug font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      language === 'ur'
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    اردو
                  </button>
                </div>

                {/* PWA Install Button */}
                {!isInstalled && isInstallable && (
                  <button
                    type="button"
                    onClick={install}
                    aria-label="Install Masjid-e-Bilal app"
                    className="hidden sm:flex min-h-[38px] px-3 items-center gap-1.5 rounded-xl bg-blue-600 text-white text-[13px] font-semibold hover:bg-blue-500 transition-all shadow-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    <span className="hidden xl:inline">Install</span>
                  </button>
                )}

                {/* Admin Panel Access Icon */}
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    setMobileMenuOpen(false);
                    onOpenAdmin();
                  }}
                  aria-label={t.adminAccess}
                  title={t.adminAccess}
                  className="hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl liquid-glass-control text-slate-200 hover:text-white hover:bg-white/20 transition-all cursor-pointer shrink-0"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
            </div>
          </header>
        );

        const portaledMenus = (
          <>
            {/* Desktop Floating Quick Menu Dropdown Portal */}
            {quickMenuOpen && onNavigate && (
              <div
                ref={desktopMenuRef}
                id="platform-quick-menu"
                role="region"
                aria-label="Platform sections menu"
                dir={isUrdu ? 'rtl' : 'ltr'}
                className="liquid-glass-menu-portal hidden lg:grid rounded-[24px] liquid-glass-surface p-3 grid-cols-3 gap-2 shadow-2xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    onNavigate('ramadan');
                  }}
                  className={`min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer border transition-colors ${
                    ramadanEnabled
                      ? 'bg-[#2563EB] text-white border-[#93C5FD]/60 hover:bg-[#1D4ED8]'
                      : 'bg-white/8 text-white border-white/12 hover:bg-white/16'
                  } ${isUrdu ? 'font-urdu' : ''}`}
                >
                  <Moon className="w-4 h-4 text-[#DBEAFE] shrink-0" />
                  <span>{isUrdu ? 'رمضان' : 'Ramadan'}</span>
                </button>
                {onOpenMonthlyCalendar && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      onOpenMonthlyCalendar();
                    }}
                    className={`min-h-[40px] px-3 rounded-xl bg-white/8 border border-white/12 text-xs sm:text-sm font-semibold text-white hover:bg-white/16 inline-flex items-center gap-2 cursor-pointer transition-colors ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    <CalendarDays className="w-4 h-4 text-[#93C5FD] shrink-0" />
                    <span>{isUrdu ? 'ماہانہ کیلنڈر' : 'Monthly Calendar'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    onNavigate('community');
                  }}
                  className={`min-h-[40px] px-3 rounded-xl bg-white/8 border border-white/12 text-xs sm:text-sm font-semibold text-white hover:bg-white/16 inline-flex items-center gap-2 cursor-pointer transition-colors ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <Users className="w-4 h-4 text-[#93C5FD] shrink-0" />
                  <span>{isUrdu ? 'رابطہ و تعارف' : 'About & Contact'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    onNavigate('display');
                  }}
                  className={`min-h-[40px] px-3 rounded-xl bg-white/8 border border-white/12 text-xs sm:text-sm font-semibold text-white hover:bg-white/16 inline-flex items-center gap-2 cursor-pointer transition-colors ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <Tv className="w-4 h-4 text-[#93C5FD] shrink-0" />
                  <span>{isUrdu ? 'ٹی وی ڈسپلے' : 'TV Display'}</span>
                </button>
                {onOpenSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickMenuOpen(false);
                      onOpenSearch();
                    }}
                    aria-label="Search website"
                    className={`min-h-[40px] px-3 rounded-xl bg-white/8 border border-white/12 text-xs sm:text-sm font-semibold text-[#DBEAFE] hover:bg-white/16 inline-flex items-center gap-2 cursor-pointer transition-colors ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    <Search className="w-4 h-4 text-[#93C5FD] shrink-0" />
                    <span>{isUrdu ? 'تلاش' : 'Search'}</span>
                  </button>
                )}
                {onCycleTextScale && (
                  <button
                    type="button"
                    onClick={onCycleTextScale}
                    aria-label="Adjust text size"
                    title="Adjust text size"
                    className={`min-h-[40px] px-3 rounded-xl bg-white/8 border border-white/12 text-xs sm:text-sm font-semibold text-[#DBEAFE] hover:bg-white/16 inline-flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    <span>{isUrdu ? 'متن کا سائز' : 'Text Size'}</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {textScale === 'normal' ? 'A' : textScale === 'large' ? 'A+' : 'A++'}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Mobile Responsive Navigation Drawer Portal */}
            {mobileMenuOpen && (
              <div
                ref={mobileDrawerRef}
                id="mobile-navigation-drawer"
                role="region"
                aria-label="Mobile navigation menu"
                dir={isUrdu ? 'rtl' : 'ltr'}
                className="liquid-glass-menu-portal lg:hidden liquid-glass-surface rounded-[24px] px-4 py-3.5 space-y-2 shadow-2xl max-h-[calc(100dvh-116px)] overflow-y-auto"
              >
                <button
                  type="button"
                  onClick={() => scrollToSection('section-timings')}
                  className={`w-full min-h-[40px] px-3 rounded-xl flex items-center justify-between text-sm font-medium text-[#F7F5EE] hover:bg-white/12 transition-colors cursor-pointer ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <span>{t.navTimings}</span>
                  <ChevronRight className={`w-4 h-4 text-[#93C5FD] ${isUrdu ? 'rotate-180' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('section-jumuah')}
                  className={`w-full min-h-[40px] px-3 rounded-xl flex items-center justify-between text-sm font-medium text-[#F7F5EE] hover:bg-white/12 transition-colors cursor-pointer ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <span>{t.navJumuah}</span>
                  <ChevronRight className={`w-4 h-4 text-[#93C5FD] ${isUrdu ? 'rotate-180' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setShowScheduleModal(true);
                  }}
                  className={`w-full min-h-[40px] px-3 rounded-xl flex items-center justify-between text-sm font-medium text-[#F7F5EE] hover:bg-white/12 transition-colors cursor-pointer ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <span>{t.navSchedule}</span>
                  <CalendarDays className="w-4 h-4 text-[#93C5FD]" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('section-notices')}
                  className={`w-full min-h-[40px] px-3 rounded-xl flex items-center justify-between text-sm font-medium text-[#F7F5EE] hover:bg-white/12 transition-colors cursor-pointer ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <span>{t.navNotices}</span>
                  <ChevronRight className={`w-4 h-4 text-[#93C5FD] ${isUrdu ? 'rotate-180' : ''}`} />
                </button>

                {onNavigate && (
                  <div className="pt-1.5 border-t border-white/12 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onNavigate('ramadan');
                      }}
                      className={`min-h-[38px] px-2.5 rounded-xl bg-white/8 border border-white/12 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer ${
                        isUrdu ? 'font-urdu' : ''
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                      <span>{isUrdu ? 'رمضان' : 'Ramadan'}</span>
                    </button>
                    {onOpenMonthlyCalendar && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenMonthlyCalendar();
                        }}
                        className={`min-h-[38px] px-2.5 rounded-xl bg-white/8 border border-white/12 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer ${
                          isUrdu ? 'font-urdu' : ''
                        }`}
                      >
                        <CalendarDays className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                        <span>{isUrdu ? 'ماہانہ کیلنڈر' : 'Calendar'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onNavigate('display');
                      }}
                      className={`min-h-[38px] px-2.5 rounded-xl bg-white/8 border border-white/12 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer ${
                        isUrdu ? 'font-urdu' : ''
                      }`}
                    >
                      <Tv className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                      <span>{isUrdu ? 'ٹی وی ڈسپلے' : 'TV Display'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onNavigate('community');
                      }}
                      className={`min-h-[38px] px-2.5 rounded-xl bg-white/8 border border-white/12 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer ${
                        isUrdu ? 'font-urdu' : ''
                      }`}
                    >
                      <Users className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                      <span>{isUrdu ? 'رابطہ و تعارف' : 'Community'}</span>
                    </button>
                    {onOpenSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenSearch();
                        }}
                        className={`min-h-[38px] px-2.5 rounded-xl bg-white/8 border border-white/12 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer ${
                          isUrdu ? 'font-urdu' : ''
                        }`}
                      >
                        <Search className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                        <span>{isUrdu ? 'تلاش' : 'Search'}</span>
                      </button>
                    )}
                    {onCycleTextScale && (
                      <button
                        type="button"
                        onClick={onCycleTextScale}
                        className={`min-h-[38px] px-2.5 rounded-xl bg-white/8 border border-white/12 text-xs font-semibold text-white flex items-center justify-between gap-2 cursor-pointer ${
                          isUrdu ? 'font-urdu' : ''
                        }`}
                      >
                        <span>{isUrdu ? 'سائز' : 'Text Size'}</span>
                        <span className="font-mono-tabular text-[#93C5FD]">
                          {textScale === 'normal' ? 'A' : textScale === 'large' ? 'A+' : 'A++'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <div className="pt-1.5 border-t border-white/10 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onToggleReduceMotion();
                      setMobileMenuOpen(false);
                    }}
                    className={`flex-1 min-h-[38px] px-2.5 rounded-xl border border-[#60A5FA]/25 bg-white/10 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#DBEAFE] cursor-pointer ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#93C5FD]" />
                    <span>{reduceMotion ? t.reduceMotion : t.standardMotion}</span>
                  </button>

                  {!isInstalled && isInstallable && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        install();
                      }}
                      className="flex-1 min-h-[38px] px-2.5 rounded-xl bg-[#93C5FD] text-[#071A3D] inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Install</span>
                    </button>
                  )}

                  {!isInstalled && !isInstallable && isIOS && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setShowIOSGuide(true);
                      }}
                      className="flex-1 min-h-[38px] px-2.5 rounded-xl border border-[#60A5FA]/35 bg-white/10 text-[#60A5FA] inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Install</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onOpenAdmin();
                    }}
                    className={`flex-1 min-h-[38px] px-2.5 rounded-xl border border-[#60A5FA]/35 bg-white/10 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#60A5FA] cursor-pointer ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>{t.adminAccess}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        );

        return typeof document !== 'undefined' ? (
          createPortal(
            <>
              {floatingHeader}
              {portaledMenus}
            </>,
            document.body,
          )
        ) : (
          floatingHeader
        );
      })()}

      {/* Main Content Container */}
      <main
        id="main-content"
        className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-[100px] sm:pt-[118px] pb-10 flex-1 space-y-6"
      >
        {!isOnline && (
          <div
            className={`rounded-2xl border border-[#93C5FD]/40 bg-[#103A8C] px-4 py-2.5 text-xs sm:text-sm text-[#F7F5EE] ${
              isUrdu ? 'font-urdu' : ''
            }`}
          >
            {isUrdu
              ? 'آف لائن موڈ: محفوظ شدہ اوقاتِ نماز دکھائے جا رہے ہیں۔'
              : 'Offline mode: showing last saved prayer timetable.'}
          </div>
        )}

        {loading && !data && (
          <div className="rounded-[28px] liquid-glass-surface p-8 text-center space-y-3">
            <div className="w-10 h-10 mx-auto rounded-full border-2 border-[#93C5FD]/25 border-t-[#93C5FD] animate-spin" />
            <p className={`text-sm text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
              {isUrdu ? 'اوقاتِ نماز لوڈ ہو رہے ہیں...' : 'Loading Masjid-e-Bilal timetable...'}
            </p>
          </div>
        )}

        {error && !data && (
          <div className="rounded-[28px] liquid-glass-surface border-red-400/40 p-6 text-center space-y-3">
            <p className="text-sm text-red-200">{error}</p>
            <button
              type="button"
              onClick={onRefresh}
              className="min-h-[44px] px-5 inline-flex items-center gap-2 rounded-xl bg-[#93C5FD] text-[#071A3D] text-sm font-semibold cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Retry
            </button>
          </div>
        )}

        {data && (
          <div className="space-y-6">
            {/* TOP LIQUID GLASS STATUS BAR: Left Clock + Dates | Center Crest | Right Active Period */}
            <section
              aria-label="Current dates, Karachi local time, and next prayer countdown"
              dir="ltr"
              className="liquid-glass-surface rounded-[28px] px-5 sm:px-7 py-5 sm:py-6 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-5"
            >
              {/* LEFT SIDE: Live Asia/Karachi Clock + Countdown + Arabic/Islamic Hijri & Gregorian Dates */}
              <div className="md:justify-self-start text-left space-y-3 min-w-0">
                <KarachiClockDisplay
                  prayers={data.prayers}
                  language={language}
                  nextPrayerLabel={t.nextPrayer}
                  tomorrowFajrLabel={t.tomorrowFajr}
                  karachiIsoDate={data.date.karachiIso}
                  align="left"
                  onMinuteTick={handleMinuteTick}
                  onDateRollover={onRefresh}
                />

                <div className="space-y-2 pt-3 border-t border-white/12">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-[#DBEAFE]">
                    {displayedHijri?.monthAr && (
                      <span
                        className="font-arabic text-lg sm:text-2xl text-[#93C5FD] leading-snug"
                        dir="rtl"
                        lang="ar"
                      >
                        {displayedHijri.day} {displayedHijri.monthAr} {displayedHijri.year} هـ
                      </span>
                    )}
                    {displayedHijri && displayedHijri.day > 0 && (
                      <>
                        {displayedHijri.monthAr && (
                          <span aria-hidden="true" className="text-[#93C5FD]/70">·</span>
                        )}
                        <span className="font-display text-base sm:text-lg font-bold text-[#F7F5EE] tracking-wide">
                          {displayedHijri.day} {displayedHijri.monthEn} {displayedHijri.year} AH
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm sm:text-base text-[#BFDBFE]">
                    <span className={isUrdu ? 'font-urdu' : ''}>
                      {weekdayText}،{' '}
                      {isUrdu ? data.date.formattedGregorianUr : data.date.formattedGregorianEn}
                    </span>
                    <select
                      aria-label={isUrdu ? 'ہجری تاریخ کے لیے ملک منتخب کریں' : 'Select country for Hijri date'}
                      value={visitorCountry}
                      onChange={(e) => setVisitorCountry(e.target.value as SupportedCountryCode)}
                      className="min-h-[36px] rounded-xl bg-white/10 border border-white/20 px-3 py-1 text-xs sm:text-sm font-medium text-[#DBEAFE] focus:outline-none focus:ring-1 focus:ring-[#93C5FD] cursor-pointer"
                    >
                      {SUPPORTED_COUNTRIES.map((c) => (
                        <option key={c.code} value={c.code} className="bg-[#0B1F45] text-white">
                          {isUrdu ? c.nameUr : c.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* CENTER: Prominent Mosque Crest Aligned Beneath Header Brand */}
              <div className="hidden md:flex md:justify-self-center flex-col items-center justify-center text-center gap-1 px-4">
                <MosqueEmblem className="w-[74px] h-[74px] lg:w-[88px] lg:h-[88px] shrink-0 drop-shadow-[0_4px_16px_rgba(96,165,250,0.45)]" />
                <span
                  className="font-calligraphy text-sm lg:text-base text-[#93C5FD] leading-snug"
                  dir="rtl"
                  lang="ar"
                >
                  مسجدِ بلال
                </span>
              </div>

              {/* RIGHT: Active Period & Hijri Status + Quick Utility Strip */}
              <div
                dir={isUrdu ? 'rtl' : 'ltr'}
                className="md:justify-self-end flex flex-col items-start md:items-end justify-center gap-3 text-start md:text-end min-w-0"
              >
                {qazaEnabled && (
                  <div
                    className={`px-3.5 py-2 rounded-xl liquid-glass-control text-sm font-medium text-[#E2ECFF] ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    {activePrayer
                      ? `${t.activePeriodPrefix}: ${
                          isUrdu ? activePrayer.nameUr : activePrayer.nameEn
                        }`
                      : t.noActivePeriod}
                  </div>
                )}

                {displayedHijri &&
                  (displayedHijri.manualOverrideEnabled ||
                    displayedHijri.adjustmentDays !== 0 ||
                    displayedHijri.scheduledChangeActive) && (
                    <span className={`text-sm text-[#93C5FD] ${isUrdu ? 'font-urdu' : ''}`}>
                      {displayedHijri.scheduledChangeActive
                        ? isUrdu
                          ? 'طے شدہ تبدیلی فعال'
                          : 'Scheduled date active'
                        : displayedHijri.manualOverrideEnabled
                          ? t.hijriManual
                          : `${t.hijriAdjusted} (${displayedHijri.adjustmentDays > 0 ? `+${displayedHijri.adjustmentDays}` : displayedHijri.adjustmentDays}d)`}
                    </span>
                  )}

                <div className="flex flex-wrap items-center gap-2">
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('display')}
                      className={`min-h-[42px] px-4 rounded-xl liquid-glass-control hover:bg-white/16 text-sm font-semibold text-white inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isUrdu ? 'font-urdu' : ''
                      }`}
                    >
                      <Tv className="w-4 h-4 text-[#93C5FD]" />
                      <span>{isUrdu ? 'ٹی وی ڈسپلے' : 'TV Mode'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowScheduleModal(true)}
                    className={`min-h-[42px] px-4 rounded-xl liquid-glass-control hover:bg-white/16 text-sm font-semibold text-[#DBEAFE] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    <CalendarDays className="w-4 h-4 text-[#93C5FD]" />
                    <span>{t.navSchedule}</span>
                  </button>
                </div>
              </div>
            </section>

            {/* TIMETABLE SECTION ANCHOR */}
            <div id="section-timings" className="scroll-mt-[106px] sm:scroll-mt-[120px] space-y-6">
              {/* MOBILE LAYOUT (< lg): Featured Full-Width Arch + 2x2 Symmetrical Arch Grid */}
              <section aria-label="Mobile prayer timetable" className="lg:hidden space-y-4">
                {featuredMobilePrayer &&
                  (() => {
                    const prayer = featuredMobilePrayer;
                    const isActive = qazaEnabled && activePrayer?.key === prayer.key;
                    const endingStatus = isActive
                      ? activePrayerState.endingStatus
                      : { isInActiveWindow: false, isEndingSoon: false, remainingMinutes: 0 };
                    const isExpanded = isActive && expandedActiveKey === prayer.key;
                    const endNote = isUrdu ? prayer.endNoteUr : prayer.endNoteEn;
                    const displayEnd12 =
                      isActive && endingStatus.effectiveEnd12
                        ? endingStatus.effectiveEnd12
                        : prayer.endTime12;

                    return (
                      <PrayerCard
                        atmosphereKey={prayer.key}
                        showSunSpot={prayer.key === 'zuhr'}
                        size="mobile-featured"
                        borderClassName={
                          isActive && endingStatus.isEndingSoon
                            ? 'border-amber-400 shadow-lg'
                            : isActive
                              ? 'border-[#93C5FD] ring-1 ring-[#93C5FD]/40 shadow-lg'
                              : 'border-[#93C5FD]/55 shadow-lg'
                        }
                        topContent={
                          <div className="text-center space-y-1.5">
                            <div
                              className={`font-arabic text-3xl font-bold leading-snug ${
                                prayer.key === 'asr'
                                  ? 'text-[#F0C97D]'
                                  : prayer.key === 'maghrib'
                                    ? 'text-[#F49D76]'
                                    : prayer.key === 'zuhr'
                                      ? 'text-[#B6D8FF]'
                                      : 'text-[#9FC5FF]'
                              }`}
                              dir="rtl"
                              lang="ar"
                            >
                              {prayer.nameAr}
                            </div>
                            <h2
                              className={`text-white leading-snug ${
                                isUrdu
                                  ? 'font-urdu text-3xl font-bold'
                                  : 'font-display text-[2.25rem] font-bold tracking-wide'
                              }`}
                            >
                              {isUrdu ? prayer.nameUr : prayer.nameEn}
                            </h2>
                            <div
                              className={`flex items-center justify-center gap-2 flex-wrap font-semibold ${
                                isUrdu
                                  ? 'font-urdu text-sm'
                                  : 'text-xs tracking-[0.14em] uppercase'
                              }`}
                            >
                              <span className="text-[#93C5FD]">
                                {isActive ? t.currentPrayerCap : t.upcomingNextCap}
                              </span>
                              {isActive && endingStatus.isEndingSoon && (
                                <span className="text-amber-300">
                                  · {t.endingSoon} {endingStatus.remainingMinutes}{' '}
                                  {isUrdu ? 'منٹ' : 'min'}
                                </span>
                              )}
                            </div>
                          </div>
                        }
                        bottomContent={
                          isActive ? (
                            <div className="w-full space-y-3.5">
                              <div className="grid grid-cols-3 gap-2 text-center">
                                <div>
                                  <div
                                    className={`font-semibold text-[#CBD5E1] ${
                                      isUrdu
                                        ? 'font-urdu text-xs'
                                        : 'text-xs tracking-wider uppercase'
                                    }`}
                                  >
                                    {t.jamaatTimeCap}
                                  </div>
                                  <div
                                    className="font-mono-tabular text-lg sm:text-xl font-bold text-white mt-1 whitespace-nowrap"
                                    dir="ltr"
                                  >
                                    {prayer.time12}
                                  </div>
                                </div>

                                <div>
                                  <div
                                    className={`font-semibold text-[#CBD5E1] ${
                                      isUrdu
                                        ? 'font-urdu text-xs'
                                        : 'text-xs tracking-wider uppercase'
                                    }`}
                                  >
                                    {t.prayerEndsCap}
                                  </div>
                                  <div
                                    className={`font-mono-tabular text-lg sm:text-xl font-bold mt-1 whitespace-nowrap ${
                                      endingStatus.isEndingSoon ? 'text-amber-300' : 'text-[#93C5FD]'
                                    }`}
                                    dir="ltr"
                                  >
                                    {displayEnd12 || '-'}
                                  </div>
                                </div>

                                <div>
                                  <div
                                    className={`font-semibold text-[#CBD5E1] ${
                                      isUrdu
                                        ? 'font-urdu text-xs'
                                        : 'text-xs tracking-wider uppercase'
                                    }`}
                                  >
                                    {t.qazaStartsCap}
                                  </div>
                                  <div
                                    className={`font-mono-tabular text-lg sm:text-xl font-bold mt-1 whitespace-nowrap ${
                                      endingStatus.isEndingSoon ? 'text-amber-300' : 'text-white'
                                    }`}
                                    dir="ltr"
                                  >
                                    {displayEnd12 || '-'}
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <span className={`text-xs text-[#CBD5E1] ${isUrdu ? 'font-urdu' : ''}`}>
                                  {isUrdu ? prayer.sourceLabelUr : prayer.sourceLabelEn}
                                  {prayer.isEndOverridden && (
                                    <span className="text-[#93C5FD]">
                                      {' '}
                                      · {isUrdu ? 'دستی ترمیم' : 'Manual End'}
                                    </span>
                                  )}
                                </span>

                                <button
                                  type="button"
                                  onClick={() => toggleActivePrayerDetails(prayer.key)}
                                  aria-expanded={isExpanded}
                                  className={`min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-xl border border-[#60A5FA]/35 bg-[#071A3D]/60 text-xs sm:text-sm font-semibold text-[#93C5FD] hover:border-[#DBEAFE] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                    isUrdu ? 'font-urdu' : ''
                                  }`}
                                >
                                  <span>{isExpanded ? t.detailsHide : t.detailsShow}</span>
                                  <ChevronDown
                                    className={`w-4 h-4 transition-transform ${
                                      isExpanded ? 'rotate-180' : ''
                                    }`}
                                  />
                                </button>
                              </div>

                              {isExpanded && (
                                <div
                                  className={`rounded-xl bg-[#071A3D]/75 border border-[#60A5FA]/25 px-3.5 py-3 text-xs sm:text-sm text-start space-y-1.5 text-[#DBEAFE] ${
                                    isUrdu ? 'font-urdu' : ''
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                                    <span>
                                      <strong className="text-[#93C5FD]">{t.startsAtLabel}:</strong>{' '}
                                      <span className="font-mono-tabular" dir="ltr">
                                        {prayer.astroStart12 || '-'}
                                      </span>
                                    </span>
                                    <span>
                                      <strong className="text-[#93C5FD]">{t.sourceLabel}:</strong>{' '}
                                      {isUrdu ? prayer.endSourceLabelUr : prayer.endSourceLabelEn}
                                    </span>
                                  </div>
                                  <div>
                                    <strong className="text-[#93C5FD]">{t.ruleLabel}:</strong>{' '}
                                    {isUrdu ? prayer.endRuleLabelUr : prayer.endRuleLabelEn}
                                  </div>
                                  {endNote && (
                                    <p className="text-xs text-[#CBD5E1] leading-relaxed pt-0.5">
                                      {endNote}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-center space-y-1.5">
                              <div className={`text-xs sm:text-sm uppercase tracking-[0.14em] text-[#CBD5E1] ${isUrdu ? 'font-urdu normal-case tracking-normal' : ''}`}>
                                {t.jamaatTime}
                              </div>
                              <div
                                className="font-mono-tabular text-[2.45rem] font-bold text-white whitespace-nowrap leading-tight"
                                dir="ltr"
                              >
                                {prayer.time12}
                              </div>
                              <div
                                className={`text-xs sm:text-sm text-[#CBD5E1]/90 leading-snug ${isUrdu ? 'font-urdu' : ''}`}
                              >
                                {prayer.key === 'zuhr'
                                  ? isUrdu
                                    ? prayer.sourceLabelUr
                                    : 'Fixed year-round'
                                  : isUrdu
                                    ? prayer.sourceLabelUr
                                    : prayer.sourceLabelEn}
                              </div>
                            </div>
                          )
                        }
                      />
                    );
                  })()}

                {/* Symmetrical 2x2 Arch Grid for the 4 inactive prayers (Qaza completely hidden) */}
                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3.5">
                  {remainingMobilePrayers.map((prayer) => {
                    const isNext =
                      countdown?.nextPrayer?.key === prayer.key && !countdown.isTomorrow;

                    return (
                      <PrayerCard
                        key={prayer.key}
                        atmosphereKey={prayer.key}
                        showSunSpot={prayer.key === 'zuhr'}
                        size="mobile-grid"
                        borderClassName={
                          isNext
                            ? 'border-[#93C5FD] ring-1 ring-[#93C5FD]/40'
                            : 'border-white/25'
                        }
                        topContent={
                          <div className="space-y-1">
                            <div
                              className={`font-arabic text-2xl font-bold leading-snug ${
                                prayer.key === 'asr'
                                  ? 'text-[#F0C97D]'
                                  : prayer.key === 'maghrib'
                                    ? 'text-[#F49D76]'
                                    : prayer.key === 'zuhr'
                                      ? 'text-[#B6D8FF]'
                                      : 'text-[#9FC5FF]'
                              }`}
                              dir="rtl"
                              lang="ar"
                            >
                              {prayer.nameAr}
                            </div>
                            <div
                              className={`text-white leading-snug ${
                                isUrdu
                                  ? 'font-urdu text-2xl font-bold'
                                  : 'font-display text-[1.65rem] font-bold'
                              }`}
                            >
                              {isUrdu ? prayer.nameUr : prayer.nameEn}
                            </div>
                            <div
                              className={`min-h-[16px] font-semibold text-[#93C5FD] ${
                                isUrdu
                                  ? 'font-urdu text-xs'
                                  : 'text-xs tracking-wider uppercase'
                              }`}
                            >
                              {isNext ? t.upcomingNextCap : ''}
                            </div>
                          </div>
                        }
                        bottomContent={
                          <div className="space-y-1">
                            <div
                              className={`text-xs uppercase tracking-[0.12em] text-[#CBD5E1] ${
                                isUrdu ? 'font-urdu normal-case tracking-normal text-xs' : ''
                              }`}
                            >
                              {t.jamaatTime}
                            </div>
                            <div
                              className="font-mono-tabular text-2xl sm:text-[1.7rem] font-bold text-white whitespace-nowrap leading-tight"
                              dir="ltr"
                            >
                              {prayer.time12}
                            </div>
                            {prayer.key === 'maghrib' &&
                            prayer.sunsetTime12 &&
                            prayer.status !== 'manual' ? (
                              <div
                                className={`text-xs text-[#CBD5E1]/90 tabular-nums leading-snug ${
                                  isUrdu ? 'font-urdu' : ''
                                }`}
                              >
                                {t.sunsetLabel}:{' '}
                                <span className="font-mono-tabular whitespace-nowrap" dir="ltr">
                                  {prayer.sunsetTime12}
                                </span>
                              </div>
                            ) : prayer.effectiveFrom && !prayer.isOverridden ? (
                              <div
                                className={`text-xs text-[#CBD5E1]/85 leading-snug ${
                                  isUrdu ? 'font-urdu' : ''
                                }`}
                              >
                                {isUrdu ? 'نافذ از' : 'From'}{' '}
                                {formatEffectiveMonthDay(
                                  prayer.effectiveFrom.month,
                                  prayer.effectiveFrom.day,
                                )}
                              </div>
                            ) : (
                              <div
                                className={`text-xs text-[#CBD5E1]/85 leading-snug ${
                                  isUrdu ? 'font-urdu' : ''
                                }`}
                              >
                                {prayer.key === 'zuhr' && !isUrdu
                                  ? 'Fixed year-round'
                                  : isUrdu
                                    ? prayer.sourceLabelUr
                                    : prayer.sourceLabelEn}
                              </div>
                            )}
                          </div>
                        }
                      />
                    );
                  })}
                </div>
              </section>

              {/* DESKTOP LAYOUT (>= lg): Exact 5-Arch Horizontal Row + Active Prayer Qaza Bar */}
              <section aria-label="Desktop prayer timetable" className="hidden lg:block space-y-5">
                <div className="grid grid-cols-5 gap-4 xl:gap-5">
                  {data.prayers.map((prayer) => {
                    const isActive = qazaEnabled && activePrayer?.key === prayer.key;
                    const isNext =
                      countdown?.nextPrayer?.key === prayer.key && !countdown.isTomorrow;
                    const isSoon = isActive && activePrayerState.endingStatus.isEndingSoon;

                    return (
                      <PrayerCard
                        key={prayer.key}
                        atmosphereKey={prayer.key}
                        showSunSpot={prayer.key === 'zuhr'}
                        size="desktop"
                        borderClassName={
                          isSoon
                            ? 'border-amber-400 shadow-lg'
                            : isActive
                              ? 'border-[#93C5FD] ring-1 ring-[#93C5FD]/45 shadow-lg'
                              : isNext
                                ? 'border-[#93C5FD]/80 shadow-md'
                                : 'border-white/25'
                        }
                        topContent={
                          <div className="space-y-1.5">
                            <div
                              className={`font-arabic text-[1.9rem] xl:text-[2.15rem] font-bold leading-snug ${
                                prayer.key === 'asr'
                                  ? 'text-[#F0C97D]'
                                  : prayer.key === 'maghrib'
                                    ? 'text-[#F49D76]'
                                    : prayer.key === 'zuhr'
                                      ? 'text-[#B6D8FF]'
                                      : 'text-[#9FC5FF]'
                              }`}
                              dir="rtl"
                              lang="ar"
                            >
                              {prayer.nameAr}
                            </div>
                            <div
                              className={`text-white leading-snug ${
                                isUrdu
                                  ? 'font-urdu text-[1.85rem] xl:text-[2rem] font-bold'
                                  : 'font-display text-[2rem] xl:text-[2.3rem] font-bold tracking-wide'
                              }`}
                            >
                              {isUrdu ? prayer.nameUr : prayer.nameEn}
                            </div>
                            <div
                              className={`min-h-[18px] font-semibold ${
                                isUrdu
                                  ? 'font-urdu text-sm'
                                  : 'text-xs tracking-[0.12em] uppercase'
                              }`}
                            >
                              {isActive ? (
                                <span className={isSoon ? 'text-amber-300' : 'text-[#93C5FD]'}>
                                  {t.currentPrayerCap}
                                </span>
                              ) : isNext ? (
                                <span className="text-[#93C5FD]">{t.upcomingNextCap}</span>
                              ) : null}
                            </div>
                          </div>
                        }
                        bottomContent={
                          <div className="space-y-1.5">
                            <div
                              className={`text-xs sm:text-[13px] uppercase tracking-[0.14em] text-[#CBD5E1] ${
                                isUrdu ? 'font-urdu normal-case tracking-normal text-sm' : ''
                              }`}
                            >
                              {t.jamaatTime}
                            </div>
                            <div
                              className="font-mono-tabular text-[1.85rem] xl:text-[2.25rem] font-bold text-white whitespace-nowrap leading-tight"
                              dir="ltr"
                            >
                              {prayer.time12}
                            </div>
                            <div
                              className={`text-xs sm:text-[13px] text-[#CBD5E1]/90 leading-snug ${
                                isUrdu ? 'font-urdu' : ''
                              }`}
                            >
                              {prayer.key === 'maghrib' &&
                              prayer.sunsetTime12 &&
                              prayer.status !== 'manual' ? (
                                <>
                                  {t.sunsetLabel}:{' '}
                                  <span className="font-mono-tabular whitespace-nowrap" dir="ltr">
                                    {prayer.sunsetTime12}
                                  </span>
                                </>
                              ) : prayer.key === 'zuhr' && !isUrdu ? (
                                'Fixed year-round'
                              ) : isUrdu ? (
                                prayer.sourceLabelUr
                              ) : (
                                prayer.sourceLabelEn
                              )}
                            </div>
                          </div>
                        }
                      />
                    );
                  })}
                </div>

                {/* Active Prayer Only Qaza & End-Time Bar */}
                {qazaEnabled &&
                  activePrayer &&
                  (() => {
                    const endingStatus = activePrayerState.endingStatus;
                    const isExpanded = expandedActiveKey === activePrayer.key;
                    const endNote = isUrdu ? activePrayer.endNoteUr : activePrayer.endNoteEn;
                    const displayEnd12 = endingStatus.effectiveEnd12 || activePrayer.endTime12;

                    return (
                      <div
                        className={`prayer-card-atm prayer-card-atm--${activePrayer.key} rounded-[28px] border p-2 sm:p-2.5 transition-all duration-700 ${
                          endingStatus.isEndingSoon
                            ? 'border-amber-400 ring-1 ring-amber-400/50 shadow-xl'
                            : activePrayer.key === 'zuhr'
                              ? 'border-[#FDE8B0]/60 shadow-xl'
                              : 'border-white/30 shadow-xl'
                        }`}
                      >
                        {activePrayer.key === 'zuhr' && <SunSpotLayer variant="card" tone="zuhr" />}

                        <div
                          className={`prayer-frosted-box rounded-[20px] px-6 py-4 ${
                            endingStatus.isEndingSoon ? 'ring-1 ring-amber-400/45' : ''
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-3 flex-wrap">
                                <span
                                  className={`font-bold text-white ${
                                    isUrdu ? 'font-urdu text-xl sm:text-2xl' : 'font-display text-2xl sm:text-3xl'
                                  }`}
                                >
                                  {isUrdu ? activePrayer.nameUr : activePrayer.nameEn}
                                </span>
                                <span
                                  className={`font-arabic text-xl sm:text-2xl font-bold leading-snug ${
                                    activePrayer.key === 'asr'
                                      ? 'text-[#F0C97D]'
                                      : activePrayer.key === 'maghrib'
                                        ? 'text-[#F49D76]'
                                        : activePrayer.key === 'zuhr'
                                          ? 'text-[#B6D8FF]'
                                          : 'text-[#9FC5FF]'
                                  }`}
                                  dir="rtl"
                                  lang="ar"
                                >
                                  {activePrayer.nameAr}
                                </span>
                                <span
                                  className={`font-semibold text-[#93C5FD] ${
                                    isUrdu ? 'font-urdu text-sm' : 'text-xs sm:text-sm tracking-wider uppercase'
                                  }`}
                                >
                                  · {t.activeNow}
                                </span>
                                {endingStatus.isEndingSoon && (
                                  <span
                                    className={`text-sm font-semibold text-amber-300 ${
                                      isUrdu ? 'font-urdu' : ''
                                    }`}
                                  >
                                    · {t.endingSoon} {endingStatus.remainingMinutes}{' '}
                                    {isUrdu ? 'منٹ' : 'min'}
                                  </span>
                                )}
                              </div>
                              <div className={`text-sm text-[#CBD5E1] ${isUrdu ? 'font-urdu' : ''}`}>
                                {isUrdu ? activePrayer.endRuleLabelUr : activePrayer.endRuleLabelEn}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-6 sm:gap-8">
                              <div className="text-center">
                                <div
                                  className={`font-semibold text-[#CBD5E1] ${
                                    isUrdu
                                      ? 'font-urdu text-xs'
                                      : 'text-xs tracking-wider uppercase'
                                  }`}
                                >
                                  {t.jamaatTimeCap}
                                </div>
                                <div
                                  className="font-mono-tabular text-xl sm:text-2xl font-semibold text-white whitespace-nowrap"
                                  dir="ltr"
                                >
                                  {activePrayer.time12}
                                </div>
                              </div>
                              <div className="text-center">
                                <div
                                  className={`font-semibold text-[#CBD5E1] ${
                                    isUrdu
                                      ? 'font-urdu text-xs'
                                      : 'text-xs tracking-wider uppercase'
                                  }`}
                                >
                                  {t.prayerEndsCap}
                                </div>
                                <div
                                  className={`font-mono-tabular text-xl sm:text-2xl font-semibold whitespace-nowrap ${
                                    endingStatus.isEndingSoon ? 'text-amber-300' : 'text-[#93C5FD]'
                                  }`}
                                  dir="ltr"
                                >
                                  {displayEnd12 || '-'}
                                </div>
                              </div>
                              <div className="text-center">
                                <div
                                  className={`font-semibold text-[#CBD5E1] ${
                                    isUrdu
                                      ? 'font-urdu text-xs'
                                      : 'text-xs tracking-wider uppercase'
                                  }`}
                                >
                                  {t.qazaStartsCap}
                                </div>
                                <div
                                  className={`font-mono-tabular text-xl sm:text-2xl font-semibold whitespace-nowrap ${
                                    endingStatus.isEndingSoon ? 'text-amber-300' : 'text-white'
                                  }`}
                                  dir="ltr"
                                >
                                  {displayEnd12 || '-'}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleActivePrayerDetails(activePrayer.key)}
                                aria-expanded={isExpanded}
                                className={`min-h-[44px] px-4 inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 text-sm font-semibold text-[#DBEAFE] hover:bg-white/18 hover:border-[#93C5FD] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                  isUrdu ? 'font-urdu' : ''
                                }`}
                              >
                                <span>{isExpanded ? t.detailsHide : t.detailsShow}</span>
                                <ChevronDown
                                  className={`w-4 h-4 transition-transform ${
                                    isExpanded ? 'rotate-180' : ''
                                  }`}
                                />
                              </button>
                            </div>
                          </div>

                          {isExpanded && (
                            <div
                              className={`mt-3 pt-3 border-t border-white/12 text-xs text-[#DBEAFE] flex flex-wrap items-center justify-between gap-3 ${
                                isUrdu ? 'font-urdu' : ''
                              }`}
                            >
                              <span>
                                <strong className="text-[#93C5FD]">{t.startsAtLabel}:</strong>{' '}
                                <span className="font-mono-tabular" dir="ltr">
                                  {activePrayer.astroStart12 || '-'}
                                </span>
                              </span>
                              <span>
                                <strong className="text-[#93C5FD]">{t.sourceLabel}:</strong>{' '}
                                {isUrdu
                                  ? activePrayer.endSourceLabelUr
                                  : activePrayer.endSourceLabelEn}
                              </span>
                              {endNote && (
                                <p className="w-full text-xs text-[#CBD5E1]">{endNote}</p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
              </section>
            </div>

            {/* SUNRISE (TULU), ANNUAL SCHEDULE & STRUCTURED FRIDAY PRAYER SECTION */}
            <section
              id="section-jumuah"
              aria-label="Sunrise, Annual Schedule, and Jumu'ah Friday Prayer"
              className="scroll-mt-[106px] sm:scroll-mt-[120px] space-y-5"
            >
              {/* Compact Sunrise & Annual Schedule Utility Strip */}
              <div className="prayer-card-atm prayer-card-atm--sunrise rounded-[28px] border border-[#F5D3A2]/35 px-5 sm:px-7 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-start">
                <div className="space-y-1">
                  <div className={`text-sm text-[#F5D3A2] font-medium ${isUrdu ? 'font-urdu' : ''}`}>
                    {t.sunriseTulu}
                  </div>
                  <div className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white whitespace-nowrap" dir="ltr">
                    {sunriseDisplay}
                  </div>
                </div>

                <div className={`text-sm sm:text-base text-[#E2ECFF] max-w-md ${isUrdu ? 'font-urdu' : ''}`}>
                  {t.zuhrNotice}
                </div>

                <button
                  type="button"
                  onClick={() => setShowScheduleModal(true)}
                  className={`min-h-[46px] px-5 inline-flex items-center gap-2 rounded-xl border border-[#93C5FD]/45 bg-[#103A8C]/85 text-sm font-semibold text-white hover:bg-[#1746B5] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <CalendarDays className="w-4 h-4" />
                  <span>{t.annualScheduleBtn}</span>
                  <ChevronRight className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {/* Dedicated Structured Friday / Jumu'ah Prayer Panel */}
              <div className="prayer-card-atm prayer-card-atm--jumuah rounded-[28px] border border-[#F3D9A4]/50 p-6 sm:p-8 space-y-5">
                <SunSpotLayer variant="card" tone="jumuah" />
                <div className="flex flex-col items-center justify-center text-center gap-2 pb-4 border-b border-[#60A5FA]/20">
                  <div className="flex flex-col items-center text-center gap-1">
                    <div
                      className="font-calligraphy text-xl sm:text-2xl text-[#93C5FD] text-center leading-snug"
                      dir="rtl"
                      lang="ar"
                    >
                      صلاة الجمعة المباركة
                    </div>
                    <h2
                      className={`text-[#F7F5EE] font-bold text-center leading-snug ${
                        isUrdu
                          ? 'font-urdu text-2xl sm:text-3xl'
                          : 'font-display text-3xl sm:text-4xl tracking-wide'
                      }`}
                    >
                      {t.jumuahTitle}
                    </h2>
                  </div>
                  {jumuahNoteText && (
                    <p
                      className={`text-sm sm:text-base text-[#BFDBFE] text-center max-w-2xl ${
                        isUrdu ? 'font-urdu' : ''
                      }`}
                    >
                      {jumuahNoteText}
                    </p>
                  )}
                </div>

                {data.jumuah.configured ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {/* Bayan Starts */}
                    <div className="prayer-frosted-box rounded-2xl px-5 py-5 text-center space-y-1.5">
                      <div
                        className={`text-sm text-[#E2ECFF] ${
                          isUrdu ? 'font-urdu text-base' : 'font-medium uppercase tracking-wider'
                        }`}
                      >
                        {t.bayanStartsLabel}
                      </div>
                      {isUrdu ? (
                        <div className="font-urdu text-xl sm:text-2xl font-bold text-[#F7F5EE]">
                          {formatTime24ToUrduPhrase(data.jumuah.bayanTime24)}
                        </div>
                      ) : (
                        <div
                          className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white whitespace-nowrap"
                          dir="ltr"
                        >
                          {data.jumuah.bayanTime12}
                        </div>
                      )}
                    </div>

                    {/* Khutbah Starts */}
                    <div className="prayer-frosted-box rounded-2xl px-5 py-5 text-center space-y-1.5">
                      <div
                        className={`text-sm text-[#E2ECFF] ${
                          isUrdu ? 'font-urdu text-base' : 'font-medium uppercase tracking-wider'
                        }`}
                      >
                        {t.khutbahStartsLabel}
                      </div>
                      {isUrdu ? (
                        <div className="font-urdu text-xl sm:text-2xl font-bold text-[#F7F5EE]">
                          {formatTime24ToUrduPhrase(data.jumuah.khutbahTime24)}
                        </div>
                      ) : (
                        <div
                          className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white whitespace-nowrap"
                          dir="ltr"
                        >
                          {data.jumuah.khutbahTime12}
                        </div>
                      )}
                    </div>

                    {/* Jumu'ah Prayer Jamaat */}
                    <div className="prayer-frosted-box rounded-2xl border-[#F3D9A4]/50 px-5 py-5 text-center space-y-1.5">
                      <div
                        className={`text-sm text-[#F3D9A4] ${
                          isUrdu ? 'font-urdu text-base' : 'font-semibold uppercase tracking-wider'
                        }`}
                      >
                        {t.jumuahPrayerLabel}
                      </div>
                      {isUrdu ? (
                        <div className="font-urdu text-xl sm:text-2xl font-bold text-white">
                          {formatTime24ToUrduPhrase(data.jumuah.time24)}
                        </div>
                      ) : (
                        <div
                          className="font-mono-tabular text-2xl sm:text-3xl font-bold text-white whitespace-nowrap"
                          dir="ltr"
                        >
                          {data.jumuah.time12}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className={`text-base text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                    {t.jumuahNotSet}
                  </p>
                )}
              </div>
            </section>

            {(data.maghribMeta.status === 'cached' ||
              (qazaEnabled && data.qazaConfig.authorityVerifiedNote)) && (
              <div
                className={`rounded-xl bg-[#0B1F45]/90 border border-[#60A5FA]/20 px-4 py-2.5 text-xs text-[#BFDBFE] text-center space-y-1 ${
                  isUrdu ? 'font-urdu' : ''
                }`}
              >
                {data.maghribMeta.status === 'cached' && <div>{t.cachedNotice}</div>}
                {qazaEnabled && data.qazaConfig.authorityVerifiedNote && (
                  <div>{data.qazaConfig.authorityVerifiedNote}</div>
                )}
              </div>
            )}

            {/* EID PRAYER (when active) & MOSQUE ANNOUNCEMENTS + OPT-IN ALERTS */}
            <div
              id="section-notices"
              className="scroll-mt-[106px] sm:scroll-mt-[120px] grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
            >
              {data.eid.isActive && (
                <section
                  aria-label="Eid prayer announcement"
                  className="lg:col-span-5 rounded-[28px] bg-[#2563EB] border border-[#93C5FD]/60 p-5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h2
                        className={`font-bold text-white ${
                          isUrdu ? 'font-urdu text-lg' : 'font-display text-2xl'
                        }`}
                      >
                        {data.eid.eidType === 'fitr' ? t.eidFitrTitle : t.eidAdhaTitle}
                      </h2>
                      <p className="font-arabic text-base text-[#93C5FD]" dir="rtl" lang="ar">
                        {data.eid.eidType === 'fitr' ? 'صلاة عيد الفطر' : 'صلاة عيد الأضحى'}
                      </p>
                    </div>
                    {data.eid.prayerTime12 && (
                      <div className="font-mono-tabular text-2xl font-bold text-[#60A5FA]" dir="ltr">
                        {data.eid.prayerTime12}
                      </div>
                    )}
                  </div>
                  {data.eid.prayerDate && (
                    <p className={`text-sm text-[#DBEAFE] ${isUrdu ? 'font-urdu' : ''}`}>
                      {data.eid.prayerDate}
                    </p>
                  )}
                  {(isUrdu ? data.eid.noteUr : data.eid.noteEn) && (
                    <p
                      className={`text-sm text-[#F7F5EE]/90 leading-relaxed ${
                        isUrdu ? 'font-urdu' : ''
                      }`}
                    >
                      {isUrdu ? data.eid.noteUr : data.eid.noteEn}
                    </p>
                  )}
                </section>
              )}

              <section
                aria-label="Mosque announcements"
                className={`${
                  data.eid.isActive ? 'lg:col-span-7' : 'lg:col-span-12'
                } rounded-[28px] liquid-glass-surface border overflow-hidden`}
              >
                <div className="px-6 py-5 border-b border-[#60A5FA]/20 flex flex-wrap items-center justify-between gap-3">
                  <h2
                    className={`font-bold text-[#F7F5EE] ${
                      isUrdu ? 'font-urdu text-xl sm:text-2xl' : 'font-display text-2xl sm:text-3xl'
                    }`}
                  >
                    {t.announcementsTitle}
                  </h2>
                  <span className="font-arabic text-lg sm:text-xl text-[#93C5FD]" dir="rtl" lang="ar">
                    إعلانات المسجد
                  </span>
                </div>

                {data.announcements.length === 0 ? (
                  <div className={`px-5 py-5 text-sm text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                    {t.noAnnouncements}
                  </div>
                ) : (
                  <div className="divide-y divide-white/10">
                    {data.announcements.map((item) => (
                      <article key={item.id} className="px-5 py-4 space-y-1.5">
                        <div
                          className={`text-xs font-medium text-[#93C5FD] ${
                            isUrdu ? 'font-urdu' : ''
                          }`}
                        >
                          {t.categories[item.category] || t.categories.general}
                          {item.start_date && (
                            <>
                              <span aria-hidden="true" className="mx-1.5">
                                ·
                              </span>
                              <span className="font-mono-tabular text-[#BFDBFE]" dir="ltr">
                                {item.start_date}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="flex items-start justify-between gap-3">
                          <h3
                            className={`font-semibold text-[#F7F5EE] ${
                              isUrdu ? 'font-urdu text-lg sm:text-xl' : 'font-display text-xl sm:text-2xl'
                            }`}
                          >
                            {isUrdu && item.title_ur ? item.title_ur : item.title_en}
                          </h3>
                          {onShareCard && (
                            <button
                              type="button"
                              onClick={() =>
                                onShareCard({
                                  kind:
                                    item.category === 'jumuah'
                                      ? 'jumuah'
                                      : item.category === 'eid'
                                        ? 'eid'
                                        : item.extended_category === 'ramadan'
                                          ? 'ramadan'
                                          : 'announcement',
                                  titleEn: item.title_en,
                                  textEn: item.body_en,
                                  textUr: item.body_ur || undefined,
                                  reference: item.start_date || 'Masjid-e-Bilal Notice',
                                })
                              }
                              aria-label="Share announcement card"
                              className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#DBEAFE] cursor-pointer shrink-0"
                            >
                              <Share2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        <p
                          className={`text-sm sm:text-base text-[#DBEAFE] leading-relaxed ${
                            isUrdu ? 'font-urdu' : ''
                          }`}
                        >
                          {isUrdu && item.body_ur ? item.body_ur : item.body_en}
                        </p>
                      </article>
                    ))}
                  </div>
                )}

                {/* Visitor Notification Subscription Control (opt-in only) */}
                <div className="px-5 py-4 bg-[#071A3D]/45 border-t border-white/15 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <p
                    className={`text-xs text-[#E2ECFF] leading-relaxed ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    {t.alertsNote}
                  </p>
                  <button
                    type="button"
                    onClick={handleToggleAlerts}
                    className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 ${
                      isUrdu ? 'font-urdu' : ''
                    } ${
                      alertsSubscribed
                        ? 'bg-[#103A8C]/85 border border-[#93C5FD]/50 text-white hover:bg-[#1746B5]'
                        : 'bg-[#93C5FD] text-[#071A3D] hover:bg-[#DBEAFE]'
                    }`}
                  >
                    {alertsSubscribed ? (
                      <>
                        <BellOff className="w-4 h-4" />
                        <span>{t.disableAlerts}</span>
                      </>
                    ) : (
                      <>
                        <Bell className="w-4 h-4" />
                        <span>{t.enableAlerts}</span>
                      </>
                    )}
                  </button>
                </div>
                {alertFeedback && (
                  <p
                    className={`px-5 pb-3 text-xs text-[#60A5FA] font-medium ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    {alertFeedback}
                  </p>
                )}
              </section>
            </div>

            {/* DIGNIFIED QURANIC QUOTATION ON TIMELY SALAH */}
            <section
              aria-label="Quranic reminder on appointed times of prayer"
              className="rounded-[28px] liquid-glass-surface border px-6 sm:px-10 py-8 text-center space-y-4"
            >
              <p
                className="font-calligraphy text-3xl sm:text-4xl text-[#93C5FD] leading-relaxed"
                dir="rtl"
                lang="ar"
              >
                {t.quranQuoteAr}
              </p>
              <p
                className={`max-w-3xl mx-auto text-[#F7F5EE]/95 ${
                  isUrdu
                    ? 'font-urdu text-base sm:text-lg'
                    : 'font-display italic text-xl sm:text-2xl'
                }`}
              >
                “{t.quranQuoteTrans}”
              </p>
              <div
                className={`text-sm text-[#BFDBFE] tracking-wider ${
                  isUrdu ? 'font-urdu' : 'uppercase'
                }`}
              >
                {t.quranQuoteRef}
              </div>
            </section>
          </div>
        )}
      </main>

      {/* CLEAN MOSQUE FOOTER */}
      <footer className="border-t border-white/18 atm-glass-panel">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 flex flex-col sm:flex-row items-center justify-between gap-5 text-center sm:text-start">
          <div className="flex items-center gap-3">
            <MosqueEmblem className="w-12 h-12 shrink-0" />
            <div>
              <div className="flex items-baseline gap-2 flex-wrap justify-center sm:justify-start">
                <span className="font-masjid text-sm font-bold tracking-[0.09em] text-[#F7F5EE]">
                  MASJID-E-BILAL
                </span>
                <span className="font-calligraphy text-base text-[#93C5FD] leading-snug" dir="rtl" lang="ar">
                  مسجدِ بلال
                </span>
              </div>
              <p className={`text-xs sm:text-sm text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                {isUrdu
                  ? `${t.karachiLabel} · ${t.qazaPolicyCaption}`
                  : `${t.karachiLabel} · ${t.qazaPolicyCaption}`}
              </p>
            </div>
          </div>

          <div
            className={`flex flex-wrap items-center justify-center gap-5 text-sm text-[#DBEAFE] ${
              isUrdu ? 'font-urdu' : ''
            }`}
          >
            <button
              type="button"
              onClick={() => scrollToSection('section-timings')}
              className="hover:text-[#60A5FA] transition-colors cursor-pointer"
            >
              {t.navTimings}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('section-jumuah')}
              className="hover:text-[#60A5FA] transition-colors cursor-pointer"
            >
              {t.navJumuah}
            </button>
            <button
              type="button"
              onClick={() => setShowScheduleModal(true)}
              className="hover:text-[#60A5FA] transition-colors cursor-pointer"
            >
              {t.navSchedule}
            </button>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="text-[#60A5FA] hover:underline transition-colors cursor-pointer"
            >
              {t.adminAccess}
            </button>
            <a
              href="/privacy"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('privacy');
                } else {
                  e.preventDefault();
                  setLegalModal('privacy');
                }
              }}
              className="hover:text-[#60A5FA] transition-colors cursor-pointer"
            >
              {isUrdu ? 'رازداری' : 'Privacy'}
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate('terms');
                } else {
                  e.preventDefault();
                  setLegalModal('terms');
                }
              }}
              className="hover:text-[#60A5FA] transition-colors cursor-pointer"
            >
              {isUrdu ? 'شرائط' : 'Terms'}
            </a>
          </div>
        </div>
      </footer>

      {/* Annual PDF Schedule Modal (lazy-loaded on demand) */}
      {showScheduleModal && (
        <Suspense fallback={null}>
          <AnnualScheduleModal
            open={showScheduleModal}
            onClose={() => setShowScheduleModal(false)}
            language={language}
          />
        </Suspense>
      )}

      {/* Legal Policy Modal (lazy-loaded on demand) */}
      {legalModal && (
        <Suspense fallback={null}>
          <LegalModal
            type={legalModal}
            onClose={() => setLegalModal(null)}
            language={language}
          />
        </Suspense>
      )}

      {/* iOS Safari Add-to-Home-Screen Guide */}
      {showIOSGuide &&
        (() => {
          const guideNode = (
            <div
              className="fixed inset-0 z-[10050] flex items-center justify-center bg-[#040E22]/75 backdrop-blur-sm p-4"
              role="dialog"
              aria-modal="true"
              aria-label={isUrdu ? 'ایپ انسٹال گائیڈ' : 'Install Masjid-e-Bilal'}
              onClick={() => setShowIOSGuide(false)}
            >
              <div
                className="w-full max-w-sm rounded-2xl bg-[#0B1F45] text-[#F7F5EE] p-6 border border-[#93C5FD]/40 shadow-2xl space-y-3"
                dir={isUrdu ? 'rtl' : 'ltr'}
                onClick={(e) => e.stopPropagation()}
              >
                <h3 className={`text-xl font-bold text-[#60A5FA] ${isUrdu ? 'font-urdu' : 'font-display'}`}>
                  {isUrdu ? 'مسجدِ بلال ایپ انسٹال کریں' : 'Install Masjid-e-Bilal'}
                </h3>
                <p className={`text-sm text-[#DBEAFE] leading-relaxed ${isUrdu ? 'font-urdu' : ''}`}>
                  {isUrdu ? (
                    <>
                      ۱۔ سفاری براؤزر میں <strong>Share</strong> آئیکن پر ٹیپ کریں۔
                      <br />
                      ۲۔ نیچے اسکرول کر کے <strong>Add to Home Screen</strong> منتخب کریں۔
                    </>
                  ) : (
                    <>
                      1. Tap the <strong>Share</strong> icon in Safari.
                      <br />
                      2. Scroll down and select <strong>Add to Home Screen</strong>.
                    </>
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className={`w-full min-h-[44px] rounded-xl bg-[#93C5FD] text-[#071A3D] text-sm font-semibold cursor-pointer ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  {t.close}
                </button>
              </div>
            </div>
          );

          return typeof document !== 'undefined' ? createPortal(guideNode, document.body) : guideNode;
        })()}
    </div>
  );
};
