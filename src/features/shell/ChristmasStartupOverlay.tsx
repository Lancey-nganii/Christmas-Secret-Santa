import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { HollyEmblem } from '../../ui/icons/HollyEmblem';

export const STARTUP_ANIMATION_STORAGE_KEY = 'macorol-wishlist-startup-seen';

interface FlakeSpec {
  readonly id: number;
  readonly kind: 'flake' | 'star';
  readonly left: string;
  readonly size: number;
  readonly delay: string;
  readonly duration: string;
  readonly drift: string;
  readonly opacity: number;
  readonly tone: 'frost' | 'cranberry' | 'pine';
}

const SNOW_SPECS: readonly FlakeSpec[] = [
  { id: 1, kind: 'flake', left: '7%', size: 17, delay: '-260ms', duration: '1850ms', drift: '14px', opacity: 0.72, tone: 'frost' },
  { id: 2, kind: 'star', left: '15%', size: 13, delay: '-80ms', duration: '1700ms', drift: '-10px', opacity: 0.85, tone: 'cranberry' },
  { id: 3, kind: 'flake', left: '24%', size: 15, delay: '-620ms', duration: '2050ms', drift: '18px', opacity: 0.68, tone: 'frost' },
  { id: 4, kind: 'star', left: '33%', size: 14, delay: '-140ms', duration: '1750ms', drift: '-14px', opacity: 0.82, tone: 'pine' },
  { id: 5, kind: 'flake', left: '42%', size: 18, delay: '-480ms', duration: '1950ms', drift: '10px', opacity: 0.76, tone: 'frost' },
  { id: 6, kind: 'star', left: '54%', size: 13, delay: '-40ms', duration: '1650ms', drift: '16px', opacity: 0.85, tone: 'cranberry' },
  { id: 7, kind: 'flake', left: '63%', size: 16, delay: '-760ms', duration: '2000ms', drift: '-16px', opacity: 0.72, tone: 'frost' },
  { id: 8, kind: 'star', left: '73%', size: 14, delay: '-200ms', duration: '1800ms', drift: '12px', opacity: 0.82, tone: 'pine' },
  { id: 9, kind: 'flake', left: '83%', size: 15, delay: '-360ms', duration: '1900ms', drift: '-12px', opacity: 0.7, tone: 'frost' },
  { id: 10, kind: 'star', left: '92%', size: 12, delay: '-540ms', duration: '1700ms', drift: '-18px', opacity: 0.84, tone: 'cranberry' },
  { id: 11, kind: 'flake', left: '19%', size: 15, delay: '60ms', duration: '1850ms', drift: '12px', opacity: 0.68, tone: 'frost' },
  { id: 12, kind: 'flake', left: '50%', size: 14, delay: '-880ms', duration: '1950ms', drift: '-10px', opacity: 0.72, tone: 'frost' },
  { id: 13, kind: 'star', left: '68%', size: 12, delay: '-110ms', duration: '1750ms', drift: '14px', opacity: 0.8, tone: 'cranberry' },
  { id: 14, kind: 'flake', left: '87%', size: 17, delay: '-180ms', duration: '1900ms', drift: '-14px', opacity: 0.72, tone: 'frost' },
];

interface ChristmasStartupOverlayProps {
  enabled: boolean;
  forceShow?: boolean;
  durationMs?: number;
  exitDurationMs?: number;
  onComplete?: () => void;
}

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function shouldShowOnMount(enabled: boolean, forceShow: boolean): boolean {
  if (forceShow) return true;
  if (!enabled || typeof window === 'undefined') return false;
  try {
    if (window.sessionStorage.getItem(STARTUP_ANIMATION_STORAGE_KEY) === '1') {
      return false;
    }
    window.sessionStorage.setItem(STARTUP_ANIMATION_STORAGE_KEY, '1');
    return true;
  } catch {
    return true;
  }
}

