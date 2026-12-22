import { FRAME_ICONS } from '@visor/frame-shared/icons/icons';
import type { FrameIconElement, FrameIconName } from '@visor/frame-shared/icons/icons';
import { FRAME_WEATHER_COLORS } from '@visor/frame-shared/weather/colors';
import { frameCondition } from '@visor/frame-shared/weather/conditions';
import {
  FRAME_WEATHER_GLYPH_PARTS,
  FRAME_WEATHER_GLYPHS,
} from '@visor/frame-shared/weather/glyphs';
import { backdropFor, backdropParts } from '@visor/frame-shared/weather/weather';
import { createElement } from 'react';
import type { FC } from 'react';

// SVG's attribute names as React spells them: `stroke-width` is `strokeWidth`.
const reactProps = (attributes: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(attributes).map(([name, value]) => [
      name.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      value,
    ]),
  );

const draw = (node: readonly FrameIconElement[]) =>
  node.map(([tag, attributes]) =>
    createElement(tag, { key: JSON.stringify(attributes), ...reactProps(attributes) }),
  );

export const FrameIcon: FC<{ name: FrameIconName; size?: number }> = ({ name, size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {draw(FRAME_ICONS[name].node)}
  </svg>
);

export const WeatherIcon: FC<{ condition: string; size?: number }> = ({ condition, size = 16 }) => {
  const { icon, tone } = frameCondition(condition);
  const node = FRAME_WEATHER_GLYPHS[icon];
  const parts = FRAME_WEATHER_GLYPH_PARTS[icon];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={FRAME_WEATHER_COLORS[tone]}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {parts ? (
        <>
          <g stroke={FRAME_WEATHER_COLORS[parts.tones[0]]}>{draw(node.slice(0, parts.at))}</g>
          <g stroke={FRAME_WEATHER_COLORS[parts.tones[1]]}>{draw(node.slice(parts.at))}</g>
        </>
      ) : (
        draw(node)
      )}
    </svg>
  );
};

type BackdropProps = { condition: string; night: boolean; width: number };

/**
 * The sky behind the weather's big temperature, as the frame draws it: the ground across the band
 * and the other shapes at its right, `width` frame pixels across, so the number always reads. After
 * dark a clear or partly cloudy sky is the night one.
 */
export const WeatherBackdrop: FC<BackdropProps> = ({ condition, night, width }) => {
  const art = backdropFor(condition, night);
  const { shapes, ground } = backdropParts(art);

  return (
    <span className="fc-backdrop" style={{ background: art.sky }} aria-hidden="true">
      <svg className="fc-ground" viewBox="0 0 296 200" preserveAspectRatio="none">
        {draw(ground)}
      </svg>
      <svg
        className="fc-shapes"
        viewBox="0 0 296 200"
        preserveAspectRatio="xMaxYMax meet"
        style={{ width }}
      >
        {draw(shapes)}
      </svg>
    </span>
  );
};
