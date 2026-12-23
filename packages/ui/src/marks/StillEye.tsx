import { EYE_INK_CSS } from '@visor/brand/dither/inks';
import { STILL_EYE_CELLS } from '@visor/brand/dither/still-eye';
import eye from '@visor/brand/dither/still-eye.json';
import { STARTUP_MARK_SIZE } from '@visor/brand/mascot';
import { objectKeys } from '@visor/shared/object-keys';
import { useId } from 'react';
import type { FC } from 'react';

const { ball, lens: glass, pupil } = eye;

const rows = (paths: Partial<Record<keyof typeof EYE_INK_CSS, string>>) =>
  objectKeys(paths).map((ink) => (
    <path key={ink} d={paths[ink]} style={{ stroke: EYE_INK_CSS[ink] }} />
  ));

type StillEyeProps = { className?: string };

export const StillEye: FC<StillEyeProps> = ({ className }) => {
  const lens = `eye-lens-${useId().replaceAll(/[^\w-]/g, '')}`;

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
      {rows(ball)}
      {rows({ shade: glass.d })}
      <g clipPath={`url(#${lens})`}>
        <g className="mascot-pupil">{rows(pupil)}</g>
      </g>
    </svg>
  );
};
