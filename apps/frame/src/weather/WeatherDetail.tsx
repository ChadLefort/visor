import type { FrameForecast } from '@visor/shared/frame';

import { DetailHeader } from '../home/DetailHeader';
import { useMinute } from '../time/clock';
import { conditionLabel, degrees, weatherSummary } from '../today/weather';
import { Icon } from '../ui/Icon';
import { dayText, hourText, nextHours, readings, timeWithPeriod, weekBars, wet } from './forecast';
import { useForecast } from './useForecast';
import { Condition, NoWeather } from './WeatherCards';

import './weather.css';

type Now = NonNullable<FrameForecast['now']>;

/** Now: its sky's icon, the temperature, the condition, and feels like with the day's range. */
const NowCard = ({ now }: { now: Now }) => (
  <section className="weather-card wd-now" aria-label="Now">
    <div className="wd-now-head">
      <span className="wd-title">Now</span>
      <Condition condition={now.condition} size={40} />
    </div>
    <div>
      <div className="wd-temperature">{degrees(now.temperature)}</div>
      <div className="wd-condition">{conditionLabel(now)}</div>
    </div>
    <div className="wd-now-foot">
      <span>{now.apparent === undefined ? '' : `Feels like ${degrees(now.apparent)}`}</span>
      <span>
        {[
          now.high === undefined ? undefined : `H ${degrees(now.high)}`,
          now.low === undefined ? undefined : `L ${degrees(now.low)}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </div>
  </section>
);

const Readings = ({ now }: { now: Now | undefined }) => {
  const tiles = readings(now).slice(0, 6);

  return tiles.length ? (
    <section className="wd-tiles" aria-label="Details">
      {tiles.map((tile) => (
        <div key={tile.label} className="wd-tile">
          <span className="wd-tile-label">
            <Icon name={tile.icon} size={18} />
            {tile.label}
          </span>
          <span className="wd-tile-value">{tile.value}</span>
        </div>
      ))}
    </section>
  ) : null;
};

/** The next twelve hours as columns: time, sky, temperature and the chance of rain. */
const Hours = ({ forecast, minute }: { forecast: FrameForecast; minute: number }) => {
  const hours = nextHours(forecast.hourly, minute, 12);

  const sun = [
    forecast.sunrise && `Sunrise ${timeWithPeriod(new Date(forecast.sunrise))}`,
    forecast.sunset && `Sunset ${timeWithPeriod(new Date(forecast.sunset))}`,
  ].filter(Boolean);

  return (
    <section className="weather-card wd-hours" aria-labelledby="wd-hourly">
      <h2 id="wd-hourly" className="wd-title">
        Next {hours.length || 12} hours
      </h2>
      {hours.length ? (
        <div className="wd-hour-grid">
          {hours.map((hour, index) => (
            <div key={hour.at} className="wd-hour">
              <span className={index === 0 ? 'wd-hour-time strong' : 'wd-hour-time'}>
                {index === 0 ? 'Now' : hourText(new Date(hour.at))}
              </span>
              <Condition condition={hour.condition} size={28} />
              <span className="wd-hour-temperature">{degrees(hour.temperature)}</span>
              <span className={wet(hour.precipitation) ? 'wd-chance is-rain' : 'wd-chance'}>
                {hour.precipitation === undefined ? '' : `${Math.round(hour.precipitation)}%`}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="weather-quiet">No hourly forecast from Home Assistant.</p>
      )}
      {sun.length > 0 && (
        <div className="wd-sun">
          {sun.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      )}
    </section>
  );
};

/** The week as rows: day, sky, rain chance, low, the range on one bar for the week, and high. */
const Days = ({ forecast, minute }: { forecast: FrameForecast; minute: number }) => {
  const now = new Date(minute);
  const { rows } = weekBars(forecast.daily, undefined);

  return (
    <section className="weather-card wd-days" aria-labelledby="wd-daily">
      <h2 id="wd-daily" className="wd-title">
        Next {forecast.daily.length || 7} days
      </h2>
      {forecast.daily.length ? (
        forecast.daily.map((day, index) => {
          const bar = rows[index];

          return (
            <div key={day.date} className="wd-day">
              <span className="wd-day-name">{dayText(day, now)}</span>
              <Condition condition={day.condition} size={26} />
              <span className={wet(day.precipitation) ? 'wd-chance is-rain' : 'wd-chance'}>
                {day.precipitation === undefined ? '' : `${Math.round(day.precipitation)}%`}
              </span>
              <span className="wd-low">{day.low === undefined ? '' : degrees(day.low)}</span>
              <span className="wd-track">
                {bar && (
                  <span
                    className="wd-fill"
                    style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
                  />
                )}
              </span>
              <span className="wd-high">{degrees(day.high)}</span>
            </div>
          );
        })
      ) : (
        <p className="weather-quiet">No daily forecast from Home Assistant.</p>
      )}
    </section>
  );
};

/**
 * The full weather a weather card opens: now and the readings Home Assistant gives on the left,
 * the next twelve hours and the week on the right.
 */
export const WeatherDetail = ({ back, onBack }: { back: string; onBack: () => void }) => {
  const forecast = useForecast();
  const minute = useMinute();
  const now = forecast?.now;

  return (
    <div className="detail weather-detail">
      <DetailHeader
        title="Weather"
        subtitle={now ? weatherSummary(now) : undefined}
        back={back}
        onBack={onBack}
      />
      {forecast ? (
        <div className="wd-body">
          <div className="wd-left">
            {now ? <NowCard now={now} /> : <NoWeather />}
            <Readings now={now} />
          </div>
          <div className="wd-right">
            <Hours forecast={forecast} minute={minute} />
            <Days forecast={forecast} minute={minute} />
          </div>
        </div>
      ) : (
        <div className="wd-body">
          <NoWeather />
        </div>
      )}
    </div>
  );
};
