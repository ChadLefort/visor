import type { FrameForecast } from '@visor/frame-shared/wire/frame';

import { degrees } from '../today/weather';
import { dayText, hourText, weekBars, wet } from './forecast';
import { Condition } from './NowPanel';
import { sunLines } from './sun';

const Chance = ({ chance, className }: { chance: number | undefined; className: string }) => (
  <span className={wet(chance) ? `${className} is-rain` : className}>
    {chance === undefined ? '' : `${Math.round(chance)}%`}
  </span>
);

export const HourGrid = ({
  hours,
  icon,
  chances,
}: {
  hours: FrameForecast['hourly'];
  icon: number;
  chances: boolean;
}) =>
  hours.length ? (
    <div
      className="weather-hour-grid"
      style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}
    >
      {hours.map((hour, index) => (
        <div key={hour.at} className="weather-hour">
          <span className={index === 0 ? 'weather-hour-time strong' : 'weather-hour-time'}>
            {index === 0 ? 'Now' : hourText(new Date(hour.at))}
          </span>
          <Condition condition={hour.condition} size={icon} />
          <span className="weather-hour-temperature">{degrees(hour.temperature)}</span>
          {chances && <Chance chance={hour.precipitation} className="weather-hour-chance" />}
        </div>
      ))}
    </div>
  ) : (
    <p className="weather-quiet">No hourly forecast from Home Assistant.</p>
  );

export const SunLines = ({ forecast }: { forecast: FrameForecast }) => {
  const sun = sunLines(forecast);

  return sun.length ? (
    <div className="weather-sun">
      {sun.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </div>
  ) : null;
};

export const DayRows = ({
  forecast,
  minute,
  icon,
  dot,
}: {
  forecast: FrameForecast;
  minute: number;
  icon?: number;
  dot: boolean;
}) => {
  const now = new Date(minute);

  const { rows, now: nowAt } = weekBars(
    forecast.daily,
    dot ? forecast.now?.temperature : undefined,
  );

  if (!forecast.daily.length) {
    return <p className="weather-quiet">No daily forecast from Home Assistant.</p>;
  }

  return forecast.daily.map((day, index) => {
    const name = dayText(day, now);
    const bar = rows[index];

    return (
      <div key={day.date} className="weather-day">
        <span className={name === 'Today' ? 'weather-day-name strong' : 'weather-day-name'}>
          {name}
        </span>
        <Condition condition={day.condition} size={icon} />
        <Chance chance={day.precipitation} className="weather-chance" />
        <span className="weather-low">{day.low === undefined ? '' : degrees(day.low)}</span>
        <span className="weather-track">
          {bar && (
            <span
              className="weather-range"
              style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
            />
          )}
          {name === 'Today' && nowAt !== undefined && (
            <span className="weather-dot" style={{ left: `${nowAt}%` }} />
          )}
        </span>
        <span className="weather-high">{degrees(day.high)}</span>
      </div>
    );
  });
};
