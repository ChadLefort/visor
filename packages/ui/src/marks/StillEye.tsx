import { EYE_INK_CSS } from '@visor/brand/dither/inks';
import { STILL_EYE_CELLS, stillEyePaths } from '@visor/brand/dither/still-eye';
import type { StillEyePath } from '@visor/brand/dither/still-eye';
import { STARTUP_MARK_SIZE } from '@visor/brand/mascot';
import { useId } from 'react';
import type { FC } from 'react';

const rows = ({ ink, d }: StillEyePath) => (
  <path key={ink} d={d} style={{ stroke: EYE_INK_CSS[ink] }} />
);

type StillEyeProps = { className?: string };

export const StillEye: FC<StillEyeProps> = ({ className }) => {
  const lens = `eye-lens-${useId().replaceAll(/[^\w-]/g, '')}`;
  const { ball, lens: glass, pupil } = stillEyePaths();

  return (
    <svg
      className={className ? `still-eye ${className}` : 'still-eye'}
      viewBox={`0 -0.5 ${STILL_EYE_CELLS} ${STILL_EYE_CELLS}`}
      width={STARTUP_MARK_SIZE}
      height={STARTUP_MARK_SIZE}
      shapeRendering="crispEdges"
      focusable="false"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={lens}>
          <circle cx={STILL_EYE_CELLS / 2} cy={STILL_EYE_CELLS / 2 - 0.5} r={glass.across} />
        </clipPath>
      </defs>
      {ball.map(rows)}
      {rows({ ink: 'shade', d: glass.d })}
      <g clipPath={`url(#${lens})`}>
        <g className="mascot-pupil">{pupil.map(rows)}</g>
      </g>
    </svg>
  );
};
