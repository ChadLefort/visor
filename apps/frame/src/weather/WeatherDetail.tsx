import type { FrameForecast } from '@visor/shared/frame/frame';

import { DetailHeader } from '../home/DetailHeader';
import { useMinute } from '../time/clock';
import { conditionLabel, degrees, weatherSummary } from '../today/weather';
import { Icon } from '../ui/Icon';
import { dayText, hourText, nextHours, nowFoot, readings, weekBars, wet } from './forecast';
import { Condition, NoWeather } from './NowPanel';
import { sunLines } from './sun';
import { useForecast } from './useForecast';

import './weather.css';

type Now = NonNullable<FrameForecast['now']>;

const NowCard = ({ forecast }: { forecast: FrameForecast }) => {
  const now = forecast.now;

  if (!now) return null;

  const foot = nowFoot(forecast);

  return (
    <section className="weather-card wd-now" aria-label="Now">
      <div className="wd-now-head">
        <span className="wd-title">Now</span>
        <Condition condition={now.condition} size={40} />
      </div>
      <div>
        <div className="wd-temperature">{degrees(now.temperature)}</div>
        <div className="wd-condition">{conditionLabel(now)}</div>
      </div>
      {foot.length > 0 && (
        <div className="wd-now-foot">
          {foot.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      )}
    </section>
  );
};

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

const Hours = ({ forecast, minute }: { forecast: FrameForecast; minute: number }) => {
  const hours = nextHours(forecast.hourly, minute, 12);
  const sun = sunLines(forecast);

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
            {now ? <NowCard forecast={forecast} /> : <NoWeather />}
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
