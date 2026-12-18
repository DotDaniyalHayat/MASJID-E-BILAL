import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { PublicTimetable } from './components/PublicTimetable';
import type { Language, TimetablePayload } from './types/timetable';
import { buildInstantInitialTimetable } from './utils/instantTimetable';

const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })),
);

function getInitialTimetable(): TimetablePayload {
  try {
    const cached = localStorage.getItem('masjid_cached_timetable');
    if (cached) {
      return JSON.parse(cached) as TimetablePayload;
    }
  } catch {
    // Ignore storage parse/access errors
  }
  return buildInstantInitialTimetable();
}

export default function App() {
  const [view, setView] = useState<'public' | 'admin'>('public');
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

  const [timetable, setTimetable] = useState<TimetablePayload>(() => getInitialTimetable());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef<Promise<void> | null>(null);

  const fetchTimetable = useCallback((forceFresh = false) => {
    if (inFlightRef.current && !forceFresh) {
      return inFlightRef.current;
    }

    const task = (async () => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 8000);
      try {
        setError('');
        const endpoint = forceFresh ? '/api/timetable/today?fresh=1' : '/api/timetable/today';
        const res = await fetch(endpoint, {
          signal: controller.signal,
          cache: forceFresh ? 'no-store' : 'default',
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

  useEffect(() => {
    fetchTimetable(false);
    const interval = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        fetchTimetable(false);
      }
    }, 1000 * 60 * 15);
    return () => window.clearInterval(interval);
  }, [fetchTimetable]);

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

  const handleOpenAdmin = useCallback(() => setView('admin'), []);
  const handleBackToSite = useCallback(() => setView('public'), []);
  const handleDataUpdated = useCallback(() => fetchTimetable(true), [fetchTimetable]);
  const handleRefresh = useCallback(() => fetchTimetable(true), [fetchTimetable]);

  if (view === 'admin') {
    return (
      <Suspense
        fallback={
          <div className="min-h-dvh islamic-lattice-bg flex items-center justify-center p-4">
            <div className="w-8 h-8 rounded-full border-2 border-[#1746B5]/20 border-t-[#1746B5] animate-spin" />
          </div>
        }
      >
        <AdminPanel
          onBackToSite={handleBackToSite}
          onDataUpdated={handleDataUpdated}
        />
      </Suspense>
    );
  }

  return (
    <PublicTimetable
      data={timetable}
      loading={loading}
      error={error}
      language={language}
      onLanguageChange={handleLanguageChange}
      reduceMotion={reduceMotion}
      onToggleReduceMotion={handleToggleReduceMotion}
      onOpenAdmin={handleOpenAdmin}
      onRefresh={handleRefresh}
    />
  );
}
