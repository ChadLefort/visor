import { LOADING_RING } from '@visor/brand/loading-ring';
import { MASCOT_INKS } from '@visor/brand/mascot-mark';
import { cssVars } from '@visor/shared/appearance/css-vars';
import type { ReactNode } from 'react';

import { keepTime } from './keep-time';

import './assets/loading-ring.css';

const ring = LOADING_RING;

type LoadingRingProps = {
  size?: number;
  label?: string;
  className?: string;
  progress?: number;
  calm?: boolean;
};

const pupilFill = (progress: number | undefined) =>
  progress === undefined || progress >= 1
    ? 'currentColor'
    : 'color-mix(in srgb, currentColor 50%, black)';

type RingLayerProps = { size: number; className?: string; children: ReactNode };

const RingLayer = ({ size, className, children }: RingLayerProps) => (
  <svg
    className={className ? `loading-ring-layer ${className}` : 'loading-ring-layer'}
    viewBox={`0 0 ${size} ${size}`}
    width={size}
    height={size}
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);

export const LoadingRing = ({ size = 16, label, className, progress, calm }: LoadingRingProps) => {
  const middle = size / 2;
  const line = Math.max(ring.minLine, size * ring.lineShare);
  const radius = middle - line / 2;
  const around = 2 * Math.PI * radius;
  const lens = size * ring.lensShare;
  const pupil = size * ring.pupilShare;
  const rim = Math.max(ring.minRim, size * ring.rimShare);
  const arc = progress === undefined ? ring.arc : Math.min(1, Math.max(0, progress));

  return (
    <span
      className={className ? `loading-ring ${className}` : 'loading-ring'}
      data-progress={progress === undefined ? undefined : ''}
      data-calm={calm ? '' : undefined}
      onAnimationStart={keepTime}
      style={{
        width: size,
        height: size,
        ...cssVars({
          '--ring-turn': `${ring.turnMs}ms`,
          '--ring-orbit': `${ring.orbitMs}ms`,
          '--ring-beat': `${ring.beatMs}ms`,
          '--ring-pulse': `${ring.pulseMs}ms`,
          '--ring-pulse-opacity': ring.pulseOpacity,
          '--ring-reach': `${(lens - pupil) * ring.pupilReach}px`,
        }),
      }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <RingLayer size={size}>
        <circle
          cx={middle}
          cy={middle}
          r={radius}
          stroke="currentColor"
          strokeOpacity={ring.trackOpacity}
          strokeWidth={line}
        />
        {size >= ring.lensFrom && (
          <circle
            cx={middle}
            cy={middle}
            r={lens / 2 - rim / 2}
            fill={MASCOT_INKS.void}
            stroke={ring.rim}
            strokeWidth={rim}
          />
        )}
      </RingLayer>
      <RingLayer size={size} className="loading-ring-turn">
        <circle
          className="loading-ring-arc"
          cx={middle}
          cy={middle}
          r={radius}
          stroke="currentColor"
          strokeWidth={line}
          strokeLinecap="round"
          strokeOpacity={arc > 0 ? undefined : 0}
          strokeDasharray={`${around * arc} ${around}`}
          transform={`rotate(-90 ${middle} ${middle})`}
        />
      </RingLayer>
      {size >= ring.lensFrom && (
        <RingLayer size={size} className="loading-ring-orbit">
          <circle
            className="loading-ring-pupil"
            cx={middle}
            cy={middle}
            r={pupil / 2}
            style={{ fill: pupilFill(progress) }}
          />
        </RingLayer>
      )}
    </span>
  );
};
