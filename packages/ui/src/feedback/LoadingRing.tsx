import { LOADING_RING } from '@visor/brand/loading-ring';
import { toneColor } from '@visor/brand/mascot';
import { MASCOT_STEEL } from '@visor/brand/mascot-mark';
import { cssVars } from '@visor/shared/appearance/css-vars';

import './assets/loading-ring.css';

const ring = LOADING_RING;

type LoadingRingProps = {
  size?: number;
  label?: string;
  className?: string;
  progress?: number;
};

const pupilFill = (progress: number | undefined) =>
  toneColor(progress === undefined || progress >= 1 ? 'glow' : 'glowdim', 'currentColor');

export const LoadingRing = ({ size = 16, label, className, progress }: LoadingRingProps) => {
  const middle = size / 2;
  const line = Math.max(ring.minLine, size * ring.lineShare);
  const radius = middle - line / 2;
  const around = 2 * Math.PI * radius;
  const lens = size * ring.lensShare;
  const pupil = size * ring.pupilShare;
  const rim = Math.max(ring.minRim, size * ring.rimShare);
  const arc = progress === undefined ? ring.arc : Math.min(1, Math.max(0, progress));

  return (
    <svg
      className={className ? `loading-ring ${className}` : 'loading-ring'}
      data-progress={progress === undefined ? undefined : ''}
      style={cssVars({
        '--ring-turn': `${ring.turnMs}ms`,
        '--ring-orbit': `${ring.orbitMs}ms`,
        '--ring-pulse': `${ring.pulseMs}ms`,
        '--ring-pulse-opacity': ring.pulseOpacity,
        '--ring-reach': `${(lens - pupil) * ring.pupilReach}px`,
      })}
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      fill="none"
      focusable="false"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <circle
        cx={middle}
        cy={middle}
        r={radius}
        stroke="currentColor"
        strokeOpacity={ring.trackOpacity}
        strokeWidth={line}
      />
      <g className="loading-ring-turn">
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
      </g>
      {size >= ring.lensFrom && (
        <>
          <circle
            cx={middle}
            cy={middle}
            r={lens / 2 - rim / 2}
            fill={MASCOT_STEEL.void}
            stroke={MASCOT_STEEL.g3}
            strokeWidth={rim}
          />
          <g className="loading-ring-orbit">
            <circle
              className="loading-ring-pupil"
              cx={middle}
              cy={middle}
              r={pupil / 2}
              style={{ fill: pupilFill(progress) }}
            />
          </g>
        </>
      )}
    </svg>
  );
};
