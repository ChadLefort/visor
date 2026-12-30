import { hoursShown } from '@visor/frame-shared/layout/cards';
import type { CardSize } from '@visor/frame-shared/layout/cards';
import type { FrameForecast } from '@visor/frame-shared/wire/frame';
import type { ReactNode } from 'react';

import { useMinute } from '../time/clock';
import type { CardLabel, CardOpens } from '../today/TodayTab';
import { OwnerIcon } from '../ui/OwnerIcon';
import { DayRows, HourGrid, SunLines } from './ForecastRows';
import { nextHours } from './hours';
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

const OpensWeather = ({
  opens,
  children,
}: {
  opens: CardOpens;
  children: (forecast: FrameForecast, minute: number) => ReactNode;
}) => {
  const forecast = useForecast();
  const minute = useMinute();

  if (!forecast) return <NoWeather />;

  return (
    <div className="weather-opens">
      {children(forecast, minute)}
      <button
        type="button"
        className="weather-open"
        aria-label="Full forecast"
        onClick={() => opens.onView({ tab: opens.tab, today: { kind: 'weather', id: 'now' } })}
      />
    </div>
  );
};

export const WeatherNow = ({ size, opens }: { size: CardSize; opens: CardOpens }) => (
  <OpensWeather opens={opens}>
    {(forecast, minute) => <NowPanel forecast={forecast} minute={minute} size={size} />}
  </OpensWeather>
);

export const WeatherHours = ({
  size,
  opens,
  ...label
}: CardLabel & { size: CardSize; opens: CardOpens }) => (
  <OpensWeather opens={opens}>
    {(forecast, minute) => <Hours forecast={forecast} minute={minute} size={size} label={label} />}
  </OpensWeather>
);

export const WeatherDays = ({ opens, ...label }: CardLabel & { opens: CardOpens }) => (
  <OpensWeather opens={opens}>
    {(forecast, minute) => <Days forecast={forecast} minute={minute} label={label} />}
  </OpensWeather>
);
