import type { FrameForecast } from '@visor/shared/frame';
import {
  cardBox,
  type CardSize,
  hoursShown,
  nowLook,
  weatherNowVariant,
} from '@visor/shared/frame-cards';
import { sunDown } from '@visor/shared/frame-conditions';
import { backdropFor } from '@visor/shared/frame-weather';

import { rgba } from '../theme/derived';
import { useMinute } from '../time/clock';
import type { CardLabel, CardOpens } from '../today/TodayTab';
import { conditionIcon, conditionLabel, conditionTone, degrees } from '../today/weather';
import { Icon } from '../ui/Icon';
import { OwnerIcon } from '../ui/OwnerIcon';
import { Backdrop } from './Backdrop';
import {
  dayText,
  hourText,
  nextHours,
  nowFoot,
  rainHint,
  readings,
  timeWithPeriod,
  weekBars,
  wet,
} from './forecast';
import { useForecast } from './useForecast';

import './weather.css';

type Now = NonNullable<FrameForecast['now']>;

export const Condition = ({ condition, size = 26 }: { condition: string; size?: number }) => (
  <span
    className={`weather-icon ${conditionTone({ condition })}`}
    role="img"
    aria-label={conditionLabel({ condition })}
  >
    <Icon name={conditionIcon({ condition })} size={size} strokeWidth={size > 48 ? 1.25 : 2} />
  </span>
);

type Look = ReturnType<typeof nowLook>;

// The backdrop's shapes start this far into its 296 px art; the words stay left of them.
const ART_SHAPES_FROM = 86 / 296;

/**
 * How wide the backdrop's art may be at the sky's top right, its shapes clear of the temperature
 * and the condition (about half an em a letter at 22 px). The foot sits under the shapes.
 */
const skyArtWidth = (size: CardSize, look: Look, condition: string) => {
  const { width } = cardBox(size);

  const text = look.pad + Math.max(1.65 * look.temperature, 11 * condition.length) + 16;

  return Math.max(0, Math.min(look.sky * (296 / 200), (width - text) / (1 - ART_SHAPES_FROM)));
};

/**
 * Under a full card's sky, the readings Home Assistant gives: two to a row when there's room,
 * hairlines between the rows, no box around each.
 */
const Readings = ({ now, look }: { now: Now | undefined; look: Look }) => {
  const shown = readings(now).slice(0, look.readings);
  const pad = `calc(${look.pad}px * var(--scale))`;

  return shown.length ? (
    <dl
      className="weather-readings"
      style={{
        gridTemplateColumns: `repeat(${look.perRow}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${Math.ceil(shown.length / look.perRow)}, minmax(0, 1fr))`,
        padding: `0 ${pad} calc(${pad} / 2)`,
      }}
    >
      {shown.map((reading, index) => (
        <div
          key={reading.label}
          className={index < look.perRow ? 'weather-reading' : 'weather-reading has-line'}
        >
          <dt>
            <Icon name={reading.icon} size={18} />
            {reading.label}
          </dt>
          <dd>{reading.value}</dd>
        </div>
      ))}
    </dl>
  ) : null;
};

/**
 * The weather now on its sky, as the full weather's Now card lays it out: the Now label, the
 * temperature and condition, rain to come, then what it feels like and the day's range. The whole
 * card is sky until it's full size, when the readings fill the rest.
 */
const SkyNow = ({
  forecast,
  minute,
  size,
  look,
  over,
}: {
  forecast: FrameForecast;
  minute: number;
  size: CardSize;
  look: Look;
  over: number | undefined;
}) => {
  const now = forecast.now;

  if (!now) return null;

  const pad = `calc(${look.pad}px * var(--scale))`;

  const sky = backdropFor(now.condition, sunDown(forecast.sunrise, forecast.sunset, minute));

  const hint = look.rain ? rainHint(forecast.hourly, minute) : undefined;
  const foot = nowFoot(forecast);

  return (
    <div
      className="weather-sky"
      style={{
        background: over === undefined ? sky.sky : rgba(sky.sky, over),
        padding: pad,
        height:
          weatherNowVariant(size) === 'full' ? `calc(${look.sky}px * var(--scale))` : undefined,
      }}
    >
      <Backdrop art={sky} width={skyArtWidth(size, look, conditionLabel(now))} />
      {look.label && <div className="weather-sky-label">Now</div>}
      <div className="weather-sky-main">
        <div
          className="weather-now-temperature"
          style={{ fontSize: `calc(${look.temperature}px * var(--scale))` }}
        >
          {degrees(now.temperature)}
        </div>
        <div className="weather-sky-condition">{conditionLabel(now)}</div>
        {hint && <div className="weather-sky-rain">{hint}</div>}
      </div>
      {foot.length > 0 && (
        <div className="weather-sky-foot">
          {foot.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * The weather now, by the card's size: the icon and temperature when small; larger, on the
 * condition's sky, with the readings under it once the card is full size. Over the photos the sky
 * is as see-through as the owner's panels, `over`.
 */
export const NowPanel = ({
  forecast,
  minute,
  size,
  over,
}: {
  forecast: FrameForecast;
  minute: number;
  size: CardSize;
  over?: number;
}) => {
  const look = nowLook(size);
  const now = forecast.now;
  const variant = weatherNowVariant(size);

  return (
    <section
      className={`weather-card weather-now is-${variant}`}
      aria-label="Now"
      style={{
        padding: now && variant !== 'small' ? 0 : `calc(${look.pad}px * var(--scale))`,
      }}
    >
      {!now ? (
        <p className="weather-quiet">Home Assistant isn't sending the conditions now.</p>
      ) : variant === 'small' ? (
        <div className="weather-now-top">
          <Condition condition={now.condition} size={look.icon} />
          <div
            className="weather-now-temperature"
            style={{ fontSize: `calc(${look.temperature}px * var(--scale))` }}
          >
            {degrees(now.temperature)}
          </div>
        </div>
      ) : (
        <>
          <SkyNow forecast={forecast} minute={minute} size={size} look={look} over={over} />
          {variant === 'full' && <Readings now={now} look={look} />}
        </>
      )}
    </section>
  );
};

/**
 * The next hours, as many as fit across, each a column: its time, sky, temperature and, from three
 * rows high, the chance of rain; sunrise and sunset under them from four rows high.
 */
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

  const sun =
    size.h >= 4
      ? [
          forecast.sunrise && `Sunrise ${timeWithPeriod(new Date(forecast.sunrise))}`,
          forecast.sunset && `Sunset ${timeWithPeriod(new Date(forecast.sunset))}`,
        ].filter(Boolean)
      : [];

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

/** The week: each day's rain chance and its low to high on one bar for the week, now on today's. */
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

/** Over the whole card, a tap that opens the full weather. */
const OpenWeather = ({ opens }: { opens: CardOpens }) => (
  <button
    type="button"
    className="weather-open"
    aria-label="Full forecast"
    onClick={() => opens.onView({ tab: opens.tab, today: { kind: 'weather', id: 'now' } })}
  />
);

/** Says calmly that there is no weather yet, in whichever weather card shows it. */
export const NoWeather = () => (
  <section className="weather-card weather-empty" aria-label="Weather">
    <Icon name="cloud" size={48} strokeWidth={1.25} />
    <h2>No weather yet</h2>
    <p>It shows here once Home Assistant has a weather entity.</p>
  </section>
);

/** The weather now card, from Home Assistant's weather entity as Visor sends it. */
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

/** The next hours card. Nothing on it moves. */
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

/** The 7 days card. */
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
