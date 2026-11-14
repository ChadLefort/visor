import type { FrameBackdrop } from './frame-weather';
import type { FrameWeatherTone } from './frame-weather-colors';
import type { FrameWeatherGlyphName } from './frame-weather-glyphs';

/**
 * A Home Assistant weather condition as both frames and Settings show it: what it's called, its
 * icon and the tone it's drawn in (a two-tone icon's parts take their own), and the sky behind the
 * big temperature.
 */
export type FrameCondition = {
  label: string;
  icon: FrameWeatherGlyphName;
  tone: FrameWeatherTone;
  backdrop: FrameBackdrop;
};

const condition = (
  label: string,
  icon: FrameWeatherGlyphName,
  tone: FrameWeatherTone,
  backdrop: FrameBackdrop,
): FrameCondition => ({ label, icon, tone, backdrop });

/** Home Assistant's weather conditions, by its name for each. */
export const FRAME_CONDITIONS: Readonly<Record<string, FrameCondition>> = {
  sunny: condition('Sunny', 'sun', 'sun', 'clear-day'),
  'clear-night': condition('Clear', 'moon', 'moon', 'clear-night'),
  partlycloudy: condition('Partly cloudy', 'cloud-sun', 'sun', 'partly-cloudy'),
  cloudy: condition('Cloudy', 'cloud', 'cloud', 'cloudy'),
  rainy: condition('Rain', 'cloud-rain', 'rain', 'rain'),
  pouring: condition('Heavy rain', 'cloud-rain-wind', 'rain', 'rain'),
  lightning: condition('Lightning', 'cloud-lightning', 'bolt', 'storm'),
  'lightning-rainy': condition('Thunderstorms', 'cloud-lightning', 'bolt', 'storm'),
  snowy: condition('Snow', 'cloud-snow', 'snow', 'snow'),
  'snowy-rainy': condition('Sleet', 'cloud-snow', 'snow', 'snow'),
  hail: condition('Hail', 'cloud-hail', 'snow', 'snow'),
  fog: condition('Fog', 'cloud-fog', 'fog', 'fog'),
  windy: condition('Windy', 'wind', 'cloud', 'cloudy'),
  'windy-variant': condition('Windy and cloudy', 'wind', 'cloud', 'cloudy'),
  exceptional: condition('Severe weather', 'triangle-alert', 'alert', 'cloudy'),
};

/** What a condition Visor doesn't know yet shows as. */
export const FRAME_OTHER_CONDITION = condition('Weather', 'cloud', 'cloud', 'cloudy');

export const frameCondition = (name: string) => FRAME_CONDITIONS[name] ?? FRAME_OTHER_CONDITION;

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

/** `sunDown`'s cases, which the native port checks itself against. Times are ms since the epoch. */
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
