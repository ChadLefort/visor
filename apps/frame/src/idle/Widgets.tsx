import type { FrameCard, FrameToday } from '@visor/shared/frame';
import {
  type CardSize,
  eventsVariant,
  needsVariant,
  nowLook,
  titled,
  weatherNowVariant,
} from '@visor/shared/frame-cards';
import { type CSSProperties, type ReactNode, useId } from 'react';

import { fitted, gridArea, useLayout } from '../data/layout';
import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { clockText, dateText, shortDateText, timeText, untilText } from '../time/format';
import { startsSoon, todaysEvents } from '../today/agenda';
import { dueLineText } from '../today/due-line';
import { InstanceBadge } from '../today/InstanceBadge';
import { type CardLabel, CardTitle, NextUp } from '../today/TodayTab';
import { conditionIcon, conditionTone, degrees, weatherSummary } from '../today/weather';
import type { IconName } from '../ui/Icon';
import { Sentinel } from '../ui/Sentinel';
import { Stale } from '../ui/Stale';
import { WeatherIcon } from '../ui/WeatherIcon';
import { useForecast } from '../weather/useForecast';
import { NowPanel } from '../weather/WeatherCards';
import { usePanelLook } from './panel';

import './widgets.css';

type CardProps = {
  size: CardSize;
  label: CardLabel;
  style: CSSProperties;
  /** How opaque the owner's panels are, from 0 to 1. */
  opacity: number;
};

/** The weather line: the icon, the temperature and the day's summary. */
const WeatherLine = () => {
  const weather = useFrame('today')?.weather;

  if (!weather) return null;

  return (
    <div className="clock-card-weather">
      <span className={`clock-card-icon ${conditionTone(weather)}`}>
        <WeatherIcon name={conditionIcon(weather)} />
      </span>
      <span>
        <span className="strong">{degrees(weather.temperature)}</span> {weatherSummary(weather)}
      </span>
    </div>
  );
};

/**
 * The time as large as the card allows, the date under it (short in a narrow card), and from three
 * rows high the weather line, as it always was.
 */
const ClockCard = ({ size, style }: CardProps) => {
  const minute = useMinute();
  const now = new Date(minute);

  return (
    <div className="widget clock-card" style={style}>
      <div className="clock-card-time">{clockText(now)}</div>
      {size.h >= 2 && (
        <div className="clock-card-date">{size.w >= 4 ? dateText(now) : shortDateText(now)}</div>
      )}
      {size.h >= 3 && <WeatherLine />}
      <Stale />
    </div>
  );
};

/**
 * The weather now as the tab's card draws it at this size, its sky as see-through as the panels;
 * under a full card's sky the panel's ground holds the readings.
 */
const WeatherCard = ({ size, style, opacity }: CardProps) => {
  const forecast = useForecast();
  const minute = useMinute();

  if (!forecast?.now) return null;

  const variant = weatherNowVariant(size);

  // The panel's own ground starts under the sky, which is the whole of a medium card.
  const ground =
    variant === 'small'
      ? '0px'
      : variant === 'full'
        ? `calc(${nowLook(size).sky}px * var(--scale))`
        : '100%';

  return (
    <div
      className="widget weather-widget"
      style={{ ...style, '--ground-top': ground } as CSSProperties}
    >
      <NowPanel forecast={forecast} minute={minute} size={size} over={opacity} />
    </div>
  );
};

/** A list card over the photos: its title from two rows high, then as many whole rows as fit. */
const ListCard = ({
  size,
  label,
  style,
  icon,
  name,
  aside,
  children,
}: Pick<CardProps, 'size' | 'label' | 'style'> & {
  icon?: IconName;
  name: string;
  aside?: ReactNode;
  children: ReactNode;
}) => {
  const id = useId();
  const named = titled(size);

  return (
    <section
      className="widget list-widget"
      style={style}
      aria-labelledby={named ? id : undefined}
      aria-label={named ? undefined : (label.title ?? name)}
    >
      {named && (
        <div className="list-widget-head">
          <CardTitle id={id} label={label} icon={icon}>
            {name}
          </CardTitle>
          {aside}
        </div>
      )}
      <div className="widget-rows">{children}</div>
    </section>
  );
};

/**
 * Today's events still to come, as the tab's card shows them at this size: the next one big with
 * the day as a line under it from 8 by 4, else a list of them.
 */
