import { GLOW_DOT } from '@visor/brand/dither/glow';
import type { FC } from 'react';

type StillDotsProps = { paths: { ink: string; strength: number; d: string }[]; id?: string };

export const StillDots: FC<StillDotsProps> = ({ paths, id }) => (
  <g id={id} transform={`scale(${GLOW_DOT}) translate(0 0.5)`}>
    {paths.map(({ ink, strength, d }) => (
      <path
        key={`${ink} ${strength}`}
        d={d}
        style={{ stroke: `var(--${ink})`, strokeOpacity: strength }}
      />
    ))}
  </g>
);
