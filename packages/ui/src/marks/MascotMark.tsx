import {
  MASCOT_PARTS,
  MASCOT_SIZE,
  MASCOT_VIEW_BOX,
  mascotGlow,
  toneColor,
} from '@visor/brand/mascot';
import type { MascotTone } from '@visor/brand/mascot';
import { LENS_ROWS, LENS_TOP, LID, lidAt, WIDE_PUPIL } from '@visor/brand/mascot-life';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { useId } from 'react';
import type { CSSProperties, Ref } from 'react';

const fill = (tone: MascotTone) => toneColor(tone, 'var(--accent)');

const paths = (layers: readonly { tone: MascotTone; d: string }[]) =>
  layers.map(({ tone, d }) => <path key={tone} d={d} style={{ fill: fill(tone) }} />);

// oxlint-disable-next-line visor/comments -- pupil clip lets CSS move it; glow lives in components.css
/**
 * `.mascot-pupil` is clipped to the lens so CSS or `look` can move it in whole mark pixels while
 * the glass and glint stay put. `.mascot-lid` waits above the lens, so moving it down blinks, and
 * `data-dilated` widens the pupil. `components.css` draws the accent glow from `--mascot-glow`.
 */
export const MascotMark = ({
  className,
  label,
  look,
  ref,
  size = 32,
  style,
}: {
  className?: string;
  label?: string;
  look?: { x: number; y: number };
  ref?: Ref<SVGSVGElement>;
  /** Width and height in CSS pixels; a multiple of 64 keeps its pixels whole at 1x (32 at 2x). */
  size?: number;
  style?: CSSProperties;
}) => {
  const lens = `mascot-lens-${useId().replaceAll(/[^\w-]/g, '')}`;

  return (
    <svg
      ref={ref}
      className={className ? `mascot-mark ${className}` : 'mascot-mark'}
      style={{
        ...style,
        ...cssVars({ '--mascot-glow': mascotGlow(`${size}px`, 'var(--accent)') }),
      }}
      viewBox={MASCOT_VIEW_BOX}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      focusable="false"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <defs>
        <clipPath id={lens}>
          <path d={MASCOT_PARTS.lens} />
        </clipPath>
      </defs>
      {paths(MASCOT_PARTS.body)}
      <path d={MASCOT_PARTS.lens} style={{ fill: fill('void') }} />
      <g clipPath={`url(#${lens})`}>
        <g
          className="mascot-pupil"
          style={look && { transform: `translate(${look.x}px, ${look.y}px)` }}
        >
          {paths(MASCOT_PARTS.pupil)}
          <path
            className="mascot-wide"
            d={WIDE_PUPIL}
            visibility="hidden"
            style={{ fill: fill('glow') }}
          />
        </g>
      </g>
      {paths(MASCOT_PARTS.glint)}
      <g clipPath={`url(#${lens})`}>
        <g className="mascot-lid" style={{ transform: lidAt(0) }}>
          <rect y={LENS_TOP} width={MASCOT_SIZE} height={LENS_ROWS - 1} fill={LID.rim} />
          <rect y={LENS_TOP + LENS_ROWS - 1} width={MASCOT_SIZE} height={1} fill={LID.edge} />
        </g>
      </g>
    </svg>
  );
};
