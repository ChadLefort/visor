import { SCAN, SCAN_MS } from '@visor/brand/intro';
import { MASCOT_PARTS, MASCOT_VIEW_BOX, mascotGlow, toneColor } from '@visor/brand/mascot';
import type { MascotTone } from '@visor/brand/mascot';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { useId } from 'react';
import type { Ref } from 'react';

const fill = (tone: MascotTone) => toneColor(tone, 'var(--accent)');

const paths = (layers: readonly { tone: MascotTone; d: string }[]) =>
  layers.map(({ tone, d }) => <path key={tone} d={d} style={{ fill: fill(tone) }} />);

// oxlint-disable-next-line visor/comments -- pupil clip lets CSS move it; glow lives in components.css
/**
 * `.mascot-pupil` is clipped to the lens so CSS or `look` can move it in whole mark pixels while
 * the glass and glint stay put. `components.css` draws the accent glow from `--mascot-glow`.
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
      style={cssVars({ '--mascot-glow': mascotGlow(`${size}px`, 'var(--accent)') })}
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

// With step-end, each stop holds until the next, so every step of the scan shows its offset.
const scanCss = `@media (prefers-reduced-motion: no-preference){.scanning .mascot-pupil{animation:mascot-scan ${SCAN_MS}ms step-end infinite}}
@keyframes mascot-scan{${SCAN.map(
  (across, step) => `${((step / SCAN.length) * 100).toFixed(3)}%{translate:${across}px}`,
).join('')}}`;

export const ScanningMark = ({ className, size }: { className: string; size?: number }) => (
  <>
    <style>{scanCss}</style>
    <MascotMark className={`${className} scanning`} size={size} />
  </>
);
