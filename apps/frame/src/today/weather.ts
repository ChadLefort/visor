import { frameCondition } from '@visor/frame-shared/weather/conditions';
import type { FrameToday } from '@visor/frame-shared/wire/frame';

type Condition = Pick<NonNullable<FrameToday['weather']>, 'condition'>;

type Weather = NonNullable<FrameToday['weather']>;

export const conditionLabel = (weather: Condition) => frameCondition(weather.condition).label;

export const conditionIcon = (weather: Condition) => frameCondition(weather.condition).icon;

export const degrees = (value: number) => `${Math.round(value)}°`;

export const weatherSummary = (weather: Weather) =>
  [
    conditionLabel(weather),
    weather.high === undefined ? undefined : `high ${degrees(weather.high)}`,
    weather.low === undefined ? undefined : `low ${degrees(weather.low)}`,
  ]
    .filter(Boolean)
    .join(', ');

export const conditionTone = (weather: Condition) => `wx-${frameCondition(weather.condition).tone}`;
