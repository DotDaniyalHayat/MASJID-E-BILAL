import React from 'react';
import { SunSpotLayer, type AtmospherePhase } from '../atmosphere';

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
    topFlex: string;
    bottomFlex: string;
    dividerWrap: string;
  }
> = {
  tv: {
    outer: 'rounded-[28px] px-2.5 sm:px-3 pt-10 sm:pt-12 pb-3 sm:pb-3.5 gap-2.5',
    box: 'rounded-[20px] px-3 sm:px-3.5 py-4 sm:py-5 flex flex-col items-center justify-center text-center',
    topFlex: 'flex-1 min-h-0',
    bottomFlex: 'flex-1 min-h-0',
    dividerWrap: 'px-1',
  },
  desktop: {
    outer: 'rounded-[28px] px-2.5 pt-11 pb-3 gap-2.5',
    box: 'rounded-[20px] px-2.5 py-4 flex flex-col items-center justify-center text-center',
    topFlex: 'flex-1 min-h-[116px]',
    bottomFlex: 'flex-1 min-h-[112px]',
    dividerWrap: 'px-1',
  },
  'mobile-grid': {
    outer: 'rounded-[28px] px-2.5 pt-9 pb-2.5 gap-2',
    box: 'rounded-2xl px-2 py-3 flex flex-col items-center justify-center text-center',
    topFlex: 'flex-1 min-h-[88px]',
    bottomFlex: 'flex-1 min-h-[86px]',
    dividerWrap: 'px-0.5',
  },
  'mobile-featured': {
    outer: 'rounded-[28px] px-3 pt-10 pb-3.5 gap-2.5',
    box: 'rounded-[20px] px-4 py-4 flex flex-col items-center justify-center text-center',
    topFlex: 'w-full',
    bottomFlex: 'w-full',
    dividerWrap: 'px-1',
  },
};

/**
 * Unified Two-Box Dark Frosted Prayer Card.
 * - Outer container showcases the prayer's signature atmospheric sky background
 *   (including the Full-Bright Sun-Spot layer on Zuhr & Jumu'ah).
 * - Inner stack holds EXACTLY 2 dark translucent frosted-glass sub-panels
 *   separated by a thin, subtle horizontal divider line for maximum WCAG contrast.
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
      className={`prayer-card-atm prayer-card-atm--${atmosphereKey} ${s.outer} flex flex-col items-stretch justify-between border transition-colors ${borderClassName} ${className}`.trim()}
    >
      {shouldRenderSunSpot && <SunSpotLayer variant="card" tone={sunTone} />}

      {/* TOP DARK FROSTED BOX: Prayer Name Panel */}
      <div className={`prayer-frosted-box ${s.box} ${s.topFlex}`}>{topContent}</div>

      {/* Subtle Horizontal Divider */}
      <div className={s.dividerWrap} aria-hidden="true">
        <div className="prayer-frosted-divider" />
      </div>

      {/* BOTTOM DARK FROSTED BOX: Jamaat Time Panel */}
      <div className={`prayer-frosted-box ${s.box} ${s.bottomFlex}`}>{bottomContent}</div>
    </div>
  );
};
