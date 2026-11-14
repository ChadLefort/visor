import {
  SENTINEL_PARTS,
  SENTINEL_VIEW_BOX,
  type SentinelTone,
  toneColor,
} from '@visor/brand/sentinel';
import { type CSSProperties, type Ref, useId } from 'react';

// The eye takes the theme's accent, and its edge the accent halfway to black.
const fill = (tone: SentinelTone) =>
  toneColor(tone, 'var(--accent)', 'color-mix(in srgb, var(--accent) 50%, black)');

const paths = (layers: readonly { tone: SentinelTone; d: string }[]) =>
  layers.map(({ tone, d }) => <path key={tone} d={d} style={{ fill: fill(tone) }} />);

/**
 * Visor's mark: a pixel steel sphere whose eye glows in the theme accent. The pupil is its own
 * `.sentinel-pupil` group, clipped to the lens's dark glass, so CSS or a transform can move it a
 * whole pixel at a time while the glass and its glint stay put. It's named when it stands alone as
 * the logo, and hidden from assistive tech when it sits beside a label. Its accent glow, from
 * `components.css`, reaches out a share of `size`.
 */
export const SentinelMark = ({
  className,
  label,
  look,
  ref,
  size = 32,
}: {
  className?: string;
  label?: string;
  /** Where the pupil looks, in whole mark pixels off centre. */
  look?: { x: number; y: number };
  ref?: Ref<SVGSVGElement>;
  /** Its width and height in CSS pixels; a multiple of 32 keeps its pixels whole. */
  size?: number;
}) => {
  const lens = `sentinel-lens-${useId().replaceAll(/[^\w-]/g, '')}`;

  return (
    <svg
      ref={ref}
      className={className ? `sentinel-mark ${className}` : 'sentinel-mark'}
      style={{ '--sentinel-size': `${size}px` } as CSSProperties}
      viewBox={SENTINEL_VIEW_BOX}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      focusable="false"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <defs>
        <clipPath id={lens}>
          <path d={SENTINEL_PARTS.lens} />
        </clipPath>
      </defs>
      {paths(SENTINEL_PARTS.body)}
      <path d={SENTINEL_PARTS.lens} style={{ fill: fill('void') }} />
      <g clipPath={`url(#${lens})`}>
        <g
          className="sentinel-pupil"
          style={look && { transform: `translate(${look.x}px, ${look.y}px)` }}
        >
          {paths(SENTINEL_PARTS.pupil)}
        </g>
      </g>
      {paths(SENTINEL_PARTS.glint)}
    </svg>
  );
};
