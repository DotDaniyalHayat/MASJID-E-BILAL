import React from 'react';
import { SunSpotLayer, type AtmospherePhase } from '../../atmosphere';

export type PrayerCardSize = 'tv' | 'desktop' | 'mobile-grid' | 'mobile-featured';

export interface PrayerCardProps {
  /** Atmospheric sky background key */
  atmosphereKey: AtmospherePhase;
  /** Optional override to explicitly render or suppress SunSpotLayer inside the card */
  showSunSpot?: boolean;
  /** Visual size preset ensuring razor-sharp symmetry across rows */
  size?: PrayerCardSize;
  /** Optional border/ring highlight state */
  borderClassName?: string;
  /** Extra wrapper classes */
  className?: string;
  /** TOP dark frosted sub-panel contents (e.g., Arabic + English prayer name) */
  topContent: React.ReactNode;
  /** BOTTOM dark frosted sub-panel contents (e.g., Jamaat label + single-line time + caption) */
  bottomContent: React.ReactNode;
}

const SIZE_STYLES: Record<
  PrayerCardSize,
  {
    outer: string;
    box: string;
  }
> = {
  tv: {
    outer: 'rounded-[30px] 2xl:rounded-[34px] p-2.5 sm:p-3 2xl:p-3.5',
    box: 'rounded-[20px] flex-1 min-h-[240px] px-4 sm:px-5 py-6 sm:py-7 flex flex-col items-center justify-center text-center gap-4 sm:gap-5',
  },
  desktop: {
    outer: 'rounded-[30px] p-2.5',
    box: 'rounded-[20px] flex-1 min-h-[304px] xl:min-h-[326px] px-4 py-7 flex flex-col items-center justify-center text-center gap-5',
  },
  'mobile-grid': {
    outer: 'rounded-[28px] p-2',
    box: 'rounded-[20px] flex-1 min-h-[228px] px-3 py-4 flex flex-col items-center justify-center text-center gap-3.5',
  },
  'mobile-featured': {
    outer: 'rounded-[30px] p-2.5',
    box: 'rounded-[20px] flex-1 min-h-[256px] px-5 py-6 flex flex-col items-center justify-center text-center gap-4',
  },
};

/**
 * Unified Single-Stack Liquid Glass Prayer Card.
 * - Outer frame renders the prayer's live atmospheric sky background
 *   (including the luminous Sun-Spot layer on Zuhr & Jumu'ah) cleanly exposed around
 *   a thin, uniform 8px–12px perimeter margin.
 * - Inner stack forms ONE unified translucent frosted-glass container (zero divider)
 *   vertically centering all prayer identity and Jamaat timing details.
 */
export const PrayerCard: React.FC<PrayerCardProps> = ({
  atmosphereKey,
  showSunSpot,
  size = 'desktop',
  borderClassName = 'border-white/22',
  className = '',
  topContent,
  bottomContent,
}) => {
  const s = SIZE_STYLES[size];
  const shouldRenderSunSpot =
    typeof showSunSpot === 'boolean'
      ? showSunSpot
      : atmosphereKey === 'zuhr' || atmosphereKey === 'jumuah';
  const sunTone = atmosphereKey === 'jumuah' ? 'jumuah' : 'zuhr';

  return (
    <div
      className={`prayer-card-atm prayer-card-atm--${atmosphereKey} ${s.outer} flex flex-col items-stretch justify-stretch border transition-colors ${borderClassName} ${className}`.trim()}
    >
      {shouldRenderSunSpot && <SunSpotLayer variant="card" tone={sunTone} />}

      {/* UNIFIED FULL-COVERAGE SINGLE-STACK LIQUID GLASS PANEL */}
      <div className={`prayer-frosted-box ${s.box}`}>
        <div className="w-full flex flex-col items-center justify-center">{topContent}</div>
        <div className="w-full flex flex-col items-center justify-center">{bottomContent}</div>
      </div>
    </div>
  );
};
