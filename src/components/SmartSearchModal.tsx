import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Clock, Megaphone, Moon, Search, Tv, Users, X } from 'lucide-react';
import type { AppRoute, Language, MosqueEventItem, TimetablePayload } from '../types/timetable';

interface SmartSearchModalProps {
  open: boolean;
  onClose: () => void;
  language: Language;
  timetable: TimetablePayload;
  events: MosqueEventItem[];
  onNavigate: (route: AppRoute, options?: { sectionId?: string }) => void;
}

interface SearchResult {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  action: () => void;
}

export const SmartSearchModal: React.FC<SmartSearchModalProps> = ({
  open,
  onClose,
  language,
  timetable,
  events,
  onNavigate,
}) => {
  const isUrdu = language === 'ur';
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    setQuery('');
    window.setTimeout(() => inputRef.current?.focus(), 60);
  }, [open]);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    const out: SearchResult[] = [];

    // Quick page shortcuts
    const shortcuts: Array<{ route: AppRoute; title: string; sub: string; icon: React.ReactNode; kw: string }> = [
      { route: 'home', title: 'Prayer Timetable', sub: 'Daily schedule, countdown & clock', icon: <Clock className="w-4 h-4" />, kw: 'prayer time home timetable clock' },
      { route: 'ramadan', title: 'Ramadan Timetable', sub: 'Sehri, Iftar, Taraweeh & Khatam', icon: <Moon className="w-4 h-4" />, kw: 'ramadan sehri iftar taraweeh eid khatam' },
      { route: 'community', title: 'About, Events & Contact', sub: 'Mosque info, classes & message form', icon: <Users className="w-4 h-4" />, kw: 'about contact events classes imam location map' },
      { route: 'display', title: 'Digital Masjid TV Display', sub: 'Full-screen landscape display for LED screens', icon: <Tv className="w-4 h-4" />, kw: 'tv led display screen mosque fullscreen' },
    ];

    for (const s of shortcuts) {
      if (!q || s.title.toLowerCase().includes(q) || s.sub.toLowerCase().includes(q) || s.kw.includes(q)) {
        out.push({
          id: `page-${s.route}`,
          group: 'Sections',
          title: s.title,
          subtitle: s.sub,
          icon: s.icon,
          action: () => {
            onNavigate(s.route);
            onClose();
          },
        });
      }
    }

    // Prayer times
    for (const p of timetable.prayers) {
      if (
        !q ||
        p.nameEn.toLowerCase().includes(q) ||
        p.nameUr.includes(q) ||
        p.nameAr.includes(q) ||
        'prayer'.includes(q)
      ) {
        out.push({
          id: `prayer-${p.key}`,
          group: "Today's Prayers",
          title: `${p.nameEn} (${p.nameAr}) — ${p.time12}`,
          subtitle: `Valid ends: ${p.endTime12}`,
          icon: <Clock className="w-4 h-4" />,
          action: () => {
            onNavigate('home', { sectionId: 'section-timings' });
            onClose();
          },
        });
      }
    }

    // Jumuah
    if (timetable.jumuah.configured && (!q || 'jumuah jummah friday bayan khutbah'.includes(q))) {
      out.push({
        id: 'jumuah',
        group: "Today's Prayers",
        title: `Jumu'ah Prayer — ${timetable.jumuah.time12}`,
        subtitle: `Bayan ${timetable.jumuah.bayanTime12} · Khutbah ${timetable.jumuah.khutbahTime12}`,
        icon: <Calendar className="w-4 h-4" />,
        action: () => {
          onNavigate('home', { sectionId: 'section-jumuah' });
          onClose();
        },
      });
    }

    // Announcements
    for (const a of timetable.announcements) {
      if (
        !q ||
        a.title_en.toLowerCase().includes(q) ||
        a.body_en.toLowerCase().includes(q) ||
        a.title_ur.includes(q)
      ) {
        out.push({
          id: `ann-${a.id}`,
          group: 'Announcements',
          title: isUrdu ? a.title_ur || a.title_en : a.title_en,
          subtitle: (a.extended_category || a.category).toUpperCase(),
          icon: <Megaphone className="w-4 h-4" />,
          action: () => {
            onNavigate('home', { sectionId: 'section-notices' });
            onClose();
          },
        });
      }
    }

    // Events
    for (const ev of events) {
      if (!q || ev.title_en.toLowerCase().includes(q) || ev.description_en.toLowerCase().includes(q)) {
        out.push({
          id: `ev-${ev.id}`,
          group: 'Events',
          title: isUrdu ? ev.title_ur || ev.title_en : ev.title_en,
          subtitle: ev.event_date || ev.category,
          icon: <Calendar className="w-4 h-4" />,
          action: () => {
            onNavigate('community');
            onClose();
          },
        });
      }
    }

    return out.slice(0, 18);
  }, [query, timetable, events, isUrdu, onNavigate, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] bg-[#040E22]/75 backdrop-blur-sm p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Search Masjid-e-Bilal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl ios-glass rounded-3xl overflow-hidden shadow-2xl border border-[#93C5FD]/30"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/15">
          <Search className="w-5 h-5 text-[#93C5FD] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            aria-label={isUrdu ? 'ویب سائٹ تلاش کریں' : 'Search website'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isUrdu
                ? 'نماز، اعلان، رمضان یا پروگرام تلاش کریں...'
                : 'Search prayers, announcements, Ramadan, or events...'
            }
            className="flex-1 bg-transparent text-white text-sm sm:text-base placeholder:text-blue-200/75 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="min-h-[34px] min-w-[34px] rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60dvh] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#BFDBFE]">
              No matching results found for "{query}".
            </div>
          ) : (
            results.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={r.action}
                className="w-full px-3.5 py-3 rounded-xl hover:bg-white/10 flex items-center gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="w-9 h-9 rounded-xl bg-[#2563EB]/25 border border-[#60A5FA]/35 text-[#93C5FD] flex items-center justify-center shrink-0">
                  {r.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{r.title}</div>
                  <div className="text-xs text-[#BFDBFE] truncate">{r.subtitle}</div>
                </div>
                <span className="text-[10px] uppercase tracking-wider text-[#93C5FD]/80 shrink-0 hidden sm:inline">
                  {r.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
