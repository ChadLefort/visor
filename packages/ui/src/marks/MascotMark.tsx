import { MASCOT_PARTS, MASCOT_VIEW_BOX, toneColor } from '@visor/brand/mascot';
import type { MascotTone } from '@visor/brand/mascot';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { useId } from 'react';
import type { Ref } from 'react';

const fill = (tone: MascotTone) =>
  toneColor(tone, 'var(--accent)', 'color-mix(in srgb, var(--accent) 50%, black)');

const paths = (layers: readonly { tone: MascotTone; d: string }[]) =>
  layers.map(({ tone, d }) => <path key={tone} d={d} style={{ fill: fill(tone) }} />);

/**
 * `.mascot-pupil` is clipped to the lens so CSS or `look` can move it in whole mark pixels while
 * the glass and glint stay put. Accent glow in `components.css` scales from `--mascot-size`.
 */
export const MascotMark = ({
  className,
  label,
  look,
  ref,
  size = 32,
}: {
  className?: string;
  label?: string;
  look?: { x: number; y: number };
  ref?: Ref<SVGSVGElement>;
  /** Width and height in CSS pixels; a multiple of 64 keeps its pixels whole at 1x (32 at 2x). */
  size?: number;
}) => {
  const lens = `mascot-lens-${useId().replaceAll(/[^\w-]/g, '')}`;

  return (
    <svg
      ref={ref}
      className={className ? `mascot-mark ${className}` : 'mascot-mark'}
      style={cssVars({ '--mascot-size': `${size}px` })}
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
        </g>
      </g>
      {paths(MASCOT_PARTS.glint)}
    </svg>
  );
};
