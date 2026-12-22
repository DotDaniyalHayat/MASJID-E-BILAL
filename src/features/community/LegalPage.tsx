import React from 'react';
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { LEGAL_CONTENT, type LegalDocumentType } from '../../constants/legalContent';
import type { AppRoute, Language } from '../../types/timetable';
import { MosqueEmblem } from '../../components/common/MosqueEmblem';

interface LegalPageProps {
  type: LegalDocumentType;
  language: Language;
  onNavigate: (route: AppRoute) => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({ type, language, onNavigate }) => {
  const isUrdu = language === 'ur';
  const doc = LEGAL_CONTENT[type];
  const otherType: LegalDocumentType = type === 'privacy' ? 'terms' : 'privacy';
  const otherDoc = LEGAL_CONTENT[otherType];
  const sections = isUrdu ? doc.sectionsUr : doc.sectionsEn;

  return (
    <main
      id="main-content"
      className="max-w-4xl mx-auto w-full px-4 sm:px-6 pb-16 space-y-6"
      dir={isUrdu ? 'rtl' : 'ltr'}
    >
      <div className="liquid-glass-surface rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <ArrowLeft className={`w-4 h-4 ${isUrdu ? 'rotate-180' : ''}`} />
            <span>{isUrdu ? 'واپس' : 'Home'}</span>
          </button>
          <div className="flex items-center gap-3 min-w-0">
            <MosqueEmblem className="w-10 h-10 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#93C5FD] truncate">
                Masjid-e-Bilal | Karachi, Pakistan
              </div>
              <h1
                className={`text-xl sm:text-2xl font-bold text-white leading-snug ${
                  isUrdu ? 'font-urdu' : 'font-display'
                }`}
              >
                {isUrdu ? doc.titleUr : doc.titleEn}
              </h1>
            </div>
          </div>
        </div>

        <a
          href={`/${otherType}`}
          onClick={(e) => {
            e.preventDefault();
            onNavigate(otherType);
          }}
          className="min-h-[40px] px-3.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 text-xs sm:text-sm font-medium text-[#DBEAFE] inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          {otherType === 'privacy' ? (
            <ShieldCheck className="w-4 h-4 text-[#93C5FD]" />
          ) : (
            <FileText className="w-4 h-4 text-[#93C5FD]" />
          )}
          <span>{isUrdu ? otherDoc.titleUr : otherDoc.titleEn}</span>
        </a>
      </div>

      <article className="liquid-glass-surface rounded-2xl p-6 sm:p-8 space-y-6">
        <p
          className={`text-sm sm:text-base text-[#DBEAFE] leading-relaxed ${
            isUrdu ? 'font-urdu' : ''
          }`}
        >
          {isUrdu ? doc.bodyUr : doc.bodyEn}
        </p>

        <div className="divide-y divide-white/12">
          {sections.map((section) => (
            <section key={section.heading} className="py-5 first:pt-2 last:pb-0 space-y-2">
              <h2
                className={`text-base sm:text-lg font-semibold text-[#93C5FD] ${
                  isUrdu ? 'font-urdu' : 'font-display'
                }`}
              >
                {section.heading}
              </h2>
              <p
                className={`text-sm sm:text-base text-[#E2ECFF]/95 leading-relaxed ${
                  isUrdu ? 'font-urdu' : ''
                }`}
              >
                {section.text}
              </p>
            </section>
          ))}
        </div>

        <div className="pt-4 border-t border-white/12 flex flex-wrap items-center justify-between gap-3 text-xs text-[#BFDBFE]">
          <span>
            {isUrdu
              ? 'مسجدِ بلال کی آفیشل ویب سائٹ'
              : 'Official Masjid-e-Bilal Prayer Timetable Platform'}
          </span>
          <a
            href="/community"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('community');
            }}
            className="text-[#93C5FD] hover:underline font-medium"
          >
            {isUrdu ? 'مسجد انتظامیہ سے رابطہ کریں' : 'Contact Mosque Administration'}
          </a>
        </div>
      </article>
    </main>
  );
};
