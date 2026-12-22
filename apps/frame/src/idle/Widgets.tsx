import { clockText, timeText, untilText } from '@visor/frame-shared/devices/format';
import {
  eventsVariant,
  needsVariant,
  nowLook,
  titled,
  weatherNowVariant,
} from '@visor/frame-shared/layout/cards';
import type { CardSize } from '@visor/frame-shared/layout/cards';
import type { FrameCard, FrameToday } from '@visor/frame-shared/wire/frame';
import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { gridArea, useLayout } from '../data/layout';
import { useFrame } from '../data/store';
import { useMinute } from '../time/clock';
import { dateText, shortDateText } from '../time/format';
import { startsSoon, todaysEvents } from '../today/agenda';
import { dueLineText } from '../today/due-line';
import { InstanceBadge } from '../today/InstanceBadge';
import { CardTitle, NextUp } from '../today/TodayTab';
import type { CardLabel } from '../today/TodayTab';
import { conditionIcon, conditionTone, degrees, weatherSummary } from '../today/weather';
import type { IconName } from '../ui/Icon';
import { Mascot } from '../ui/Mascot';
import { Stale } from '../ui/Stale';
import { WeatherIcon } from '../ui/WeatherIcon';
import { NowPanel } from '../weather/NowPanel';
import { useForecast } from '../weather/useForecast';
import { usePanelLook } from './panel';

import './widgets.css';

type CardProps = {
  size: CardSize;
  label: CardLabel;
  style: CSSProperties;
  opacity: number;
};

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

const WeatherCard = ({ size, style, opacity }: CardProps) => {
  const forecast = useForecast();
  const minute = useMinute();

  if (!forecast?.now) return null;

  const variant = weatherNowVariant(size);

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

const EventsCard = ({ size, label, style }: CardProps) => {
  const minute = useMinute();
  const now = new Date(minute);
  const events = todaysEvents(useFrame('today')?.events ?? [], minute);

  if (eventsVariant(size) === 'next') {
    return <NextUp label={label} className="widget next-up" style={style} />;
  }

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

const TodosCard = ({ size, label, style }: CardProps) => {
  const minute = useMinute();
  const todos = (useFrame('today')?.todos ?? []).filter(({ done }) => !done);

  if (!todos.length) return null;

  return (
    <ListCard size={size} label={label} style={style} icon="check" name="Todos">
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

const NeedsCard = ({ size, label, style }: CardProps) => {
  const today = useFrame('today');
  const count = today?.needsCount ?? 0;

  if (count < 1) return null;

  if (needsVariant(size) === 'list') {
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
  }

  return (
    <div className="needs-pill" style={style}>
      <Mascot size={32} />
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

export const Widgets = () => {
  const layout = useLayout();
  const look = usePanelLook();

  if (!layout.idle.length) return null;

  return (
    <div className="frame-grid widgets" style={look.vars}>
      {layout.idle.map((card) => {
        const Card = IDLE_CARDS[card.kind];

        return Card ? (
          <Card
            key={card.id}
            size={card}
            label={{ title: card.title, icon: card.icon }}
            style={{ ...gridArea(card), ...look.blur }}
            opacity={look.opacity}
          />
        ) : null;
      })}
    </div>
  );
};
