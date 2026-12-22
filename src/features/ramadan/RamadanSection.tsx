import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Calendar, Moon, Share2, Sun } from 'lucide-react';
import type {
  AnnouncementItem,
  Language,
  RamadanDayRow,
  RamadanSettings,
} from '../../types/timetable';
import { formatTime24To12Client, getKarachiNow } from '../../utils/karachiClock';
import type { ShareCardPayload } from '../community/ShareCardModal';

interface RamadanSectionProps {
  language: Language;
  settings: RamadanSettings;
  calendar: RamadanDayRow[];
  announcements: AnnouncementItem[];
  onShareCard: (card: ShareCardPayload) => void;
  onBackHome: () => void;
}

function secondsUntilTime24(time24: string, nowSecOfDay: number): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time24 || '');
  if (!m) return null;
  const target = Number(m[1]) * 3600 + Number(m[2]) * 60;
  let diff = target - nowSecOfDay;
  if (diff < 0) diff += 86400;
  return diff;
}

function formatCountdown(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const RamadanSection: React.FC<RamadanSectionProps> = ({
  language,
  settings,
  calendar,
  announcements,
  onShareCard,
  onBackHome,
}) => {
  const isUrdu = language === 'ur';
  const [clock, setClock] = useState(() => getKarachiNow());

  useEffect(() => {
    const id = window.setInterval(() => setClock(getKarachiNow()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const todayRow = useMemo(() => {
    return calendar.find((d) => d.gregorian_date === clock.isoDate) || calendar[0] || null;
  }, [calendar, clock.isoDate]);

  const nowSec = clock.hours24 * 3600 + clock.minutes * 60 + clock.seconds;
  const sehriSec = todayRow?.sehri_end ? secondsUntilTime24(todayRow.sehri_end, nowSec) : null;
  const iftarSec = todayRow?.iftar_time ? secondsUntilTime24(todayRow.iftar_time, nowSec) : null;

  const ramadanNotices = useMemo(
    () =>
      announcements.filter((a) =>
        ['ramadan', 'taraweeh', 'eid'].includes((a.extended_category || a.category || '').toLowerCase()),
      ),
    [announcements],
  );

  return (
    <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 pb-16 space-y-6">
      <div className="ios-glass rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3.5">
          <button
            type="button"
            onClick={onBackHome}
            className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-sm font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
            <span>{isUrdu ? 'واپس' : 'Home'}</span>
          </button>
          <div>
            <h1 className={`text-xl sm:text-2xl font-bold text-white leading-snug ${isUrdu ? 'font-urdu' : 'font-display'}`}>
              {isUrdu ? `رمضان المبارک ${settings.year_hijri || ''} ھ` : `Ramadan ${settings.year_hijri || ''} AH`}
            </h1>
            <p className="text-xs sm:text-sm text-[#93C5FD]">
              {isUrdu ? 'سحری، افطار، تراویح اور ختمِ قرآن کا مقامی نظام الاوقات' : 'Official Local Sehri, Iftar, Taraweeh & Khatam Schedule'}
            </p>
          </div>
        </div>
        <div className="font-calligraphy text-2xl sm:text-3xl text-[#93C5FD] leading-snug" dir="rtl" lang="ar">
          رمضان المبارك
        </div>
      </div>

      {/* Sehri / Iftar live cards */}
      {todayRow && (todayRow.sehri_end || todayRow.iftar_time) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="ios-glass-card rounded-3xl p-5 sm:p-6 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#93C5FD]">
              <Moon className="w-4 h-4" />
              <span>{isUrdu ? 'اختتامِ سحری' : 'Sehri Ends'}</span>
            </div>
            <div className="font-mono-tabular text-3xl sm:text-4xl font-bold text-white">
              {todayRow.sehri_end ? formatTime24To12Client(todayRow.sehri_end) : '-'}
            </div>
            {sehriSec !== null && (
              <div className="text-xs text-[#BFDBFE] font-mono-tabular">
                {isUrdu ? 'باقی وقت:' : 'Countdown:'} {formatCountdown(sehriSec)}
              </div>
            )}
          </div>

          <div className="ios-glass-active rounded-3xl p-5 sm:p-6 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#DBEAFE]">
              <Sun className="w-4 h-4" />
              <span>{isUrdu ? 'وقتِ افطار' : 'Iftar Time'}</span>
            </div>
            <div className="font-mono-tabular text-3xl sm:text-4xl font-bold text-white">
              {todayRow.iftar_time ? formatTime24To12Client(todayRow.iftar_time) : '-'}
            </div>
            {iftarSec !== null && (
              <div className="text-xs text-[#DBEAFE] font-mono-tabular">
                {isUrdu ? 'باقی وقت:' : 'Countdown:'} {formatCountdown(iftarSec)}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="ios-glass rounded-3xl p-6 text-center space-y-2">
          <Moon className="w-8 h-8 text-[#93C5FD] mx-auto" />
          <h2 className={`text-base sm:text-lg font-bold text-white ${isUrdu ? 'font-urdu' : 'font-display'}`}>
            {isUrdu ? 'مقامی رمضان کیلنڈر ابھی شامل نہیں کیا گیا' : 'Official Ramadan Timetable Awaiting Configuration'}
          </h2>
          <p className="text-xs sm:text-sm text-[#BFDBFE] max-w-xl mx-auto">
            {isUrdu
              ? 'مسجد انتظامیہ چاند نظر آنے کے بعد مقامی سحری و افطار کے اوقات ایڈمن پینل سے شائع کرے گی۔'
              : 'Local Sehri and Iftar timings will be published by Masjid-e-Bilal administration in the Admin Panel upon moon sighting confirmation.'}
          </p>
        </div>
      )}

      {/* Taraweeh, Khatam, Laylat-ul-Qadr & Eid Info */}
      {(settings.taraweeh_time ||
        settings.taraweeh_note_en ||
        settings.khatam_date ||
        settings.laylat_qadr_note_en ||
        settings.eid_note_en) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(settings.taraweeh_time || settings.taraweeh_note_en || settings.taraweeh_note_ur) && (
            <div className="ios-glass-card rounded-2xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold uppercase tracking-wider text-[#93C5FD]">
                  {isUrdu ? 'نمازِ تراویح' : 'Taraweeh Schedule'}
                </h2>
                {settings.taraweeh_time && (
                  <button
                    type="button"
                    onClick={() =>
                      onShareCard({
                        kind: 'ramadan',
                        titleEn: 'Taraweeh at Masjid-e-Bilal',
                        textEn: `Taraweeh Time: ${formatTime24To12Client(settings.taraweeh_time)}${settings.taraweeh_note_en ? '\n' + settings.taraweeh_note_en : ''}`,
                        textUr: settings.taraweeh_note_ur,
                        reference: `Ramadan ${settings.year_hijri} AH`,
                      })
                    }
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                    aria-label="Share Taraweeh card"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {settings.taraweeh_time && (
                <div className="font-mono-tabular text-2xl font-bold text-white">
                  {formatTime24To12Client(settings.taraweeh_time)}
                </div>
              )}
              {(isUrdu ? settings.taraweeh_note_ur : settings.taraweeh_note_en) && (
                <p className={`text-sm text-[#DBEAFE] ${isUrdu ? 'font-urdu' : ''}`}>
                  {isUrdu ? settings.taraweeh_note_ur : settings.taraweeh_note_en}
                </p>
              )}
            </div>
          )}

          {(settings.khatam_date || settings.khatam_note_en || settings.khatam_note_ur) && (
            <div className="ios-glass-card rounded-2xl p-5 space-y-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#93C5FD]">
                {isUrdu ? 'ختمِ قرآن' : 'Khatam-ul-Quran'}
              </h2>
              {settings.khatam_date && (
                <div className="text-lg font-bold text-white flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#60A5FA]" />
                  {settings.khatam_date}
                </div>
              )}
              {(isUrdu ? settings.khatam_note_ur : settings.khatam_note_en) && (
                <p className={`text-sm text-[#DBEAFE] ${isUrdu ? 'font-urdu' : ''}`}>
                  {isUrdu ? settings.khatam_note_ur : settings.khatam_note_en}
                </p>
              )}
            </div>
          )}

          {(settings.laylat_qadr_note_en || settings.laylat_qadr_note_ur) && (
            <div className="ios-glass-card rounded-2xl p-5 space-y-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#93C5FD]">
                {isUrdu ? 'لیلۃ القدر' : 'Laylat-ul-Qadr'}
              </h2>
              <p className={`text-sm text-[#DBEAFE] ${isUrdu ? 'font-urdu' : ''}`}>
                {isUrdu ? settings.laylat_qadr_note_ur || settings.laylat_qadr_note_en : settings.laylat_qadr_note_en}
              </p>
            </div>
          )}

          {(settings.eid_note_en || settings.eid_note_ur) && (
            <div className="ios-glass-card rounded-2xl p-5 space-y-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#93C5FD]">
                {isUrdu ? 'عید الفطر اعلان' : 'Eid-ul-Fitr Announcement'}
              </h2>
              <p className={`text-sm text-[#DBEAFE] ${isUrdu ? 'font-urdu' : ''}`}>
                {isUrdu ? settings.eid_note_ur || settings.eid_note_en : settings.eid_note_en}
              </p>
            </div>
          )}
        </div>
      )}

      {/* 30-day calendar table */}
      {calendar.length > 0 && (
        <div className="ios-glass rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10">
            <h2 className="font-display text-base font-bold text-white">
              {isUrdu ? '۳۰ روزہ رمضان کیلنڈر' : 'Official Ramadan Calendar'}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className={`w-full border-collapse text-sm ${isUrdu ? 'text-right' : 'text-left'}`}>
              <thead className={`bg-black/20 text-xs text-[#93C5FD] ${isUrdu ? 'font-urdu' : 'uppercase'}`}>
                <tr>
                  <th className="py-3 px-4">{isUrdu ? 'دن' : 'Day'}</th>
                  <th className="py-3 px-4">{isUrdu ? 'تاریخ' : 'Date'}</th>
                  <th className="py-3 px-4">{isUrdu ? 'اختتامِ سحری' : 'Sehri Ends'}</th>
                  <th className="py-3 px-4">{isUrdu ? 'افطار' : 'Iftar'}</th>
                  <th className="py-3 px-4">{isUrdu ? 'تفصیل' : 'Notes'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {calendar.map((row) => {
                  const isToday = row.gregorian_date === clock.isoDate;
                  return (
                    <tr
                      key={row.day_number}
                      className={isToday ? 'bg-[#2563EB]/25 font-semibold' : 'hover:bg-white/5'}
                    >
                      <td className="py-2.5 px-4 font-mono-tabular text-[#93C5FD]">{row.day_number}</td>
                      <td className="py-2.5 px-4 text-white" dir="ltr">
                        {row.gregorian_date || '-'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-white" dir="ltr">
                        {row.sehri_end ? formatTime24To12Client(row.sehri_end) : '-'}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-[#93C5FD]" dir="ltr">
                        {row.iftar_time ? formatTime24To12Client(row.iftar_time) : '-'}
                      </td>
                      <td className={`py-2.5 px-4 text-xs text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
                        {(isUrdu ? row.note_ur : row.note_en) || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Ramadan Announcements */}
      {ramadanNotices.length > 0 && (
        <div className="ios-glass rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-white">
            {isUrdu ? 'رمضان کے اعلانات' : 'Ramadan Announcements'}
          </h2>
          <div className="space-y-2.5">
            {ramadanNotices.map((n) => (
              <div key={n.id} className="rounded-xl bg-white/5 border border-white/10 p-4 space-y-1">
                <div className="text-sm font-bold text-white">
                  {isUrdu ? n.title_ur || n.title_en : n.title_en}
                </div>
                <p className="text-xs text-[#DBEAFE]">
                  {isUrdu ? n.body_ur || n.body_en : n.body_en}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </main>
  );
};
