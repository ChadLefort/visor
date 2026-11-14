import {
  FRAME_WEATHER_GLYPH_PARTS,
  FRAME_WEATHER_GLYPHS,
  type FrameWeatherGlyphName,
} from '@visor/shared/frame-weather-glyphs';

import { drawGlyph } from './draw-glyph';
import { Glyph } from './Glyph';

/** A weather icon, for the photos' weather line, without the rest of the frame's icons. */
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