const EventsCard = ({ size, label, style }: CardProps) => {
  const minute = useMinute();
  const now = new Date(minute);
  const events = todaysEvents(useFrame('today')?.events ?? [], minute);

  if (eventsVariant(size) === 'next')
    return <NextUp label={label} className="widget next-up" style={style} />;

  if (!events.length) return null;

  return (
    <ListCard size={size} label={label} style={style} icon="calendar" name="Today">
      {events.map((event) => (
        <div key={event.id} className="row">
          <span className="row-time mono">
            {event.allDay ? 'All day' : timeText(new Date(event.start), now)}
          </span>
          <span className="row-title">{event.title}</span>
          {startsSoon(event, minute) && (
            <span className="row-end">{untilText(Date.parse(event.start) - minute)}</span>
          )}
        </div>
      ))}
    </ListCard>
  );
};

/** The open to-dos in Visor's order, overdue first and undated last, each with when it's due under it. */
const TodosCard = ({ size, label, style }: CardProps) => {
  const minute = useMinute();
  const todos = (useFrame('today')?.todos ?? []).filter(({ done }) => !done);

  if (!todos.length) return null;

  return (
    <ListCard size={size} label={label} style={style} icon="check" name="To-dos">
      {todos.map((todo) => {
        const due = dueLineText(todo.due, todo.overdue, new Date(minute));

        return (
          <div key={todo.id} className="widget-todo">
            <span className={todo.overdue ? 'todo-box' : 'todo-box is-quiet'} />
            <span className="todo-text">
              <span className="todo-title">{todo.title}</span>
              {due && (
                <span className={todo.overdue ? 'todo-due is-warning' : 'todo-due'}>{due}</span>
              )}
            </span>
          </div>
        );
      })}
    </ListCard>
  );
};

type Need = FrameToday['needs'][number];

const NeedRow = ({ need }: { need: Need }) => (
  <div className="need">
    <div className="need-text">
      <div className="need-title">{need.title}</div>
      {(need.ref || need.detail) && (
        <div className="need-meta">
          {need.instance && <InstanceBadge instance={need.instance} small />}
          {need.ref && <span className="mono">{need.ref}</span>}
          {need.detail && <span>{need.detail}</span>}
        </div>
      )}
    </div>
  </div>
);

/**
 * What needs the owner: a pill with Sentinel and how many, or from 4 by 3 their titles as the
 * tab's rows, without the buttons, since a tap here wakes the frame.
 */
const NeedsCard = ({ size, label, style }: CardProps) => {
  const today = useFrame('today');
  const count = today?.needsCount ?? 0;

  if (count < 1) return null;

  if (needsVariant(size) === 'list')
    return (
      <ListCard
        size={size}
        label={label}
        style={style}
        name="Needs you"
        aside={<span className="count">{count}</span>}
      >
        {(today?.needs ?? []).map((need) => (
          <NeedRow key={need.id} need={need} />
        ))}
      </ListCard>
    );

  return (
    <div className="needs-pill" style={style}>
      <Sentinel size={32} />
      <span className="dot is-warning" />
      <span>{count === 1 ? '1 needs you' : `${count} need you`}</span>
    </div>
  );
};

const IDLE_CARDS: Partial<Record<FrameCard['kind'], (props: CardProps) => ReactNode>> = {
  clock: ClockCard,
  'weather-now': WeatherCard,
  events: EventsCard,
  todos: TodosCard,
  needs: NeedsCard,
};

/**
 * The owner's cards over the photos, each at its place on the 16 by 10 grid and drawing what its
 * size allows, as the tabs' cards do: the time, the weather, what's next, the to-dos and what
 * needs the owner. Each sits on a panel of the theme's background, as see-through as the owner
 * chose, the photo behind it blurred when they asked; one with nothing to show steps aside.
 */
export const Widgets = () => {
  const layout = useLayout();
  const look = usePanelLook();

  if (!layout.idle.length) return null;

  return (
    <div className="frame-grid widgets" style={look.vars}>
      {layout.idle.map((card) => {
        const Card = IDLE_CARDS[card.kind];
        const size = fitted(card, false);

        return Card ? (
          <Card
            key={card.id}
            size={size}
            label={{ title: card.title, icon: card.icon }}
            style={{ ...gridArea(size), ...look.blur }}
            opacity={look.opacity}
          />
        ) : null;
      })}
    </div>
  );
};
