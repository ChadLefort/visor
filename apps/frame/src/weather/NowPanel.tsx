import type { FrameForecast } from '@visor/shared/frame/frame';
import { cardBox, nowLook, weatherNowVariant } from '@visor/shared/frame/frame-cards';
import type { CardSize } from '@visor/shared/frame/frame-cards';
import { sunDown } from '@visor/shared/frame/frame-conditions';
import { rainHint } from '@visor/shared/frame/frame-forecast';
import { backdropFor, FRAME_BACKDROP_SIZE } from '@visor/shared/frame/frame-weather';

import { rgba } from '../theme/derived';
import { conditionIcon, conditionLabel, conditionTone, degrees } from '../today/weather';
import { Icon } from '../ui/Icon';
import { Backdrop } from './Backdrop';
import { hourText, nowFoot, readings } from './forecast';

import './weather.css';

type Now = NonNullable<FrameForecast['now']>;

type Look = ReturnType<typeof nowLook>;

const scaled = (px: number) => `calc(${px}px * var(--scale))`;

export const Condition = ({ condition, size = 26 }: { condition: string; size?: number }) => (
  <span
    className={`weather-icon ${conditionTone({ condition })}`}
    role="img"
    aria-label={conditionLabel({ condition })}
  >
    <Icon name={conditionIcon({ condition })} size={size} strokeWidth={size > 48 ? 1.25 : 2} />
  </span>
);

export const NoWeather = () => (
  <section className="weather-card weather-empty" aria-label="Weather">
    <Icon name="cloud" size={48} strokeWidth={1.25} />
    <h2>No weather yet</h2>
    <p>It shows here once Home Assistant has a weather entity.</p>
  </section>
);

// Clear of the temperature and condition (about half an em per letter at 22 px); the foot sits under the shapes.
const skyArtWidth = (size: CardSize, look: Look, condition: string) => {
  const { width } = cardBox(size);

  const text = look.pad + Math.max(1.65 * look.temperature, 11 * condition.length) + 16;

  return Math.max(
    0,
    Math.min(
      (look.sky * FRAME_BACKDROP_SIZE.width) / FRAME_BACKDROP_SIZE.height,
      (width - text) / (1 - FRAME_BACKDROP_SIZE.artLeft / FRAME_BACKDROP_SIZE.width),
    ),
  );
};

const Readings = ({ now, look }: { now: Now | undefined; look: Look }) => {
  const shown = readings(now).slice(0, look.readings);
  const pad = scaled(look.pad);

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

  const pad = scaled(look.pad);

  const sky = backdropFor(now.condition, sunDown(forecast.sunrise, forecast.sunset, minute));

  const hint = look.rain
    ? rainHint(forecast.hourly, minute, (at) => hourText(new Date(at)))
    : undefined;

  const foot = nowFoot(forecast);

  return (
    <div
      className="weather-sky"
      style={{
        background: over === undefined ? sky.sky : rgba(sky.sky, over),
        padding: pad,
        height: weatherNowVariant(size) === 'full' ? scaled(look.sky) : undefined,
      }}
    >
      <Backdrop art={sky} width={skyArtWidth(size, look, conditionLabel(now))} />
      {look.label && <div className="weather-sky-label">Now</div>}
      <div className="weather-sky-main">
        <div className="weather-now-temperature" style={{ fontSize: scaled(look.temperature) }}>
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
        padding: now && variant !== 'small' ? 0 : scaled(look.pad),
      }}
    >
      {!now ? (
        <p className="weather-quiet">Home Assistant isn't sending the conditions now.</p>
      ) : variant === 'small' ? (
        <div className="weather-now-top">
          <Condition condition={now.condition} size={look.icon} />
          <div className="weather-now-temperature" style={{ fontSize: scaled(look.temperature) }}>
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
