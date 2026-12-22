import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Language, MonthlyCalendarDay } from '../../types/timetable';
import { COPY, MONTH_NAMES_EN, MONTH_NAMES_UR } from '../../utils/i18n';
import { getKarachiNow } from '../../utils/karachiClock';

interface MonthlyCalendarModalProps {
  open: boolean;
  onClose: () => void;
  language: Language;
}

export const MonthlyCalendarModal: React.FC<MonthlyCalendarModalProps> = ({
  open,
  onClose,
  language,
}) => {
  const isUrdu = language === 'ur';
  const t = COPY[language];
  const [todayIso, setTodayIso] = useState(() => getKarachiNow().isoDate);
  const [initY, initM] = todayIso.split('-').map(Number);
  const [year, setYear] = useState<number>(initY || new Date().getUTCFullYear());
  const [month, setMonth] = useState<number>(initM || new Date().getUTCMonth() + 1);
  const [days, setDays] = useState<MonthlyCalendarDay[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showAzan, setShowAzan] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTodayIso(getKarachiNow().isoDate);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`/api/timetable/month?year=${year}&month=${month}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error('Unable to load monthly prayer calendar');
        return res.json();
      })
      .then((json) => {
        if (!cancelled) setDays(Array.isArray(json.days) ? json.days : []);
      })
      .catch((err) => {
        if (!cancelled) setError((err as Error).message || 'Network error');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, year, month]);

  if (!open) return null;

  const stepMonth = (delta: number) => {
    const dt = new Date(Date.UTC(year, month - 1 + delta, 1));
    setYear(dt.getUTCFullYear());
    setMonth(dt.getUTCMonth() + 1);
  };

  const monthLabel = isUrdu ? MONTH_NAMES_UR[month - 1] : MONTH_NAMES_EN[month - 1];

  const modalNode = (
    <div
      className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center bg-[#040E22]/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isUrdu ? 'ماہانہ نماز کیلنڈر' : 'Monthly Prayer Calendar'}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-6xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl ios-glass border border-[#93C5FD]/30 shadow-2xl overflow-hidden"
        dir={isUrdu ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 sm:px-6 py-4 bg-[#103A8C]/80 border-b border-white/10">
          <div className="flex items-center gap-2" dir="ltr">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label={isUrdu ? 'پچھلا مہینہ' : 'Previous month'}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h2
              className={`text-lg sm:text-xl font-bold text-white min-w-[160px] text-center ${
                isUrdu ? 'font-urdu' : 'font-display'
              }`}
            >
              {monthLabel} {year}
            </h2>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label={isUrdu ? 'اگلا مہینہ' : 'Next month'}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAzan((v) => !v)}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer border whitespace-nowrap ${
                showAzan
                  ? 'bg-[#2563EB] text-white border-[#93C5FD]/50'
                  : 'bg-white/10 text-[#DBEAFE] border-white/15'
              } ${isUrdu ? 'font-urdu' : ''}`}
            >
              {showAzan
                ? isUrdu
                  ? 'اذان / آغاز کے اوقات'
                  : 'Showing Azan / Start'
                : isUrdu
                  ? 'جماعت کے اوقات'
                  : 'Showing Jamaat'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {loading && (
            <div className={`py-12 text-center text-sm text-[#BFDBFE] ${isUrdu ? 'font-urdu' : ''}`}>
              {isUrdu ? 'ماہانہ کیلنڈر لوڈ ہو رہا ہے...' : 'Loading monthly prayer calendar...'}
            </div>
          )}
          {error && <div className="py-10 text-center text-sm text-blue-200">{error}</div>}
          {!loading && !error && (
            <table
              className={`w-full border-collapse text-sm sm:text-base min-w-[740px] ${
                isUrdu ? 'text-right' : 'text-left'
              }`}
            >
              <thead className="sticky top-0 bg-[#0B1F45] text-[#93C5FD] border-b border-white/15">
                <tr className={isUrdu ? 'font-urdu' : ''}>
                  <th className="py-3 px-3">{t.dateCol}</th>
                  <th className="py-3 px-3">{isUrdu ? 'ہجری' : 'Hijri'}</th>
                  <th className="py-3 px-3">{t.fajrCol}</th>
                  <th className="py-3 px-3">{isUrdu ? 'طلوعِ آفتاب' : 'Sunrise'}</th>
                  <th className="py-3 px-3 text-[#E8F5FF] bg-[#1672c8]/35">
                    {isUrdu ? 'ظہر' : 'Zuhr'}
                  </th>
                  <th className="py-3 px-3">{t.asrCol}</th>
                  <th className="py-3 px-3">{isUrdu ? 'مغرب' : 'Maghrib'}</th>
                  <th className="py-3 px-3">{t.ishaCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {days.map((d) => {
                  const isToday = d.dateIso === todayIso;
                  return (
                    <tr
                      key={d.dateIso}
                      className={isToday ? 'bg-[#2563EB]/30 font-semibold' : 'hover:bg-white/5'}
                    >
                      <td className="py-2.5 px-3 text-white font-mono-tabular whitespace-nowrap">
                        {String(d.day).padStart(2, '0')} <span className="text-[#93C5FD]">{d.weekday}</span>
                      </td>
                      <td className="py-2.5 px-3 text-[#BFDBFE]">
                        {d.hijriDay
                          ? isUrdu && d.hijriMonthAr
                            ? `${d.hijriDay} ${d.hijriMonthAr}`
                            : `${d.hijriDay} ${d.hijriMonthEn}`
                          : '-'}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-white whitespace-nowrap" dir="ltr">
                        {showAzan ? d.fajrAzan : d.fajrJamaat}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-[#93C5FD] whitespace-nowrap" dir="ltr">
                        {d.sunrise}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-[#E8F5FF] bg-[#1672c8]/20 whitespace-nowrap" dir="ltr">
                        {showAzan ? d.dhuhrAzan : d.zuhrJamaat}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-white whitespace-nowrap" dir="ltr">
                        {showAzan ? d.asrAzan : d.asrJamaat}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-white whitespace-nowrap" dir="ltr">
                        {showAzan ? d.maghribAzan : d.maghribJamaat}
                      </td>
                      <td className="py-2.5 px-3 font-mono-tabular text-white whitespace-nowrap" dir="ltr">
                        {showAzan ? d.ishaAzan : d.ishaJamaat}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
