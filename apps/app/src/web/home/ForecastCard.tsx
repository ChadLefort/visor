import { cardBox, hoursShown } from '@visor/frame-shared/layout/cards';
import type { HomeWeatherShows } from '@visor/shared/home/home-cards';
import type { FC, ReactNode } from 'react';

import { useForecast } from './forecast';
import { ReadingBones } from './home-bones';
import type { HomeCardInfo } from './home-card-kinds';
import { roomIn, useHomeCardSize } from './home-card-size';
import { HomeCard } from './HomeCard';
import type { weatherCondition } from './weather';

import './assets/home-forecast.css';

const degrees = (value: number) => `${Math.round(value)}°`;

const hour = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

type Slot = { key: string; label: string; condition: string; value: string; rain?: number };

const slotsOf = (
  forecast: NonNullable<ReturnType<typeof useForecast>['data']>,
  shows: 'hourly' | 'daily',
  stacked: boolean,
): Slot[] =>
  shows === 'hourly'
    ? forecast.hourly.map((item) => ({
        key: item.at,
        label: hour.format(new Date(item.at)),
        condition: item.condition,
        value: degrees(item.temperature),
        rain: item.precipitation,
      }))
    : forecast.daily.map((day, index) => ({
        key: day.date,
        // A date alone reads as midnight UTC; noon keeps it on its own day everywhere.
        label: index === 0 ? 'Today' : weekday.format(new Date(`${day.date}T12:00`)),
        condition: day.condition,
        value: (stacked ? [day.high, day.low] : [day.high])
          .flatMap((value) => (value === undefined ? [] : [degrees(value)]))
          .join(' '),
        rain: day.precipitation,
      }));

const partsFor = (room: number) => ({
  stacked: room >= 45,
  sky: room >= 72,
  rain: room >= 98,
  large: room >= 150,
});

type Conditions = typeof weatherCondition;

type SlotViewProps = { slot: Slot; parts: ReturnType<typeof partsFor>; sky: Conditions };

const SlotView: FC<SlotViewProps> = ({ slot, parts, sky }) => {
  const { icon: Sky, words } = sky(slot.condition);

  return (
    <li
      className="home-slot"
      data-stacked={parts.stacked || undefined}
      data-large={parts.large || undefined}
    >
      <span className="home-slot-label">{slot.label}</span>
      {parts.sky && <Sky size={parts.large ? 32 : 22} aria-hidden="true" />}
      <span className="sr-only">{words}</span>
      <strong>{slot.value}</strong>
      {parts.rain && slot.rain !== undefined && (
        <span className="home-slot-rain">{Math.round(slot.rain)}%</span>
      )}
    </li>
  );
};

type ForecastCardProps = {
  shows: Exclude<HomeWeatherShows, 'now'>;
  connected: boolean;
  /**
   * Its name and icon, each condition's icon and words, and what it says with no forecast, from
   * Home's own chunk: a card that loads on its own imports no icons, so it can't change which
   * pages Lucide's icons load with.
   */
  info: HomeCardInfo;
  sky: Conditions;
  empty: ReactNode;
};

export const ForecastCard: FC<ForecastCardProps> = ({ shows, connected, info, sky, empty }) => {
  const size = useHomeCardSize();
  const { data, isPending } = useForecast(connected);
  const { title, icon } = info;
  const waiting = connected && isPending;
  const parts = partsFor(size.h === 1 ? 0 : roomIn(size));

  const width = cardBox(size).width - 40;
  const hours = hoursShown(size);

  const many =
    shows === 'hourly'
      ? parts.stacked
        ? hours
        : Math.min(hours, Math.max(3, Math.floor(width / 64)))
      : Math.min(7, Math.max(2, Math.floor(width / 72)));

  return (
    <HomeCard title={title} icon={icon} busy={waiting} reading>
      {waiting ? (
        <ReadingBones />
      ) : data ? (
        <ol
          className="home-slots"
          aria-label={shows === 'hourly' ? 'Next hours' : 'Next days'}
          style={{ gridTemplateColumns: `repeat(${many}, minmax(0, 1fr))` }}
        >
          {slotsOf(data, shows, parts.stacked)
            .slice(0, many)
            .map((slot) => (
              <SlotView key={slot.key} slot={slot} parts={parts} sky={sky} />
            ))}
        </ol>
      ) : (
        empty
      )}
    </HomeCard>
  );
};
