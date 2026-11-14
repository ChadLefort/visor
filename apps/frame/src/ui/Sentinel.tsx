import {
  SENTINEL_PARTS,
  SENTINEL_VIEW_BOX,
  type SentinelTone,
  toneColor,
} from '@visor/brand/sentinel';
import { useId } from 'react';

// The eye takes the accent and its edge the accent halfway to black, both from the tokens.
const fill = (tone: SentinelTone) => toneColor(tone, 'var(--accent)', 'var(--accent-dim)');

const paths = (layers: readonly { tone: SentinelTone; d: string }[]) =>
  layers.map(({ tone, d }) => <path key={tone} d={d} style={{ fill: fill(tone) }} />);

// Made once: the mark never changes, so no render rebuilds its hundreds of pixel runs.
const BODY = paths(SENTINEL_PARTS.body);
const LENS = <path d={SENTINEL_PARTS.lens} style={{ fill: fill('void') }} />;
const PUPIL = paths(SENTINEL_PARTS.pupil);
const GLINT = paths(SENTINEL_PARTS.glint);

/**
 * Sentinel from the brand's pixel data. The pupil is its own `.sentinel-pupil` group, clipped to the
 * lens, so the voice screens move it a whole mark pixel at a time while the glass stays put. `size`
 * is a multiple of 64, a whole number of screen pixels to each mark pixel at the frame's DPR of 1.
 */
export const Sentinel = ({ size, className }: { size: number; className?: string }) => {
  const lens = `sentinel-lens-${useId().replace(/[^\w-]/g, '')}`;

  return (
    <svg
      className={className ? `sentinel ${className}` : 'sentinel'}
      viewBox={SENTINEL_VIEW_BOX}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={lens}>
          <path d={SENTINEL_PARTS.lens} />
        </clipPath>
      </defs>
      {BODY}
      {LENS}
      <g clipPath={`url(#${lens})`}>
        <g className="sentinel-pupil">{PUPIL}</g>
      </g>
      {GLINT}
    </svg>
  );
};
