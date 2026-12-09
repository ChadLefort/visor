import type { FrameBackdrop } from './frame-weather';
import type { FrameWeatherTone } from './frame-weather-colors';
import type { FrameWeatherGlyphName } from './frame-weather-glyphs';

export type FrameConditionLook = {
  label: string;
  icon: FrameWeatherGlyphName;
  tone: FrameWeatherTone;
  backdrop: FrameBackdrop;
};

export type FrameCondition = FrameConditionLook & { words: string };

const condition = (
  label: string,
  words: string,
  icon: FrameWeatherGlyphName,
  tone: FrameWeatherTone,
  backdrop: FrameBackdrop,
): FrameCondition => ({ label, words, icon, tone, backdrop });

export const FRAME_CONDITIONS: Readonly<Record<string, FrameCondition>> = {
  sunny: condition('Sunny', 'sunny', 'sun', 'sun', 'clear-day'),
  'clear-night': condition('Clear', 'clear', 'moon', 'moon', 'clear-night'),
  partlycloudy: condition('Partly cloudy', 'partly cloudy', 'cloud-sun', 'sun', 'partly-cloudy'),
  cloudy: condition('Cloudy', 'cloudy', 'cloud', 'cloud', 'cloudy'),
  rainy: condition('Rain', 'rainy', 'cloud-rain', 'rain', 'rain'),
  pouring: condition('Heavy rain', 'pouring', 'cloud-rain-wind', 'rain', 'rain'),
  lightning: condition('Lightning', 'stormy', 'cloud-lightning', 'bolt', 'storm'),
  'lightning-rainy': condition('Thunderstorms', 'stormy', 'cloud-lightning', 'bolt', 'storm'),
  snowy: condition('Snow', 'snowy', 'cloud-snow', 'snow', 'snow'),
  'snowy-rainy': condition('Sleet', 'sleet', 'cloud-snow', 'snow', 'snow'),
  hail: condition('Hail', 'hail', 'cloud-hail', 'snow', 'snow'),
  fog: condition('Fog', 'foggy', 'cloud-fog', 'fog', 'fog'),
  windy: condition('Windy', 'windy', 'wind', 'cloud', 'cloudy'),
  'windy-variant': condition('Windy and cloudy', 'windy', 'wind', 'cloud', 'cloudy'),
  exceptional: condition('Severe weather', 'unusual weather', 'triangle-alert', 'alert', 'cloudy'),
};

export const FRAME_OTHER_CONDITION: FrameConditionLook = {
  label: 'Weather',
  icon: 'cloud',
  tone: 'cloud',
  backdrop: 'cloudy',
};

export const frameCondition = (name: string): FrameCondition =>
  FRAME_CONDITIONS[name] ?? { ...FRAME_OTHER_CONDITION, words: name.replaceAll('-', ' ') };

/**
 * Whether the sun is down, from Home Assistant's next sunrise and sunset: night when the sunrise
 * comes first. Should both have passed before Visor sends new ones, the later of them says.
 */
export const sunDown = (sunrise: string | undefined, sunset: string | undefined, now: number) => {
  const rise = sunrise === undefined ? Number.NaN : Date.parse(sunrise);
  const set = sunset === undefined ? Number.NaN : Date.parse(sunset);

  if (Number.isNaN(rise) || Number.isNaN(set)) return false;

  const coming = [rise, set].filter((at) => at > now);

  if (coming.length === 2) return rise < set;

  if (coming.length === 1) return coming[0] === rise;

  return set > rise;
};

export const FRAME_SUN_CASES: readonly {
  name: string;
  sunrise: number;
  sunset: number;
  now: number;
  down: boolean;
}[] = [
  { name: 'by day the sunset comes first', sunrise: 3000, sunset: 2000, now: 1000, down: false },
  {
    name: 'after dark the sunrise comes first',
    sunrise: 2000,
    sunset: 3000,
    now: 1000,
    down: true,
  },
  {
    name: 'past an old sunset, the sunrise still to come',
    sunrise: 3000,
    sunset: 500,
    now: 1000,
    down: true,
  },
  {
    name: 'past an old sunrise, the sunset still to come',
    sunrise: 500,
    sunset: 3000,
    now: 1000,
    down: false,
  },
  { name: 'both passed, the later a sunset', sunrise: 200, sunset: 500, now: 1000, down: true },
  { name: 'both passed, the later a sunrise', sunrise: 500, sunset: 200, now: 1000, down: false },
];
