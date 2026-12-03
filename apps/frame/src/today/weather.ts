import type { FrameToday } from '@visor/shared/frame/frame';
import { frameCondition } from '@visor/shared/frame/frame-conditions';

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
