import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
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
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { AppRoute, Language, TimetablePayload } from '../types/timetable';
import type { ShareCardPayload } from './ShareCardModal';
import { COPY, MONTH_NAMES_EN, MONTH_NAMES_UR } from '../utils/i18n';
import {
  computeNextPrayer,
  formatTime24ToUrduPhrase,
  getActivePrayerState,
  getKarachiNow,
  type KarachiClockSnapshot,
} from '../utils/karachiClock';
import { KarachiClockDisplay } from './KarachiClockDisplay';
import { MosqueEmblem } from './MosqueEmblem';

const AnnualScheduleModal = lazy(() =>
  import('./AnnualScheduleModal').then((m) => ({ default: m.AnnualScheduleModal })),
);
const LegalModal = lazy(() =>
  import('./LegalModal').then((m) => ({ default: m.LegalModal })),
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

  const toggleActivePrayerDetails = (key: string) => {
    setExpandedActiveKey((prev) => (prev === key ? null : key));
  };

  const scrollToSection = (sectionId: string) => {
    setMobileMenuOpen(false);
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

  const sunriseDisplay = data?.qazaConfig?.astronomicalSnapshot?.sunrise12 || '—';
  const jumuahNoteText = data ? (isUrdu ? data.jumuah.noteUr : data.jumuah.noteEn) : '';

  return (
    <div
      className={`min-h-dvh text-[#f5f5f7] flex flex-col logo-watermark-bg ${
        reduceMotion ? 'reduce-motion' : ''
      }`}
      style={{
        background: 'radial-gradient(circle at 50% 0%, #172852 0%, #0b1329 60%, #050814 100%)',
      }}
      dir={isUrdu ? 'rtl' : 'ltr'}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-[#2563EB] focus:text-white focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        {isUrdu ? 'مرکزی مواد پر جائیں' : 'Skip to main content'}
      </a>
      {/* Floating iOS Liquid Glass Navigation Header */}
      <header className="sticky top-3 z-40 px-3 sm:px-6 max-w-6xl mx-auto w-full">
        <div
          className="relative ios-glass rounded-2xl h-[68px] sm:h-[74px] flex items-center justify-center gap-4 px-4 shadow-2xl"
          dir="ltr"
        >
          {/* LEFT: Mobile Menu Trigger + Desktop Left Navigation */}
          <div className="absolute left-4 top-1/2 -translate-y-1/2 z-10 flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/15 text-white border border-white/15 transition-all cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <nav
              aria-label="Primary navigation left"
              className="hidden md:flex items-center gap-1"
            >
              <button
                type="button"
                onClick={() => scrollToSection('section-timings')}
                className={`min-h-[38px] px-3 rounded-xl text-xs lg:text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 transition-all cursor-pointer whitespace-nowrap ${
                  isUrdu ? 'font-urdu leading-none' : ''
                }`}
              >
                {t.navTimings}
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('section-jumuah')}
                className={`min-h-[38px] px-3 rounded-xl text-xs lg:text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 transition-all cursor-pointer whitespace-nowrap ${
                  isUrdu ? 'font-urdu leading-none' : ''
                }`}
              >
                {t.navJumuah}
              </button>
              <button
                type="button"
                onClick={() => setShowScheduleModal(true)}
                className={`min-h-[38px] px-3 rounded-xl text-xs lg:text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 transition-all cursor-pointer whitespace-nowrap ${
                  isUrdu ? 'font-urdu leading-none' : ''
                }`}
              >
                {t.navSchedule}
              </button>
            </nav>
          </div>

          {/* CENTER: Flexbox-Centered Official Transparent Logo & Title Stack */}
          <div className="flex flex-col items-center justify-center text-center min-w-0 pointer-events-none select-none">
            <img
              src="/assets/logo-mark.webp?v=20261219b"
              alt="Masjid-e-Bilal Official Logo"
              width={22}
              height={28}
              decoding="async"
              fetchPriority="high"
              className="h-6 sm:h-7 w-auto mx-auto object-contain shrink-0 drop-shadow-[0_2px_8px_rgba(96,165,250,0.45)]"
            />
            <h1 className="font-masjid text-[12px] min-[390px]:text-[13px] sm:text-base md:text-[17px] font-bold tracking-[0.08em] sm:tracking-[0.14em] text-white whitespace-nowrap leading-none mt-0.5 drop-shadow-[0_2px_8px_rgba(255,255,255,0.25)]">
              MASJID-E-BILAL
            </h1>
            <div
              className="font-calligraphy text-[11px] sm:text-sm text-blue-300 leading-none mt-0.5 whitespace-nowrap"
              dir="rtl"
              lang="ar"
            >
              مسجدِ بلال
            </div>
          </div>

          {/* RIGHT: Desktop Right Nav + Language Switch + Admin & Utility Controls */}
          <div className="absolute right-4 top-1/2 -translate-y-1/2 z-10 flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => scrollToSection('section-notices')}
              className={`hidden md:inline-flex items-center min-h-[38px] px-3 rounded-xl text-xs lg:text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 transition-all cursor-pointer whitespace-nowrap ${
                isUrdu ? 'font-urdu leading-none' : ''
              }`}
            >
              {t.navNotices}
            </button>

            {/* Reduced motion toggle (Desktop large screens) */}
            <button
              type="button"
              onClick={onToggleReduceMotion}
              title={reduceMotion ? t.standardMotion : t.reduceMotion}
              aria-label={reduceMotion ? t.standardMotion : t.reduceMotion}
              className={`hidden xl:flex min-h-[38px] px-2.5 items-center gap-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                reduceMotion
                  ? 'border-blue-400 bg-blue-500/20 text-blue-200 shadow-inner'
                  : 'border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-blue-400" />
              <span className={`whitespace-nowrap ${isUrdu ? 'font-urdu leading-none' : ''}`}>
                {reduceMotion ? t.reduceMotion : t.standardMotion}
              </span>
            </button>

            {/* Language Switch: English | اردو */}
            <div
              className="flex items-center p-0.5 rounded-xl bg-black/30 border border-white/15 shadow-inner"
              role="group"
              aria-label="Language switch"
            >
              <button
                type="button"
                onClick={() => onLanguageChange('en')}
                className={`min-h-[32px] px-2.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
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
                className={`min-h-[32px] px-2.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-urdu leading-none font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  language === 'ur'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                اردو
              </button>
            </div>

            {/* PWA Install Button (Desktop/Tablet) */}
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                aria-label="Install Masjid-e-Bilal app"
                className="hidden sm:flex min-h-[38px] px-3 items-center gap-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-500 transition-all shadow-md cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Install</span>
              </button>
            )}

            {/* Admin Panel Access Icon */}
            <button
              type="button"
              onClick={onOpenAdmin}
              aria-label={t.adminAccess}
              title={t.adminAccess}
              className="hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-white/15 bg-white/10 text-slate-200 hover:text-white hover:bg-white/20 transition-all cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Responsive Navigation Drawer (iOS Liquid Glass Sheet) */}
        {mobileMenuOpen && (
          <div className="md:hidden mt-2 ios-glass rounded-2xl px-4 py-4 space-y-2 shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200">
              <button
                type="button"
                onClick={() => scrollToSection('section-timings')}
                className={`w-full min-h-[44px] px-3 rounded-xl flex items-center justify-between text-sm font-medium text-[#F7F5EE] hover:bg-[#103A8C] transition-colors cursor-pointer ${
                  isUrdu ? 'font-urdu' : ''
                }`}
              >
                <span>{t.navTimings}</span>
                <ChevronRight className={`w-4 h-4 text-[#93C5FD] ${isUrdu ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('section-jumuah')}
                className={`w-full min-h-[44px] px-3 rounded-xl flex items-center justify-between text-sm font-medium text-[#F7F5EE] hover:bg-[#103A8C] transition-colors cursor-pointer ${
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
                className={`w-full min-h-[44px] px-3 rounded-xl flex items-center justify-between text-sm font-medium text-[#F7F5EE] hover:bg-[#103A8C] transition-colors cursor-pointer ${
                  isUrdu ? 'font-urdu' : ''
                }`}
              >
                <span>{t.navSchedule}</span>
                <CalendarDays className="w-4 h-4 text-[#93C5FD]" />
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('section-notices')}
                className={`w-full min-h-[44px] px-3 rounded-xl flex items-center justify-between text-sm font-medium text-[#F7F5EE] hover:bg-[#103A8C] transition-colors cursor-pointer ${
                  isUrdu ? 'font-urdu' : ''
                }`}
              >
                <span>{t.navNotices}</span>
                <ChevronRight className={`w-4 h-4 text-[#93C5FD] ${isUrdu ? 'rotate-180' : ''}`} />
              </button>

              <div className="pt-1.5 border-t border-white/10 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onToggleReduceMotion();
                    setMobileMenuOpen(false);
                  }}
                  className={`flex-1 min-h-[44px] px-3 rounded-xl border border-[#60A5FA]/25 bg-[#103A8C] inline-flex items-center justify-center gap-2 text-xs font-medium text-[#DBEAFE] cursor-pointer ${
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
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#93C5FD] text-[#071A3D] inline-flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer"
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
                    className="flex-1 min-h-[44px] px-3 rounded-xl border border-[#60A5FA]/35 bg-[#103A8C] text-[#60A5FA] inline-flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer"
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
                  className={`flex-1 min-h-[44px] px-3 rounded-xl border border-[#60A5FA]/35 bg-[#103A8C] inline-flex items-center justify-center gap-2 text-xs font-semibold text-[#60A5FA] cursor-pointer ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>{t.adminAccess}</span>
                </button>
              </div>
          </div>
        )}
      </header>

      {/* Main Content Container */}
      <main id="main-content" className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-8 flex-1 space-y-5">
        {/* Compact Platform Quick Navigation Bar */}
        {onNavigate && (
          <nav aria-label="Platform sections" className="relative">
            <button
              type="button"
              onClick={() => setQuickMenuOpen((prev) => !prev)}
              aria-expanded={quickMenuOpen}
              aria-controls="platform-quick-menu"
              className={`w-full min-h-[42px] px-4 rounded-2xl ios-glass text-xs sm:text-sm font-semibold text-white hover:bg-white/15 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                quickMenuOpen ? 'border-[#93C5FD]/40 bg-white/12' : ''
              } ${isUrdu ? 'font-urdu' : ''}`}
            >
              <span className="inline-flex items-center gap-2">
                {quickMenuOpen ? (
                  <X className="w-4 h-4 text-[#93C5FD]" />
                ) : (
                  <Menu className="w-4 h-4 text-[#93C5FD]" />
                )}
                <span>{isUrdu ? 'مینو' : 'Menu'}</span>
              </span>
              <ChevronDown
                className={`w-4 h-4 text-[#93C5FD] transition-transform duration-200 ${
                  quickMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {quickMenuOpen && (
              <div
                id="platform-quick-menu"
                className="mt-2 rounded-2xl ios-glass border border-[#93C5FD]/25 p-2 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 shadow-2xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setQuickMenuOpen(false);
                    onNavigate('ramadan');
                  }}
                  className={`min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2.5 cursor-pointer border transition-colors ${
                    ramadanEnabled
                      ? 'bg-[#2563EB] text-white border-[#93C5FD]/60 hover:bg-[#1D4ED8]'
                      : 'bg-white/5 text-white border-white/10 hover:bg-white/15'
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
                    className={`min-h-[42px] px-3.5 rounded-xl bg-white/5 border border-white/10 text-xs sm:text-sm font-semibold text-white hover:bg-white/15 inline-flex items-center gap-2.5 cursor-pointer transition-colors ${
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
                  className={`min-h-[42px] px-3.5 rounded-xl bg-white/5 border border-white/10 text-xs sm:text-sm font-semibold text-white hover:bg-white/15 inline-flex items-center gap-2.5 cursor-pointer transition-colors ${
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
                  className={`min-h-[42px] px-3.5 rounded-xl bg-white/5 border border-white/10 text-xs sm:text-sm font-semibold text-white hover:bg-white/15 inline-flex items-center gap-2.5 cursor-pointer transition-colors ${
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
                    className={`min-h-[42px] px-3.5 rounded-xl bg-white/5 border border-white/10 text-xs sm:text-sm font-semibold text-[#DBEAFE] hover:bg-white/15 inline-flex items-center gap-2.5 cursor-pointer transition-colors ${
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
                    className={`min-h-[42px] px-3.5 rounded-xl bg-white/5 border border-white/10 text-xs sm:text-sm font-semibold text-[#DBEAFE] hover:bg-white/15 inline-flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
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
          </nav>
        )}

        {!isOnline && (
          <div
            className={`rounded-xl border border-[#93C5FD]/40 bg-[#103A8C] px-4 py-3 text-xs sm:text-sm text-[#F7F5EE] ${
              isUrdu ? 'font-urdu' : ''
            }`}
          >
            {isUrdu
              ? 'آف لائن موڈ — محفوظ شدہ اوقاتِ نماز دکھائے جا رہے ہیں۔'
              : 'Offline mode — showing last saved prayer timetable.'}
          </div>
        )}

        {loading && !data && (
          <div className="rounded-2xl bg-[#0B1F45] border border-[#60A5FA]/20 p-10 text-center space-y-3">
            <div className="w-10 h-10 mx-auto rounded-full border-2 border-[#93C5FD]/25 border-t-[#93C5FD] animate-spin" />
            <p className={`text-sm text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
              {isUrdu ? 'اوقاتِ نماز لوڈ ہو رہے ہیں...' : 'Loading Masjid-e-Bilal timetable...'}
            </p>
          </div>
        )}

        {error && !data && (
          <div className="rounded-2xl bg-[#0B1F45] border border-red-400/40 p-6 text-center space-y-3">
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
            {/* HERO DATE + LUMINOUS GOLD LIVE KARACHI CLOCK & NEXT PRAYER COUNTDOWN */}
            <section
              aria-label="Current dates, Karachi local time, and next prayer countdown"
              className="pb-4 border-b border-[#60A5FA]/20 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <MosqueEmblem className="hidden sm:block w-12 h-12 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm sm:text-base text-[#DBEAFE]">
                    {data.date.hijri.day > 0 && (
                      <>
                        <span className="font-display text-base sm:text-lg font-bold text-[#F7F5EE] tracking-wide">
                          {data.date.hijri.day} {data.date.hijri.monthEn} {data.date.hijri.year} AH
                        </span>
                        <span aria-hidden="true" className="text-[#93C5FD]">·</span>
                      </>
                    )}
                    <span className={isUrdu ? 'font-urdu text-sm sm:text-base' : ''}>
                      {weekdayText}،{' '}
                      {isUrdu ? data.date.formattedGregorianUr : data.date.formattedGregorianEn}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#BFDBFE]">
                    {data.date.hijri.monthAr && (
                      <span className="font-arabic text-base text-[#93C5FD]" dir="rtl" lang="ar">
                        {data.date.hijri.day} {data.date.hijri.monthAr} {data.date.hijri.year} هـ
                      </span>
                    )}
                    {(data.date.hijri.manualOverrideEnabled ||
                      data.date.hijri.adjustmentDays !== 0) && (
                      <span className={`text-[#93C5FD] ${isUrdu ? 'font-urdu' : ''}`}>
                        · {data.date.hijri.manualOverrideEnabled ? t.hijriManual : t.hijriAdjusted}
                      </span>
                    )}
                    {qazaEnabled && (
                      <span className={isUrdu ? 'font-urdu' : ''}>
                        ·{' '}
                        {activePrayer
                          ? `${t.activePeriodPrefix}: ${
                              isUrdu ? activePrayer.nameUr : activePrayer.nameEn
                            }`
                          : t.noActivePeriod}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <KarachiClockDisplay
                prayers={data.prayers}
                language={language}
                nextPrayerLabel={t.nextPrayer}
                tomorrowFajrLabel={t.tomorrowFajr}
                karachiIsoDate={data.date.karachiIso}
                onMinuteTick={handleMinuteTick}
                onDateRollover={onRefresh}
              />
            </section>

            {/* TIMETABLE SECTION ANCHOR */}
            <div id="section-timings" className="scroll-mt-24 space-y-5">
              {/* MOBILE LAYOUT (< lg): Featured Full-Width Arch + 2x2 Symmetrical Arch Grid */}
              <section aria-label="Mobile prayer timetable" className="lg:hidden space-y-3.5">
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
                      <div
                        style={{ backgroundColor: '#0b1f46' }}
                        className={`rounded-t-[36px] rounded-b-2xl border px-5 pt-5 pb-5 transition-colors shadow-lg ${
                          isActive && endingStatus.isEndingSoon
                            ? 'bg-[#2C240E]/90 border-amber-400'
                            : isActive
                              ? 'bg-[#2563EB] border-[#93C5FD]'
                              : 'bg-[#103A8C] border-[#93C5FD]/80'
                        }`}
                      >
                        <div className="text-center space-y-1">
                          <div className="font-arabic text-2xl font-bold text-[#93C5FD]" dir="rtl" lang="ar">
                            {prayer.nameAr}
                          </div>
                          <h2
                            className={`text-[#F7F5EE] leading-tight ${
                              isUrdu
                                ? 'font-urdu text-2xl font-bold'
                                : 'font-display text-3xl font-bold tracking-wide'
                            }`}
                          >
                            {isUrdu ? prayer.nameUr : prayer.nameEn}
                          </h2>
                          <div
                            className={`flex items-center justify-center gap-2 flex-wrap font-semibold ${
                              isUrdu
                                ? 'font-urdu text-xs'
                                : 'text-[11px] tracking-[0.14em] uppercase'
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

                        <div className="my-4 border-t border-white/12" />

                        {/* Active Prayer Only: Show JAMAAT TIME | PRAYER ENDS | QAZA STARTS + Details */}
                        {isActive ? (
                          <div className="space-y-3.5">
                            <div className="grid grid-cols-3 gap-2 text-center">
                              <div>
                                <div
                                  className={`font-semibold text-[#BFDBFE] ${
                                    isUrdu
                                      ? 'font-urdu text-[11px]'
                                      : 'text-[10px] tracking-wider uppercase'
                                  }`}
                                >
                                  {t.jamaatTimeCap}
                                </div>
                                <div
                                  className="font-mono-tabular text-base sm:text-lg font-semibold text-white mt-1"
                                  dir="ltr"
                                >
                                  {prayer.time12}
                                </div>
                              </div>

                              <div>
                                <div
                                  className={`font-semibold text-[#BFDBFE] ${
                                    isUrdu
                                      ? 'font-urdu text-[11px]'
                                      : 'text-[10px] tracking-wider uppercase'
                                  }`}
                                >
                                  {t.prayerEndsCap}
                                </div>
                                <div
                                  className={`font-mono-tabular text-base sm:text-lg font-semibold mt-1 ${
                                    endingStatus.isEndingSoon ? 'text-amber-300' : 'text-[#60A5FA]'
                                  }`}
                                  dir="ltr"
                                >
                                  {displayEnd12 || '—'}
                                </div>
                              </div>

                              <div>
                                <div
                                  className={`font-semibold text-[#BFDBFE] ${
                                    isUrdu
                                      ? 'font-urdu text-[11px]'
                                      : 'text-[10px] tracking-wider uppercase'
                                  }`}
                                >
                                  {t.qazaStartsCap}
                                </div>
                                <div
                                  className={`font-mono-tabular text-base sm:text-lg font-semibold mt-1 ${
                                    endingStatus.isEndingSoon ? 'text-amber-300' : 'text-[#F7F5EE]'
                                  }`}
                                  dir="ltr"
                                >
                                  {displayEnd12 || '—'}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span className={`text-[11px] text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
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
                                className={`min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#60A5FA]/35 bg-[#071A3D]/60 text-xs font-semibold text-[#60A5FA] hover:border-[#93C5FD] transition-colors cursor-pointer ${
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
                                className={`rounded-xl bg-[#071A3D]/75 border border-[#60A5FA]/25 px-3.5 py-3 text-xs space-y-1.5 text-[#DBEAFE] ${
                                  isUrdu ? 'font-urdu' : ''
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                                  <span>
                                    <strong className="text-[#60A5FA]">{t.startsAtLabel}:</strong>{' '}
                                    <span className="font-mono-tabular" dir="ltr">
                                      {prayer.astroStart12 || '—'}
                                    </span>
                                  </span>
                                  <span>
                                    <strong className="text-[#60A5FA]">{t.sourceLabel}:</strong>{' '}
                                    {isUrdu ? prayer.endSourceLabelUr : prayer.endSourceLabelEn}
                                  </span>
                                </div>
                                <div>
                                  <strong className="text-[#60A5FA]">{t.ruleLabel}:</strong>{' '}
                                  {isUrdu ? prayer.endRuleLabelUr : prayer.endRuleLabelEn}
                                </div>
                                {endNote && (
                                  <p className="text-[11px] text-[#BFDBFE] leading-relaxed pt-0.5">
                                    {endNote}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          /* Non-active featured fallback: Jamaat time only, NO Qaza */
                          <div className="text-center space-y-1">
                            <div className={`text-xs text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                              {t.jamaatTime}
                            </div>
                            <div
                              className="font-mono-tabular text-3xl font-semibold text-white"
                              dir="ltr"
                            >
                              {prayer.time12}
                            </div>
                            <div
                              className={`text-[11px] text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}
                            >
                              {isUrdu ? prayer.sourceLabelUr : prayer.sourceLabelEn}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                {/* Symmetrical 2x2 Arch Grid for the 4 inactive prayers (Qaza completely hidden) */}
                <div className="grid grid-cols-2 gap-3">
                  {remainingMobilePrayers.map((prayer) => {
                    const isNext =
                      countdown?.nextPrayer?.key === prayer.key && !countdown.isTomorrow;

                    return (
                      <div
                        key={prayer.key}
                        className={`rounded-t-[30px] rounded-b-2xl border px-3.5 pt-4 pb-4 text-center flex flex-col justify-between transition-colors ${
                          isNext
                            ? 'bg-[#103A8C] border-[#93C5FD]'
                            : 'bg-[#0B1F45]/95 border-[#60A5FA]/20'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="font-arabic text-lg font-bold text-[#93C5FD]" dir="rtl" lang="ar">
                            {prayer.nameAr}
                          </div>
                          <div
                            className={`text-[#F7F5EE] leading-tight ${
                              isUrdu
                                ? 'font-urdu text-xl font-bold'
                                : 'font-display text-2xl font-bold'
                            }`}
                          >
                            {isUrdu ? prayer.nameUr : prayer.nameEn}
                          </div>
                          <div
                            className={`min-h-[16px] font-semibold text-[#93C5FD] ${
                              isUrdu
                                ? 'font-urdu text-[11px]'
                                : 'text-[10px] tracking-wider uppercase'
                            }`}
                          >
                            {isNext ? t.upcomingNextCap : ''}
                          </div>
                        </div>

                        <div className="my-2.5 border-t border-white/10" />

                        <div className="space-y-0.5">
                          <div
                            className={`text-[11px] text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}
                          >
                            {t.jamaatTime}
                          </div>
                          <div
                            className="font-mono-tabular text-xl font-semibold text-white"
                            dir="ltr"
                          >
                            {prayer.time12}
                          </div>
                          {prayer.key === 'maghrib' &&
                          prayer.sunsetTime12 &&
                          prayer.status !== 'manual' ? (
                            <div
                              className={`text-[10px] text-[#BFDBFE]/85 tabular-nums ${
                                isUrdu ? 'font-urdu' : ''
                              }`}
                            >
                              {t.sunsetLabel}:{' '}
                              <span className="font-mono-tabular" dir="ltr">
                                {prayer.sunsetTime12}
                              </span>
                            </div>
                          ) : prayer.effectiveFrom && !prayer.isOverridden ? (
                            <div
                              className={`text-[10px] text-[#BFDBFE]/80 ${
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
                              className={`text-[10px] text-[#BFDBFE]/80 ${
                                isUrdu ? 'font-urdu' : ''
                              }`}
                            >
                              {isUrdu ? prayer.sourceLabelUr : prayer.sourceLabelEn}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* DESKTOP LAYOUT (>= lg): Exact 5-Arch Horizontal Row + Active Prayer Qaza Bar */}
              <section aria-label="Desktop prayer timetable" style={{ backgroundColor: '#0b1f46' }} className="hidden lg:block space-y-4">
                <div className="grid grid-cols-5 gap-3.5">
                  {data.prayers.map((prayer, index) => {
                    const isActive = qazaEnabled && activePrayer?.key === prayer.key;
                    const isNext =
                      countdown?.nextPrayer?.key === prayer.key && !countdown.isTomorrow;
                    const isSoon = isActive && activePrayerState.endingStatus.isEndingSoon;

                    return (
                      <div
                        key={prayer.key}
                        style={index === 1 ? { backgroundColor: '#0b1f46' } : undefined}
                        className={`rounded-t-[44px] rounded-b-2xl border px-4 py-6 text-center flex flex-col justify-between transition-colors ${
                          isSoon
                            ? 'bg-[#2C240E]/90 border-amber-400 shadow-lg'
                            : isActive
                              ? 'bg-[#2563EB] border-[#93C5FD] shadow-lg'
                              : isNext
                                ? 'bg-[#103A8C] border-[#93C5FD]/80'
                                : 'bg-[#0B1F45]/95 border-[#60A5FA]/22'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="font-arabic text-2xl font-bold text-[#93C5FD]" dir="rtl" lang="ar">
                            {prayer.nameAr}
                          </div>
                          <div
                            className={`text-[#F7F5EE] leading-tight ${
                              isUrdu
                                ? 'font-urdu text-2xl font-bold'
                                : 'font-display text-3xl font-bold tracking-wide'
                            }`}
                          >
                            {isUrdu ? prayer.nameUr : prayer.nameEn}
                          </div>
                          <div
                            className={`min-h-[18px] font-semibold ${
                              isUrdu
                                ? 'font-urdu text-xs'
                                : 'text-[11px] tracking-[0.12em] uppercase'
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

                        <div className="my-4 border-t border-white/12" />

                        <div className="space-y-1">
                          <div className={`text-xs text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                            {t.jamaatTime}
                          </div>
                          <div
                            className="font-mono-tabular text-2xl font-semibold text-white"
                            dir="ltr"
                          >
                            {prayer.time12}
                          </div>
                          <div
                            className={`text-[11px] text-[#BFDBFE]/80 ${
                              isUrdu ? 'font-urdu' : ''
                            }`}
                          >
                            {prayer.key === 'maghrib' &&
                            prayer.sunsetTime12 &&
                            prayer.status !== 'manual' ? (
                              <>
                                {t.sunsetLabel}:{' '}
                                <span className="font-mono-tabular" dir="ltr">
                                  {prayer.sunsetTime12}
                                </span>
                              </>
                            ) : isUrdu ? (
                              prayer.sourceLabelUr
                            ) : (
                              prayer.sourceLabelEn
                            )}
                          </div>
                        </div>
                      </div>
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
                        className={`rounded-2xl border px-6 py-4 transition-colors ${
                          endingStatus.isEndingSoon
                            ? 'bg-[#2C240E]/90 border-amber-400'
                            : 'bg-[#103A8C] border-[#93C5FD]/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-6">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              <span
                                className={`font-bold text-white ${
                                  isUrdu ? 'font-urdu text-lg' : 'font-display text-2xl'
                                }`}
                              >
                                {isUrdu ? activePrayer.nameUr : activePrayer.nameEn}
                              </span>
                              <span className="font-arabic text-lg font-bold text-[#93C5FD]" dir="rtl" lang="ar">
                                {activePrayer.nameAr}
                              </span>
                              <span
                                className={`font-semibold text-[#93C5FD] ${
                                  isUrdu ? 'font-urdu text-xs' : 'text-xs tracking-wider uppercase'
                                }`}
                              >
                                · {t.activeNow}
                              </span>
                              {endingStatus.isEndingSoon && (
                                <span
                                  className={`text-xs font-semibold text-amber-300 ${
                                    isUrdu ? 'font-urdu' : ''
                                  }`}
                                >
                                  · {t.endingSoon} {endingStatus.remainingMinutes}{' '}
                                  {isUrdu ? 'منٹ' : 'min'}
                                </span>
                              )}
                            </div>
                            <div className={`text-xs text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                              {isUrdu ? activePrayer.endRuleLabelUr : activePrayer.endRuleLabelEn}
                            </div>
                          </div>

                          <div className="flex items-center gap-8">
                            <div className="text-center">
                              <div
                                className={`font-semibold text-[#BFDBFE] ${
                                  isUrdu
                                    ? 'font-urdu text-[11px]'
                                    : 'text-[10px] tracking-wider uppercase'
                                }`}
                              >
                                {t.jamaatTimeCap}
                              </div>
                              <div
                                className="font-mono-tabular text-lg font-semibold text-white"
                                dir="ltr"
                              >
                                {activePrayer.time12}
                              </div>
                            </div>
                            <div className="text-center">
                              <div
                                className={`font-semibold text-[#BFDBFE] ${
                                  isUrdu
                                    ? 'font-urdu text-[11px]'
                                    : 'text-[10px] tracking-wider uppercase'
                                }`}
                              >
                                {t.prayerEndsCap}
                              </div>
                              <div
                                className={`font-mono-tabular text-lg font-semibold ${
                                  endingStatus.isEndingSoon ? 'text-amber-300' : 'text-[#60A5FA]'
                                }`}
                                dir="ltr"
                              >
                                {displayEnd12 || '—'}
                              </div>
                            </div>
                            <div className="text-center">
                              <div
                                className={`font-semibold text-[#BFDBFE] ${
                                  isUrdu
                                    ? 'font-urdu text-[11px]'
                                    : 'text-[10px] tracking-wider uppercase'
                                }`}
                              >
                                {t.qazaStartsCap}
                              </div>
                              <div
                                className={`font-mono-tabular text-lg font-semibold ${
                                  endingStatus.isEndingSoon ? 'text-amber-300' : 'text-[#F7F5EE]'
                                }`}
                                dir="ltr"
                              >
                                {displayEnd12 || '—'}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => toggleActivePrayerDetails(activePrayer.key)}
                              aria-expanded={isExpanded}
                              className={`min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-xl border border-[#60A5FA]/35 bg-[#071A3D]/60 text-xs font-semibold text-[#60A5FA] hover:border-[#93C5FD] transition-colors cursor-pointer ${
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
                            className={`mt-3 pt-3 border-t border-white/10 text-xs text-[#DBEAFE] flex flex-wrap items-center justify-between gap-3 ${
                              isUrdu ? 'font-urdu' : ''
                            }`}
                          >
                            <span>
                              <strong className="text-[#60A5FA]">{t.startsAtLabel}:</strong>{' '}
                              <span className="font-mono-tabular" dir="ltr">
                                {activePrayer.astroStart12 || '—'}
                              </span>
                            </span>
                            <span>
                              <strong className="text-[#60A5FA]">{t.sourceLabel}:</strong>{' '}
                              {isUrdu
                                ? activePrayer.endSourceLabelUr
                                : activePrayer.endSourceLabelEn}
                            </span>
                            {endNote && (
                              <p className="w-full text-[11px] text-[#BFDBFE]">{endNote}</p>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
              </section>
            </div>

            {/* SUNRISE (TULU), ANNUAL SCHEDULE & STRUCTURED FRIDAY PRAYER SECTION */}
            <section
              id="section-jumuah"
              aria-label="Sunrise, Annual Schedule, and Jumu'ah Friday Prayer"
              className="scroll-mt-24 space-y-4"
            >
              {/* Compact Sunrise & Annual Schedule Utility Strip */}
              <div className="rounded-2xl bg-[#0B1F45] border border-[#60A5FA]/25 px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-start">
                <div className="space-y-0.5">
                  <div className={`text-xs text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                    {t.sunriseTulu}
                  </div>
                  <div className="font-mono-tabular text-xl font-semibold text-white" dir="ltr">
                    {sunriseDisplay}
                  </div>
                </div>

                <div className={`text-xs text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                  {t.zuhrNotice}
                </div>

                <button
                  type="button"
                  onClick={() => setShowScheduleModal(true)}
                  style={{ backgroundColor: '#93c5fd' }}
                  className={`min-h-[44px] px-4 inline-flex items-center gap-2 rounded-xl border border-[#60A5FA]/35 bg-[#103A8C] text-xs font-semibold text-[#60A5FA] hover:border-[#93C5FD] transition-colors cursor-pointer shrink-0 ${
                    isUrdu ? 'font-urdu' : ''
                  }`}
                >
                  <CalendarDays className="w-4 h-4" />
                  <span>{t.annualScheduleBtn}</span>
                  <ChevronRight className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {/* Dedicated Structured Friday / Jumu'ah Prayer Panel */}
              <div className="rounded-2xl bg-[#0B1F45]/95 border border-[#93C5FD]/40 p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 pb-3 border-b border-[#60A5FA]/20">
                  <div>
                    <div className="font-calligraphy text-lg sm:text-xl text-[#93C5FD]" dir="rtl" lang="ar">
                      صلاة الجمعة المباركة
                    </div>
                    <h2
                      className={`text-[#F7F5EE] font-bold ${
                        isUrdu
                          ? 'font-urdu text-xl sm:text-2xl'
                          : 'font-display text-2xl sm:text-3xl tracking-wide'
                      }`}
                    >
                      {t.jumuahTitle}
                    </h2>
                  </div>
                  {jumuahNoteText && (
                    <p
                      className={`text-xs sm:text-sm text-[#BFDBFE] ${
                        isUrdu ? 'font-urdu' : ''
                      }`}
                    >
                      {jumuahNoteText}
                    </p>
                  )}
                </div>

                {data.jumuah.configured ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {/* Bayan Starts */}
                    <div style={{ backgroundColor: '#0b1f46' }} className="rounded-xl bg-[#071A3D]/75 border border-[#60A5FA]/25 px-4 py-3.5 text-center space-y-1">
                      <div
                        className={`text-xs text-[#BFDBFE] ${
                          isUrdu ? 'font-urdu text-sm' : 'font-medium uppercase tracking-wider'
                        }`}
                      >
                        {t.bayanStartsLabel}
                      </div>
                      {isUrdu ? (
                        <div className="font-urdu text-lg sm:text-xl font-bold text-[#F7F5EE]">
                          {formatTime24ToUrduPhrase(data.jumuah.bayanTime24)}
                        </div>
                      ) : (
                        <div
                          className="font-mono-tabular text-xl sm:text-2xl font-semibold text-[#F7F5EE]"
                          dir="ltr"
                        >
                          {data.jumuah.bayanTime12}
                        </div>
                      )}
                    </div>

                    {/* Khutbah Starts */}
                    <div style={{ backgroundColor: '#0b1f46' }} className="rounded-xl bg-[#071A3D]/75 border border-[#60A5FA]/25 px-4 py-3.5 text-center space-y-1">
                      <div
                        className={`text-xs text-[#BFDBFE] ${
                          isUrdu ? 'font-urdu text-sm' : 'font-medium uppercase tracking-wider'
                        }`}
                      >
                        {t.khutbahStartsLabel}
                      </div>
                      {isUrdu ? (
                        <div className="font-urdu text-lg sm:text-xl font-bold text-[#F7F5EE]">
                          {formatTime24ToUrduPhrase(data.jumuah.khutbahTime24)}
                        </div>
                      ) : (
                        <div
                          className="font-mono-tabular text-xl sm:text-2xl font-semibold text-[#F7F5EE]"
                          dir="ltr"
                        >
                          {data.jumuah.khutbahTime12}
                        </div>
                      )}
                    </div>

                    {/* Jumu'ah Prayer Jamaat */}
                    <div style={{ backgroundColor: '#0b1f46' }} className="rounded-xl bg-[#2563EB]/90 border border-[#93C5FD]/60 px-4 py-3.5 text-center space-y-1">
                      <div
                        className={`text-xs text-[#60A5FA] ${
                          isUrdu ? 'font-urdu text-sm' : 'font-semibold uppercase tracking-wider'
                        }`}
                      >
                        {t.jumuahPrayerLabel}
                      </div>
                      {isUrdu ? (
                        <div className="font-urdu text-lg sm:text-xl font-bold text-[#60A5FA]">
                          {formatTime24ToUrduPhrase(data.jumuah.time24)}
                        </div>
                      ) : (
                        <div
                          className="font-mono-tabular text-xl sm:text-2xl font-semibold text-[#60A5FA]"
                          dir="ltr"
                        >
                          {data.jumuah.time12}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className={`text-sm text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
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
              className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
            >
              {data.eid.isActive && (
                <section
                  aria-label="Eid prayer announcement"
                  className="lg:col-span-5 rounded-2xl bg-[#2563EB] border border-[#93C5FD]/60 p-5 space-y-2"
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
                style={{ backgroundColor: '#0b1f46' }}
                className={`${
                  data.eid.isActive ? 'lg:col-span-7' : 'lg:col-span-12'
                } rounded-2xl bg-[#0B1F45] border border-[#60A5FA]/25 overflow-hidden`}
              >
                <div className="px-5 py-4 border-b border-[#60A5FA]/20 flex items-center justify-between gap-3">
                  <h2
                    className={`font-bold text-[#F7F5EE] ${
                      isUrdu ? 'font-urdu text-lg sm:text-xl' : 'font-display text-2xl'
                    }`}
                  >
                    {t.announcementsTitle}
                  </h2>
                  <span className="font-arabic text-base text-[#93C5FD]" dir="rtl" lang="ar">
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
                              isUrdu ? 'font-urdu text-base sm:text-lg' : 'font-display text-xl'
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
                              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#DBEAFE] cursor-pointer shrink-0"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <p
                          className={`text-sm text-[#DBEAFE] leading-relaxed ${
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
                <div style={{ backgroundColor: '#0b1f46' }} className="px-5 py-4 bg-[#071A3D]/70 border-t border-[#60A5FA]/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <p
                    className={`text-xs text-[#BFDBFE] leading-relaxed ${
                      isUrdu ? 'font-urdu' : ''
                    }`}
                  >
                    {t.alertsNote}
                  </p>
                  <button
                    type="button"
                    onClick={handleToggleAlerts}
                    style={{ backgroundColor: '#93c5fd' }}
                    className={`min-h-[44px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 ${
                      isUrdu ? 'font-urdu' : ''
                    } ${
                      alertsSubscribed
                        ? 'bg-[#103A8C] border border-[#93C5FD]/40 text-[#60A5FA] hover:bg-[#2563EB]'
                        : 'bg-[#93C5FD] text-[#071A3D] hover:bg-[#60A5FA]'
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
              className="rounded-2xl bg-[#0B1F45]/90 border border-[#60A5FA]/25 px-5 sm:px-8 py-6 text-center space-y-3"
            >
              <p
                className="font-calligraphy text-2xl sm:text-3xl text-[#60A5FA] leading-relaxed"
                dir="rtl"
                lang="ar"
              >
                {t.quranQuoteAr}
              </p>
              <p
                className={`max-w-2xl mx-auto text-[#F7F5EE]/90 ${
                  isUrdu
                    ? 'font-urdu text-sm sm:text-base'
                    : 'font-display italic text-lg sm:text-xl'
                }`}
              >
                “{t.quranQuoteTrans}”
              </p>
              <div
                className={`text-xs text-[#BFDBFE] tracking-wider ${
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
      <footer style={{ backgroundColor: '#0b1f46' }} className="border-t border-[#60A5FA]/20 bg-[#071A3D]/90">
        <div style={{ backgroundColor: '#0b1f46' }} className="max-w-5xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-start">
          <div className="flex items-center gap-3">
            <MosqueEmblem className="w-8 h-8 shrink-0" />
            <div>
              <div className="flex items-baseline gap-2 flex-wrap justify-center sm:justify-start">
                <span className="font-masjid text-sm font-bold tracking-[0.12em] text-[#F7F5EE]">
                  MASJID-E-BILAL
                </span>
                <span className="font-calligraphy text-base text-[#93C5FD]" dir="rtl" lang="ar">
                  مسجدِ بلال
                </span>
              </div>
              <p className={`text-xs text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                {isUrdu
                  ? `${t.karachiLabel} · ${t.qazaPolicyCaption}`
                  : `${t.karachiLabel} · ${t.qazaPolicyCaption}`}
              </p>
            </div>
          </div>

          <div
            className={`flex flex-wrap items-center justify-center gap-4 text-xs text-[#DBEAFE] ${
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
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="hover:text-[#60A5FA] transition-colors cursor-pointer"
            >
              {isUrdu ? 'رازداری' : 'Privacy'}
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="hover:text-[#60A5FA] transition-colors cursor-pointer"
            >
              {isUrdu ? 'شرائط' : 'Terms'}
            </button>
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
      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#0B1F45] text-[#F7F5EE] p-6 border border-[#93C5FD]/40 shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-xl font-bold text-[#60A5FA]">
              Install Masjid-e-Bilal
            </h3>
            <p className="text-sm text-[#DBEAFE] leading-relaxed">
              1. Tap the <strong>Share</strong> icon in Safari.
              <br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#93C5FD] text-[#071A3D] text-sm font-semibold cursor-pointer"
            >
              {t.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
