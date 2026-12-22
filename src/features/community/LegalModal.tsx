import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { LEGAL_CONTENT, type LegalDocumentType } from '../../constants/legalContent';
import type { Language } from '../../types/timetable';

interface LegalModalProps {
  type: LegalDocumentType | null;
  onClose: () => void;
  language: Language;
}

export const LegalModal: React.FC<LegalModalProps> = ({ type, onClose, language }) => {
  useEffect(() => {
    if (!type) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [type, onClose]);

  if (!type) return null;

  const isUrdu = language === 'ur';
  const content = LEGAL_CONTENT[type];
  const sections = isUrdu ? content.sectionsUr : content.sectionsEn;

  const modalNode = (
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-[#040E22]/75 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#0B1F45] text-[#F7F5EE] p-6 border border-[#93C5FD]/40 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
        dir={isUrdu ? 'rtl' : 'ltr'}
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#60A5FA]/20">
          <h3
            id="legal-modal-title"
            className={`font-display text-xl font-bold text-[#60A5FA] ${
              isUrdu ? 'font-urdu' : ''
            }`}
          >
            {isUrdu ? content.titleUr : content.titleEn}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={isUrdu ? 'بند کریں' : 'Close'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#DBEAFE] hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div
          className={`text-sm text-[#DBEAFE] leading-relaxed max-h-[60dvh] overflow-y-auto pr-1 space-y-3 ${
            isUrdu ? 'font-urdu' : ''
          }`}
        >
          <p>{isUrdu ? content.bodyUr : content.bodyEn}</p>
          {sections.map((section) => (
            <div key={section.heading} className="space-y-1">
              <div className="font-semibold text-[#93C5FD]">{section.heading}</div>
              <p className="text-[#E2ECFF]/90">{section.text}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className={`w-full min-h-[44px] rounded-xl bg-[#93C5FD] text-[#071A3D] text-sm font-semibold cursor-pointer hover:bg-[#60A5FA] transition-colors ${
            isUrdu ? 'font-urdu' : ''
          }`}
        >
          {isUrdu ? 'بند کریں' : 'Close'}
        </button>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
