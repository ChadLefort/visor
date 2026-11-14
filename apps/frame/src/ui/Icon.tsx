import { FRAME_FILLED_GLYPHS, FRAME_GLYPHS } from '@visor/shared/frame-glyphs';
import {
  FRAME_WEATHER_GLYPH_PARTS,
  FRAME_WEATHER_GLYPHS,
  type FrameWeatherGlyphName,
} from '@visor/shared/frame-weather-glyphs';

import { drawGlyph } from './draw-glyph';
import { Glyph } from './Glyph';

// Lucide's shapes as data, drawn inline, so no icon library reaches the bundle.
const SHAPES = { ...FRAME_WEATHER_GLYPHS, ...FRAME_GLYPHS };

export type IconName = keyof typeof SHAPES;

const FILLED: ReadonlySet<IconName> = new Set(FRAME_FILLED_GLYPHS);

const isWeather = (name: IconName): name is FrameWeatherGlyphName => name in FRAME_WEATHER_GLYPHS;

export const Icon = ({
  name,
  size = 24,
  strokeWidth = 2,
}: {
  name: IconName;
  size?: number;
  /** Thinner for a large icon, so it keeps the weight of the small ones. */
  strokeWidth?: number;
}) => (
  <Glyph size={size} strokeWidth={strokeWidth} filled={FILLED.has(name)}>
    {drawGlyph(SHAPES[name], isWeather(name) ? FRAME_WEATHER_GLYPH_PARTS[name] : undefined)}
  </Glyph>
);
