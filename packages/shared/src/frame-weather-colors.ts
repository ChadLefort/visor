/**
 * The colors weather icons are drawn in, on the frame and in Settings' previews, by tone: `alert`
 * is severe weather's.
 */
export const FRAME_WEATHER_COLORS = {
  sun: '#e5c07b',
  cloud: '#c9ced6',
  rain: '#569cd6',
  snow: '#9cdcfe',
  bolt: '#e5c07b',
  moon: '#d7dae0',
  fog: '#aeb5c0',
  alert: '#d19a66',
} as const;

export type FrameWeatherTone = keyof typeof FRAME_WEATHER_COLORS;
