import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  ATMOSPHERE_PHASES,
  applyAtmosphereTokensToRoot,
  resolveAtmospherePhase,
  type AtmospherePhase,
  type AtmosphereResolution,
  type AtmosphereScheduleInput,
} from './phases';
import { SunSpotLayer } from './SunSpotLayer';

const AtmosphereContext = createContext<AtmosphereResolution | null>(null);

export interface UseAtmosphereEngineOptions {
  schedule?: AtmosphereScheduleInput | null;
  timezone?: string;
  enabled?: boolean;
  /** Refresh cadence in ms (default 30_000 — zero requestAnimationFrame loops) */
  intervalMs?: number;
}

/**
 * Portable real-time atmospheric engine hook.
 * Immediately computes the exact live phase on cold start (never defaults to Fajr),
 * keeps `:root` tokens synchronized, and cleans up cleanly on unmount.
 */
export function useAtmosphereEngine({
  schedule,
  timezone = 'Asia/Karachi',
  enabled = true,
  intervalMs = 30_000,
}: UseAtmosphereEngineOptions): AtmosphereResolution {
  const [resolution, setResolution] = useState<AtmosphereResolution>(() =>
    resolveAtmospherePhase(schedule, { timezone }),
  );

  useEffect(() => {
    const sync = () => {
      const next = resolveAtmospherePhase(schedule, { timezone });
      setResolution((prev) =>
        prev.phase === next.phase &&
        prev.isOverride === next.isOverride &&
        prev.isFriday === next.isFriday &&
        prev.timezone === next.timezone
          ? prev
          : next,
      );
      if (enabled) {
        applyAtmosphereTokensToRoot(next);
      }
    };

    sync();

    const intervalId = window.setInterval(sync, intervalMs);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sync();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [schedule, timezone, enabled, intervalMs]);

  return resolution;
}

export interface AtmosphereSkyProps {
  phase: AtmospherePhase;
  reduceMotion?: boolean;
}

/**
 * Full-viewport GPU-composited Atmospheric Sky canvas.
 * All 7 layers stay mounted and crossfade purely via `opacity` (4s ease-in-out).
 */
export const AtmosphereSky: React.FC<AtmosphereSkyProps> = React.memo(
  ({ phase, reduceMotion = false }) => {
    return (
      <div
        className={`atm-sky-root ${reduceMotion ? 'atm-sky-reduced' : ''}`}
        aria-hidden="true"
        data-phase={phase}
      >
        {ATMOSPHERE_PHASES.map((layerPhase) => {
          const active = layerPhase === phase;
          return (
            <div
              key={layerPhase}
              className={`atm-sky-layer atm-sky-${layerPhase} ${active ? 'is-active' : ''}`}
            >
              {(layerPhase === 'zuhr' || layerPhase === 'jumuah') && (
                <SunSpotLayer variant="sky" tone={layerPhase} />
              )}
              {layerPhase === 'sunrise' && <div className="atm-sunrise-glow" />}
              {layerPhase === 'asr' && <div className="atm-asr-glow" />}
              {layerPhase === 'maghrib' && <div className="atm-maghrib-clouds" />}
              {layerPhase === 'fajr' && <div className="atm-fajr-haze" />}
              {layerPhase === 'isha' && (
                <>
                  <div className="atm-isha-stars" />
                  <div className="atm-isha-moon-glow" />
                </>
              )}
            </div>
          );
        })}
        <div className="atm-sky-scrim" />
      </div>
    );
  },
);

AtmosphereSky.displayName = 'AtmosphereSky';

export interface AtmosphereProviderProps {
  schedule?: AtmosphereScheduleInput | null;
  timezone?: string;
  enabled?: boolean;
  reduceMotion?: boolean;
  renderSky?: boolean;
  children: React.ReactNode;
}

/**
 * Drop-in React/Next.js provider for portable multi-site atmospheric theming.
 */
export const AtmosphereProvider: React.FC<AtmosphereProviderProps> = ({
  schedule,
  timezone = 'Asia/Karachi',
  enabled = true,
  reduceMotion = false,
  renderSky = true,
  children,
}) => {
  const resolution = useAtmosphereEngine({ schedule, timezone, enabled });

  return (
    <AtmosphereContext.Provider value={resolution}>
      {enabled && renderSky && (
        <AtmosphereSky phase={resolution.phase} reduceMotion={reduceMotion} />
      )}
      {children}
    </AtmosphereContext.Provider>
  );
};

export function useAtmosphere(): AtmosphereResolution | null {
  return useContext(AtmosphereContext);
}
