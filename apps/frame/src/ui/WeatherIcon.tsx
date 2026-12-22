import {
  FRAME_WEATHER_GLYPH_PARTS,
  FRAME_WEATHER_GLYPHS,
} from '@visor/frame-shared/weather/glyphs';
import type { FrameWeatherGlyphName } from '@visor/frame-shared/weather/glyphs';

import { drawGlyph } from './draw-glyph';
import { Glyph } from './Glyph';

export const WeatherIcon = ({
  name,
  size = 24,
}: {
  name: FrameWeatherGlyphName;
  size?: number;
}) => (
  <Glyph size={size}>
    {drawGlyph(FRAME_WEATHER_GLYPHS[name], FRAME_WEATHER_GLYPH_PARTS[name])}
  </Glyph>
);
