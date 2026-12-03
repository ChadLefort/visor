import type { FrameForecast } from '@visor/shared/frame/frame';
import { hoursShown } from '@visor/shared/frame/frame-cards';
import type { CardSize } from '@visor/shared/frame/frame-cards';

import { useMinute } from '../time/clock';
import type { CardLabel, CardOpens } from '../today/TodayTab';
import { degrees } from '../today/weather';
import { OwnerIcon } from '../ui/OwnerIcon';
import { dayText, hourText, nextHours, weekBars, wet } from './forecast';
import { Condition, NoWeather, NowPanel } from './NowPanel';
import { sunLines } from './sun';
import { useForecast } from './useForecast';

import './weather.css';

const Hours = ({
  forecast,
  minute,
  size,
  label,
}: {
  forecast: FrameForecast;
  minute: number;
  size: CardSize;
  label: CardLabel;
}) => {
  const hours = nextHours(forecast.hourly, minute, hoursShown(size));
  const chances = size.h >= 3 && hours.some((hour) => hour.precipitation !== undefined);
  const sun = size.h >= 4 ? sunLines(forecast) : [];

  return (
    <section className="weather-card weather-hours" aria-labelledby="weather-hourly">
      <h2 id="weather-hourly" className="card-title">
        {label.icon && <OwnerIcon name={label.icon} size={18} />}
        {label.title ?? `Next ${hours.length || 12} hours`}
      </h2>
      {hours.length ? (
        <div
          className="weather-hour-grid"
          style={{
            gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))`,
          }}
        >
          {hours.map((hour, index) => (
            <div key={hour.at} className="weather-hour">
              <span className={index === 0 ? 'weather-hour-time strong' : 'weather-hour-time'}>
                {index === 0 ? 'Now' : hourText(new Date(hour.at))}
              </span>
              <Condition condition={hour.condition} size={size.h <= 2 ? 24 : 28} />
              <span className="weather-hour-temperature">{degrees(hour.temperature)}</span>
              {chances && (
                <span
                  className={
                    wet(hour.precipitation) ? 'weather-hour-chance is-rain' : 'weather-hour-chance'
                  }
                >
                  {hour.precipitation === undefined ? '' : `${Math.round(hour.precipitation)}%`}
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="weather-quiet">No hourly forecast from Home Assistant.</p>
      )}
      {sun.length > 0 && (
        <div className="weather-sun">
          {sun.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      )}
    </section>
  );
};

const Days = ({
  forecast,
  minute,
  label,
}: {
  forecast: FrameForecast;
  minute: number;
  label: CardLabel;
}) => {
  const now = new Date(minute);

  const { rows, now: nowAt } = weekBars(forecast.daily, forecast.now?.temperature);

  return (
    <section className="weather-card weather-days" aria-labelledby="weather-daily">
      <h2 id="weather-daily" className="card-title">
        {label.icon && <OwnerIcon name={label.icon} size={18} />}
        {label.title ?? '7 days'}
      </h2>
      {forecast.daily.length ? (
        forecast.daily.map((day, index) => {
          const today = dayText(day, now) === 'Today';
          const bar = rows[index];

          return (
            <div key={day.date} className="weather-day">
              <span className={today ? 'weather-day-name strong' : 'weather-day-name'}>
                {dayText(day, now)}
              </span>
              <Condition condition={day.condition} />
              <span
                className={wet(day.precipitation) ? 'weather-chance is-rain' : 'weather-chance'}
              >
                {day.precipitation === undefined ? '' : `${Math.round(day.precipitation)}%`}
              </span>
              <span className="weather-low">{day.low === undefined ? '' : degrees(day.low)}</span>
              <span className="weather-track">
                {bar && (
                  <span
                    className="weather-range"
                    style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                  />
                )}
                {today && nowAt !== undefined && (
                  <span className="weather-dot" style={{ left: `${nowAt}%` }} />
                )}
              </span>
              <span className="weather-high">{degrees(day.high)}</span>
            </div>
          );
        })
      ) : (
        <p className="weather-quiet">No daily forecast from Home Assistant.</p>
      )}
    </section>
  );
};

const OpenWeather = ({ opens }: { opens: CardOpens }) => (
  <button
    type="button"
    className="weather-open"
    aria-label="Full forecast"
    onClick={() => opens.onView({ tab: opens.tab, today: { kind: 'weather', id: 'now' } })}
  />
);

export const WeatherNow = ({ size, opens }: { size: CardSize; opens: CardOpens }) => {
  const forecast = useForecast();
  const minute = useMinute();

  return forecast ? (
    <div className="weather-opens">
      <NowPanel forecast={forecast} minute={minute} size={size} />
      <OpenWeather opens={opens} />
    </div>
  ) : (
    <NoWeather />
  );
};

export const WeatherHours = ({
  size,
  opens,
  ...label
}: CardLabel & { size: CardSize; opens: CardOpens }) => {
  const forecast = useForecast();
  const minute = useMinute();

  return forecast ? (
    <div className="weather-opens">
      <Hours forecast={forecast} minute={minute} size={size} label={label} />
      <OpenWeather opens={opens} />
    </div>
  ) : (
    <NoWeather />
  );
};

export const WeatherDays = ({ opens, ...label }: CardLabel & { opens: CardOpens }) => {
  const forecast = useForecast();
  const minute = useMinute();

  return forecast ? (
    <div className="weather-opens">
      <Days forecast={forecast} minute={minute} label={label} />
      <OpenWeather opens={opens} />
    </div>
  ) : (
    <NoWeather />
  );
};
