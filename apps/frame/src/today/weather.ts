import type { FrameToday } from '@visor/shared/frame';
import { frameCondition } from '@visor/shared/frame-conditions';

type Condition = Pick<NonNullable<FrameToday['weather']>, 'condition'>;

type Weather = NonNullable<FrameToday['weather']>;

export const conditionLabel = (weather: Condition) => frameCondition(weather.condition).label;

export const conditionIcon = (weather: Condition) => frameCondition(weather.condition).icon;

export const degrees = (value: number) => `${Math.round(value)}°`;

/** "Partly cloudy, high 54°, low 39°". */
export const weatherSummary = (weather: Weather) =>
  [
    conditionLabel(weather),
    weather.high === undefined ? undefined : `high ${degrees(weather.high)}`,
    weather.low === undefined ? undefined : `low ${degrees(weather.low)}`,
  ]
    .filter(Boolean)
    .join(', ');

/**
 * The class that colors a condition's icon from the theme: sunny yellow, rain blue, and so on. A
 * two-tone icon's parts take their own.
 */
export const conditionTone = (weather: Condition) => `wx-${frameCondition(weather.condition).tone}`;
