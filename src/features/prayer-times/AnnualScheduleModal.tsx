import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { AnnualScheduleRow, Language } from '../../types/timetable';
import { PDF_ANNUAL_SCHEDULE } from '../../utils/annualScheduleData';
import { COPY, MONTH_NAMES_EN, MONTH_NAMES_UR } from '../../utils/i18n';
import { formatTime24To12Client } from '../../utils/karachiClock';

interface AnnualScheduleModalProps {
  open: boolean;
  onClose: () => void;
  language: Language;
}

export const AnnualScheduleModal: React.FC<AnnualScheduleModalProps> = ({
  open,
  onClose,
  language,
}) => {
  const [rows, setRows] = useState<AnnualScheduleRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const t = COPY[language];
  const isUrdu = language === 'ur';

  useEffect(() => {
    if (!open) return;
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
    fetch('/api/schedule/annual', { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load annual schedule');
        return res.json();
      })
      .then((data) => {
        if (!cancelled) {
          setRows(data.rows || []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRows(
            PDF_ANNUAL_SCHEDULE.map((row, index) => ({
              id: index + 1,
              ...row,
              is_default_pdf: 1,
            })),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  const formatChangeDate = (month: number, day: number) => {
    const mName = isUrdu ? MONTH_NAMES_UR[month - 1] : MONTH_NAMES_EN[month - 1];
    return `${String(day).padStart(2, '0')} ${mName}`;
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center bg-[#040E22]/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="annual-schedule-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-3xl max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[#F8FBFF] border border-[#1746B5]/15 shadow-2xl overflow-hidden"
        dir={isUrdu ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 bg-[#1746B5] text-[#F8FBFF]">
          <h2
            id="annual-schedule-title"
            className={`text-lg sm:text-xl font-semibold ${isUrdu ? 'font-urdu' : 'font-display tracking-wide'}`}
          >
            {t.annualScheduleTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#DBEAFE] hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          className={`px-5 py-3 bg-[#DBEAFE] border-b border-[#1746B5]/10 text-xs sm:text-sm text-[#0B1F45]/80 ${
            isUrdu ? 'font-urdu text-right' : ''
          }`}
        >
          {t.zuhrNotice}
        </div>

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-3">
          {loading && (
            <div className={`py-12 text-center text-sm text-[#0B1F45]/60 ${isUrdu ? 'font-urdu' : ''}`}>
              {isUrdu ? 'سالانہ شیڈول لوڈ ہو رہا ہے...' : 'Loading schedule...'}
            </div>
          )}
          {error && (
            <div className="py-8 text-center text-sm text-red-700">{error}</div>
          )}
          {!loading && !error && (
            <table className={`w-full border-collapse ${isUrdu ? 'text-right' : 'text-left'}`}>
              <thead className="sticky top-0 bg-[#F8FBFF] border-b border-[#1746B5]/15">
                <tr className={`text-xs font-semibold text-[#1746B5]/80 ${isUrdu ? 'font-urdu' : ''}`}>
                  <th className="py-3 px-2">{t.dateCol}</th>
                  <th className="py-3 px-2">{t.fajrCol}</th>
                  <th className="py-3 px-2">{t.asrCol}</th>
                  <th className="py-3 px-2">{t.ishaCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1746B5]/8 text-sm sm:text-base">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#DBEAFE]/60 transition-colors">
                    <td className={`py-3 px-3 font-medium text-[#0B1F45] tabular-nums ${isUrdu ? 'font-urdu' : ''}`}>
                      {formatChangeDate(row.month, row.day)}
                    </td>
                    <td className="py-3 px-3 font-mono-tabular text-sm sm:text-base text-[#1746B5] whitespace-nowrap" dir="ltr">
                      {row.fajr ? formatTime24To12Client(row.fajr) : '-'}
                    </td>
                    <td className="py-3 px-3 font-mono-tabular text-sm sm:text-base text-[#1746B5] whitespace-nowrap" dir="ltr">
                      {row.asr ? formatTime24To12Client(row.asr) : '-'}
                    </td>
                    <td className="py-3 px-3 font-mono-tabular text-sm sm:text-base text-[#1746B5] whitespace-nowrap" dir="ltr">
                      {row.isha ? formatTime24To12Client(row.isha) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
