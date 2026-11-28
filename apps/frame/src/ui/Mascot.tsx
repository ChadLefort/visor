import { MASCOT_PARTS, MASCOT_VIEW_BOX, type MascotTone, toneColor } from '@visor/brand/mascot';
import { useId } from 'react';

// The eye takes the accent and its edge the accent halfway to black, both from the tokens.
const fill = (tone: MascotTone) => toneColor(tone, 'var(--accent)', 'var(--accent-dim)');

const paths = (layers: readonly { tone: MascotTone; d: string }[]) =>
  layers.map(({ tone, d }) => <path key={tone} d={d} style={{ fill: fill(tone) }} />);

// Made once: the mark never changes, so no render rebuilds its hundreds of pixel runs.
const BODY = paths(MASCOT_PARTS.body);
const LENS = <path d={MASCOT_PARTS.lens} style={{ fill: fill('void') }} />;
const PUPIL = paths(MASCOT_PARTS.pupil);
const GLINT = paths(MASCOT_PARTS.glint);

/**
 * The mascot from the brand's pixel data. The pupil is its own `.mascot-pupil` group, clipped to the
 * lens, so the voice screens move it a whole mark pixel at a time while the glass stays put. `size`
 * is a multiple of 64, a whole number of screen pixels to each mark pixel at the frame's DPR of 1.
 */
export const Mascot = ({ size, className }: { size: number; className?: string }) => {
  const lens = `mascot-lens-${useId().replace(/[^\w-]/g, '')}`;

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
