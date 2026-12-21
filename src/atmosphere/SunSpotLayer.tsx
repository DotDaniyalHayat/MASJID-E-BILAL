import React from 'react';

export interface SunSpotLayerProps {
  /** 'sky' for full-viewport background; 'card' for framed Zuhr/Jumu'ah prayer cards & panels */
  variant?: 'sky' | 'card';
  /** 'zuhr' for pure luminous azure/gold zenith; 'jumuah' for radiant midday with champagne-gold warmth */
  tone?: 'zuhr' | 'jumuah';
  className?: string;
}

/**
 * Portable Full-Bright Solar Disc / Sun-Spot Layer.
 * Pure GPU-composited CSS layers (zero canvas loops, zero requestAnimationFrame, zero memory leaks).
 * Renders:
 *  - Bright inner solar core & crisp luminous solar disc near upper-center zenith
 *  - Soft golden-white corona halo
 *  - Clean, low-opacity volumetric radial sunbeams fanning downward
 *  - Airy sunlit cloud wisps (full-viewport sky variant)
 */
export const SunSpotLayer: React.FC<SunSpotLayerProps> = React.memo(
  ({ variant = 'sky', tone = 'zuhr', className = '' }) => {
    if (variant === 'card') {
      return (
        <div
          className={`atm-card-sunspot atm-card-sunspot--${tone} ${className}`.trim()}
          aria-hidden="true"
        >
          <div className="atm-card-sun-beams" />
          <div className="atm-card-sun-corona" />
          <div className="atm-card-sun-disc" />
          <div className="atm-card-sun-wisps" />
          <div className="atm-card-sun-scrim" />
        </div>
      );
    }

    return (
      <div
        className={`atm-sky-sunspot atm-sky-sunspot--${tone} ${className}`.trim()}
        aria-hidden="true"
      >
        <div className="atm-sun-clouds" />
        <div className="atm-sun-beams" />
        <div className="atm-sun-corona" />
        <div className="atm-sun-disc" />
      </div>
    );
  },
);

SunSpotLayer.displayName = 'SunSpotLayer';
