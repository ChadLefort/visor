import type { FrameForecast } from '@visor/shared/frame/frame';
import { hoursShown } from '@visor/shared/frame/frame-cards';
import type { CardSize } from '@visor/shared/frame/frame-cards';
import { nextHours } from '@visor/shared/frame/frame-forecast';

import { useMinute } from '../time/clock';
import type { CardLabel, CardOpens } from '../today/TodayTab';
import { OwnerIcon } from '../ui/OwnerIcon';
import { DayRows, HourGrid, SunLines } from './ForecastRows';
import { NoWeather, NowPanel } from './NowPanel';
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

  return (
    <section className="weather-card weather-hours" aria-labelledby="weather-hourly">
      <h2 id="weather-hourly" className="card-title">
        {label.icon && <OwnerIcon name={label.icon} size={18} />}
        {label.title ?? `Next ${hours.length || 12} hours`}
      </h2>
      <HourGrid hours={hours} icon={size.h <= 2 ? 24 : 28} chances={chances} />
      {size.h >= 4 && <SunLines forecast={forecast} />}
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
}) => (
  <section className="weather-card weather-days" aria-labelledby="weather-daily">
    <h2 id="weather-daily" className="card-title">
      {label.icon && <OwnerIcon name={label.icon} size={18} />}
      {label.title ?? '7 days'}
    </h2>
    <DayRows forecast={forecast} minute={minute} dot />
  </section>
);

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
