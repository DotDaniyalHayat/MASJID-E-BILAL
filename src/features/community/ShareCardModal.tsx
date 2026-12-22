import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share2, X, MessageCircle } from 'lucide-react';
import { APP_CONFIG } from '../../config/app-config';
import type { Language } from '../../types/timetable';

export interface ShareCardPayload {
  kind: 'ayat' | 'hadith' | 'dua' | 'jumuah' | 'eid' | 'ramadan' | 'announcement';
  titleEn: string;
  titleUr?: string;
  arabic?: string;
  textEn?: string;
  textUr?: string;
  reference?: string;
}

interface ShareCardModalProps {
  card: ShareCardPayload | null;
  language: Language;
  onClose: () => void;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({ card, language, onClose }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState('');
  const isUrdu = language === 'ur';

  useEffect(() => {
    if (!card || !canvasRef.current) return;
    let cancelled = false;

    const render = async () => {
      try {
        await document.fonts.ready;
      } catch {
        // ignore
      }
      if (cancelled || !canvasRef.current) return;

      const canvas = canvasRef.current;
      const W = 1080;
      const H = 1350;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Royal Blue Liquid Glass background
      const bg = ctx.createRadialGradient(W / 2, 180, 60, W / 2, H / 2, 950);
      bg.addColorStop(0, '#1746B5');
      bg.addColorStop(0.55, '#0B1F45');
      bg.addColorStop(1, '#040E22');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle architectural glass frame
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(48, 48, W - 96, H - 96, 40);
      ctx.stroke();

      // Inner sheen card
      const cardGrad = ctx.createLinearGradient(80, 120, W - 80, H - 120);
      cardGrad.addColorStop(0, 'rgba(37, 99, 235, 0.16)');
      cardGrad.addColorStop(1, 'rgba(16, 58, 140, 0.08)');
      ctx.fillStyle = cardGrad;
      ctx.beginPath();
      ctx.roundRect(80, 96, W - 160, H - 192, 32);
      ctx.fill();

      // Try to draw transparent Masjid-e-Bilal logo
      try {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise<void>((resolve) => {
          let triedFallback = false;
          img.onload = () => resolve();
          img.onerror = () => {
            if (!triedFallback) {
              triedFallback = true;
              img.src = '/assets/logo-mark.webp?v=20261219b';
            } else {
              resolve();
            }
          };
          img.src = '/assets/logo-mark.png?v=20261219';
        });
        if (img.naturalWidth > 0 && !cancelled) {
          const targetH = 108;
          const targetW = (img.naturalWidth / img.naturalHeight) * targetH;
          ctx.drawImage(img, (W - targetW) / 2, 126, targetW, targetH);
        }
      } catch {
        // continue without logo if blocked
      }

      if (cancelled) return;

      // Brand header
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 25px "Cinzel", Georgia, serif';
      ctx.fillText('MASJID-E-BILAL', W / 2, 270);

      ctx.fillStyle = '#93C5FD';
      ctx.font = '600 22px "DM Sans", sans-serif';
      const badgeLabel = card.titleEn.toUpperCase();
      ctx.fillText(badgeLabel, W / 2, 326);

      let y = 415;

      // Arabic content with official QPC Hafs
      if (card.arabic) {
        ctx.direction = 'rtl';
        ctx.fillStyle = '#F8FBFF';
        ctx.font = '400 54px "QPC Hafs", "Noto Naskh Arabic", serif';
        const arLines = wrapLines(ctx, card.arabic, W - 240, 5);
        for (const ln of arLines) {
          ctx.fillText(ln, W / 2, y);
          y += 96;
        }
        ctx.direction = 'ltr';
        y += 24;
      }

      // Subtle divider
      ctx.strokeStyle = 'rgba(147, 197, 253, 0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2 - 120, y);
      ctx.lineTo(W / 2 + 120, y);
      ctx.stroke();
      y += 58;

      // English translation/body
      if (card.textEn) {
        ctx.direction = 'ltr';
        ctx.fillStyle = '#DBEAFE';
        ctx.font = '500 31px "DM Sans", system-ui, sans-serif';
        const enLines = wrapLines(ctx, card.textEn, W - 240, 6);
        for (const ln of enLines) {
          ctx.fillText(ln, W / 2, y);
          y += 48;
        }
        y += 30;
      }

      // Urdu translation/body
      if (card.textUr) {
        ctx.direction = 'rtl';
        ctx.fillStyle = '#93C5FD';
        ctx.font = '400 30px "Noto Nastaliq Urdu", "Noto Naskh Arabic", serif';
        const urLines = wrapLines(ctx, card.textUr, W - 240, 4);
        for (const ln of urLines) {
          ctx.fillText(ln, W / 2, y);
          y += 72;
        }
        ctx.direction = 'ltr';
        y += 20;
      }

      // Reference & Footer
      if (card.reference) {
        ctx.fillStyle = '#60A5FA';
        ctx.font = '600 24px "DM Sans", sans-serif';
        ctx.fillText(card.reference, W / 2, H - 186);
      }
      ctx.fillStyle = 'rgba(191, 219, 254, 0.65)';
      ctx.font = '500 20px "DM Sans", sans-serif';
      ctx.fillText('masjidebilal.vercel.app', W / 2, H - 134);
    };

    render();
    return () => {
      cancelled = true;
    };
  }, [card]);

  if (!card) return null;

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `masjid-e-bilal-${card.kind}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setStatus(isUrdu ? 'کارڈ ڈاؤن لوڈ ہو گیا۔' : 'Image downloaded.');
  };

  const handleNativeShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const summaryText = [
      `${APP_CONFIG.nameEn} | ${card.titleEn}`,
      card.arabic,
      card.textEn,
      card.textUr,
      card.reference,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob && navigator.canShare) {
        const file = new File([blob], `masjid-e-bilal-${card.kind}.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ title: card.titleEn, text: summaryText, files: [file] });
          return;
        }
      }
      if (navigator.share) {
        await navigator.share({ title: card.titleEn, text: summaryText });
        return;
      }
    } catch {
      // user cancelled or unsupported
    }
    try {
      await navigator.clipboard.writeText(summaryText);
      setStatus(isUrdu ? 'متن کاپی ہو گیا۔' : 'Text copied to clipboard.');
    } catch {
      handleDownload();
    }
  };

  const whatsappText = [
    `*${APP_CONFIG.nameEn} | ${card.titleEn}*`,
    card.arabic,
    card.textEn,
    card.textUr,
    card.reference ? `(${card.reference})` : '',
    `${APP_CONFIG.productionUrl}/`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;

  const modalNode = (
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Share Islamic Card"
      onClick={onClose}
    >
      <div
        className="ios-glass w-full max-w-lg rounded-3xl p-4 sm:p-5 space-y-4 max-h-[92dvh] overflow-y-auto"
        dir={isUrdu ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className={`text-lg font-bold text-white ${isUrdu ? 'font-urdu' : 'font-display'}`}>
            {isUrdu ? 'شیئر کارڈ بنائیں' : 'Shareable Islamic Card'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={isUrdu ? 'بند کریں' : 'Close'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-2xl overflow-hidden border border-white/15 bg-[#040E22] aspect-[4/5] flex items-center justify-center">
          <canvas ref={canvasRef} className="w-full h-full object-contain" />
        </div>

        {status && <p className="text-xs text-center text-[#93C5FD]">{status}</p>}

        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={handleDownload}
            className={`min-h-[44px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              isUrdu ? 'font-urdu' : ''
            }`}
          >
            <Download className="w-4 h-4" />
            <span>{isUrdu ? 'ڈاؤن لوڈ' : 'Download'}</span>
          </button>
          <button
            type="button"
            onClick={handleNativeShare}
            className={`min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              isUrdu ? 'font-urdu' : ''
            }`}
          >
            <Share2 className="w-4 h-4" />
            <span>{isUrdu ? 'شیئر' : 'Share'}</span>
          </button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] rounded-xl bg-[#103A8C] hover:bg-[#1746B5] border border-[#60A5FA]/40 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