export function ChristmasStartupOverlay({
  enabled,
  forceShow = false,
  durationMs = 1750,
  exitDurationMs = 360,
  onComplete,
}: ChristmasStartupOverlayProps) {
  const initialVisible = useMemo(() => shouldShowOnMount(enabled, forceShow), [enabled, forceShow]);
  const [phase, setPhase] = useState<'visible' | 'exiting' | 'done'>(
    initialVisible ? 'visible' : 'done'
  );
  const exitTimerRef = useRef<number | null>(null);
  const reducedMotion = useMemo(() => getPrefersReducedMotion(), []);

  const beginExit = useCallback(() => {
    setPhase((prev) => (prev === 'visible' ? 'exiting' : prev));
  }, []);

  useEffect(() => {
    if (phase !== 'visible') return undefined;

    const holdMs = reducedMotion ? Math.min(durationMs, 450) : durationMs;
    const holdTimer = window.setTimeout(() => {
      beginExit();
    }, holdMs);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        beginExit();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(holdTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [phase, durationMs, reducedMotion, beginExit]);

  useEffect(() => {
    if (phase !== 'exiting') return undefined;

    const fadeMs = reducedMotion ? Math.min(exitDurationMs, 200) : exitDurationMs;
    exitTimerRef.current = window.setTimeout(() => {
      setPhase('done');
      onComplete?.();
    }, fadeMs);

    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, [phase, exitDurationMs, reducedMotion, onComplete]);

  if (phase === 'done') {
    return null;
  }

  return (
    <div
      className={`christmas-splash ${phase === 'exiting' ? 'christmas-splash--exiting' : ''}`.trim()}
      role="status"
      aria-live="polite"
      aria-label="Family Christmas Wishlist starting up"
    >
      <button
        type="button"
        className="christmas-splash-dismiss-surface"
        aria-label="Skip startup animation"
        onClick={beginExit}
      />

      <div className="christmas-splash-snow" aria-hidden="true">
        {SNOW_SPECS.map((spec) => {
          const strokeColor =
            spec.tone === 'cranberry'
              ? '#C73213'
              : spec.tone === 'pine'
                ? '#008042'
                : '#C79362';
          return (
            <span
              key={spec.id}
              className="christmas-flake"
              style={
                {
                  left: spec.left,
                  '--flake-delay': spec.delay,
                  '--flake-duration': spec.duration,
                  '--flake-drift': spec.drift,
                  '--flake-opacity': String(spec.opacity),
                } as CSSProperties
              }
            >
              {spec.kind === 'flake' ? (
                <svg
                  width={spec.size}
                  height={spec.size}
                  viewBox="0 0 24 24"
                  fill="none"
                >
                  <path
                    d="M12 2V22M2 12H22M4.9 4.9L19.1 19.1M19.1 4.9L4.9 19.1"
                    stroke={strokeColor}
                    strokeWidth="1.9"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <svg
                  width={spec.size}
                  height={spec.size}
                  viewBox="0 0 24 24"
                  fill={strokeColor}
                >
                  <path d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8Z" />
                </svg>
              )}
            </span>
          );
        })}
      </div>

      <div className="christmas-splash-content">
        <div className="christmas-splash-seal">
          <svg
            className="christmas-wreath-svg"
            width="138"
            height="138"
            viewBox="0 0 138 138"
            fill="none"
            aria-hidden="true"
          >
            <circle
              className="christmas-wreath-ring"
              cx="69"
              cy="69"
              r="58"
              stroke="#008042"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="365"
            />
            <circle
              className="christmas-wreath-dots"
              cx="69"
              cy="69"
              r="63.66"
              stroke="#C73213"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray="1 19"
            />
          </svg>
          <div className="christmas-splash-emblem">
            <HollyEmblem size={84} backdrop="peach" />
          </div>
          <svg
            className="christmas-glint christmas-glint--tr"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="#C73213"
            aria-hidden="true"
          >
            <path d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8Z" />
          </svg>
          <svg
            className="christmas-glint christmas-glint--bl"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="#008042"
            aria-hidden="true"
          >
            <path d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8Z" />
          </svg>
        </div>

        <p className="christmas-splash-title">Family Christmas Wishlist</p>
        <p className="christmas-splash-caption">Unwrapping your family&rsquo;s wishes&hellip;</p>
        <span className="christmas-splash-hint" aria-hidden="true">
          Tap anywhere to continue
        </span>
      </div>
    </div>
  );
}
