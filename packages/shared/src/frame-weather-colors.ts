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
