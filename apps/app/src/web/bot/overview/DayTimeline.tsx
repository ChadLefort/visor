import { BOT_MARK_LABELS, BOT_MARK_STATES, BOT_SLOT_MINUTES } from '@visor/shared/bot/overview';
import type { BotDay, BotMark } from '@visor/shared/bot/overview';
import { displayClock, displayHour } from '@visor/shared/time/display-time';
import type { CSSProperties, FC } from 'react';

import { useNow } from '~/web/shared/useNow';

import '../assets/day-timeline.css';

const HOUR = 3_600_000;
const MOST_TICKS = 6;
const LAST_TICK_ROOM = 1.5;

const scaleOf = ({ start, end }: BotDay) => {
  const from = Date.parse(start);
  const length = Date.parse(end) - from;

  return {
    from,
    length,
    at: (time: number) => `${((time - from) / length) * 100}%`,
    slot: `${((BOT_SLOT_MINUTES * 60_000) / length) * 100}%`,
  };
};

type Scale = ReturnType<typeof scaleOf>;

const markTitle = ({ at, state, count }: BotMark) =>
  `${displayClock(at)}: ${BOT_MARK_LABELS[state]}${count > 1 ? `, ${count} times` : ''}`;

const summary = (name: string, marks: readonly BotMark[]) => {
  const counts = BOT_MARK_STATES.flatMap((state) => {
    const count = marks.filter((mark) => mark.state === state).length;

    return count ? [`${BOT_MARK_LABELS[state].toLowerCase()} ${count}`] : [];
  });

  return `${name}: ${counts.join(', ')}`;
};

const ticksOf = ({ from, length }: Scale) => {
  const step = Math.max(1, Math.ceil(length / HOUR / MOST_TICKS)) * HOUR;

  return Array.from({ length: MOST_TICKS + 1 }, (_, at) => from + at * step).filter(
    (tick) => tick <= from + length - HOUR * LAST_TICK_ROOM,
  );
};

const placed = (left: string, width?: string): CSSProperties => ({ left, width });

type DayMarksProps = { name: string; marks: readonly BotMark[]; scale: Scale };

const DayMarks: FC<DayMarksProps> = ({ name, marks, scale }) => (
  <div className="day-marks" role="img" aria-label={summary(name, marks)}>
    {marks.map((mark) => (
      <span
        key={mark.at}
        className="day-mark"
        data-state={mark.state}
        style={placed(scale.at(Date.parse(mark.at)), scale.slot)}
        title={markTitle(mark)}
      />
    ))}
  </div>
);

export const DayLegend: FC<{ day: BotDay }> = ({ day }) => {
  const shown = new Set(day.rows.flatMap(({ marks }) => marks.map(({ state }) => state)));

  return (
    <ul className="day-legend" aria-hidden="true">
      {BOT_MARK_STATES.filter((state) => shown.has(state)).map((state) => (
        <li key={state}>
          <span className="day-swatch" data-state={state} />
          {BOT_MARK_LABELS[state]}
        </li>
      ))}
    </ul>
  );
};

type DayTimelineProps = { day: BotDay; named?: boolean };

export const DayTimeline: FC<DayTimelineProps> = ({ day, named = true }) => {
  const now = useNow();
  const scale = scaleOf(day);
  const showNow = now >= scale.from && now <= scale.from + scale.length;

  return (
    <div className="day" data-named={named || undefined}>
      <div className="day-now" aria-hidden="true">
        {showNow && <span style={placed(scale.at(now))}>{displayClock(now)}</span>}
      </div>
      <div className="day-line" aria-hidden="true">
        {showNow && <span style={placed(scale.at(now))} />}
      </div>
      {day.rows.map(({ id, name, marks }) => (
        <div key={id} className="day-row">
          {named && <span className="day-name">{name}</span>}
          <DayMarks name={name} marks={marks} scale={scale} />
        </div>
      ))}
      <div className="day-hours" aria-hidden="true">
        {ticksOf(scale).map((tick) => (
          <span key={tick} style={placed(scale.at(tick))}>
            {displayHour(tick)}
          </span>
        ))}
      </div>
    </div>
  );
};
