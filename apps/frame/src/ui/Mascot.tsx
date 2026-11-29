import { MASCOT_PARTS, MASCOT_VIEW_BOX, toneColor } from '@visor/brand/mascot';
import type { MascotTone } from '@visor/brand/mascot';
import { useId } from 'react';

const fill = (tone: MascotTone) => toneColor(tone, 'var(--accent)', 'var(--accent-dim)');

const paths = (layers: readonly { tone: MascotTone; d: string }[]) =>
  layers.map(({ tone, d }) => <path key={tone} d={d} style={{ fill: fill(tone) }} />);

const BODY = paths(MASCOT_PARTS.body);
const LENS = <path d={MASCOT_PARTS.lens} style={{ fill: fill('void') }} />;
const PUPIL = paths(MASCOT_PARTS.pupil);
const GLINT = paths(MASCOT_PARTS.glint);

/** `size` should be a multiple of 64 (1:1 mark-to-screen pixels at DPR 1); voice screens animate `.mascot-pupil` inside the lens clip. */
export const Mascot = ({ size, className }: { size: number; className?: string }) => {
  const lens = `mascot-lens-${useId().replaceAll(/[^\w-]/g, '')}`;

  return (
    <svg
      className={className ? `mascot ${className}` : 'mascot'}
      viewBox={MASCOT_VIEW_BOX}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={lens}>
          <path d={MASCOT_PARTS.lens} />
        </clipPath>
      </defs>
      {BODY}
      {LENS}
      <g clipPath={`url(#${lens})`}>
        <g className="mascot-pupil">{PUPIL}</g>
      </g>
      {GLINT}
    </svg>
  );
};
