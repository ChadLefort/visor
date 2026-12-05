import { today } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import { REMINDER_LABELS } from '@visor/shared/calendar/calendar';
import type { Reminder } from '@visor/shared/calendar/calendar';
import type { CalendarInfo } from '@visor/shared/calendar/calendar-sources';
import { calendarRange, chipTime } from '@visor/shared/calendar/calendar-view';
import type { CalendarView as View } from '@visor/shared/calendar/calendar-view';
import type { Cron } from '@visor/shared/crons/crons';
import { Button } from '@visor/ui/controls/controls';
import { slideSideColumn } from '@visor/ui/controls/disclosure-motion';
import { Bone, lineWidth, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Bell, BellOff } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';
import {
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarGridHeader,
  CalendarHeaderCell,
  Heading,
  I18nProvider,
} from 'react-aria-components';
import { useStore } from 'zustand';

import { layout, setFold } from '~/web/preferences/layout';

import { useAgendaBones, useRememberAgenda } from './agenda-shape';
import {
  continues,
  daysInRange,
  externalLook,
  isEventItem,
  ITEM_LABELS,
  itemTime,
} from './calendar-items';
import type { CalendarItem } from './calendar-items';
import { kindStyle, lookStyle } from './calendar-style';
import { CalendarHeader } from './CalendarHeader';
import { CalendarItemIcon } from './CalendarItemIcon';
import { CalendarRunTimes } from './CalendarRunTimes';
import './assets/calendar.css';

const SHORT_REMINDERS: Record<Reminder, string> = {
  none: 'Off',
  start: 'Start',
  '5m': '5m',
  '10m': '10m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1h',
  '2h': '2h',
  '1d': '1d',
};

type ReminderMarkProps = { reminder: Reminder; short?: boolean };

const ReminderMark: FC<ReminderMarkProps> = ({ reminder, short }) => {
  const Icon = reminder === 'none' ? BellOff : Bell;
  const label = reminder === 'none' ? 'No reminder' : `Reminder ${REMINDER_LABELS[reminder]}`;

  return (
    <span className="calendar-reminder" aria-label={label} role="img">
      <Icon size={12} aria-hidden="true" />
      <span aria-hidden="true">
        {short ? SHORT_REMINDERS[reminder] : REMINDER_LABELS[reminder].replace(' before', '')}
      </span>
    </span>
  );
};

type CalendarAgendaProps = {
  days: CalendarDate[];
  items: CalendarItem[];
  timeZone: string;
  onOpen: (item: CalendarItem) => void;
  loading?: boolean;
};

type CalendarAgendaItemProps = Pick<CalendarAgendaProps, 'timeZone' | 'onOpen'> & {
  item: CalendarItem;
};

// The title has the row's whole width and the time leads the line under it, so a narrow day panel
// keeps whole words.
const CalendarAgendaItem: FC<CalendarAgendaItemProps> = ({ item, timeZone, onOpen }) => {
  const look = externalLook(item);

  return (
    <li>
      <Button
        className="calendar-agenda-item"
        {...{ [VIM.item]: true }}
        data-kind={item.kind}
        data-icon={look ? true : undefined}
        style={look ? lookStyle(look) : kindStyle(item.kind)}
        onPress={() => onOpen(item)}
      >
        <span className="calendar-item-symbol">
          <CalendarItemIcon kind={item.kind} icon={look?.icon} />
        </span>
        <span className="calendar-item-copy">
          <strong>{item.title}</strong>
          <span className="calendar-item-meta">
            <time dateTime={item.at ?? item.day}>{itemTime(item, timeZone)}</time>
            <span className="calendar-item-details">
              {' · '}
              {item.kind === 'home' || item.kind === 'google'
                ? item.event.calendar.name
                : ITEM_LABELS[item.kind]}
              {isEventItem(item) && item.event.location ? ` · ${item.event.location}` : ''}
              {isEventItem(item) && item.reminder && <ReminderMark reminder={item.reminder} />}
              {item.kind === 'run' && item.runs && ` · ${item.runs.label}`}
            </span>
          </span>
        </span>
      </Button>
      {item.kind === 'run' && item.runs && (
        <CalendarRunTimes times={item.runs.times} timeZone={timeZone} />
      )}
    </li>
  );
};

const longDay = (day: CalendarDate, timeZone: string) =>
  day
    .toDate(timeZone)
    .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone });

const CalendarAgendaBones: FC = () => {
  const rows = useAgendaBones();

  return (
    <ul {...skeleton('Loading events')}>
      {rows.map((height, row) => (
        <li key={row} style={{ ...wave(row), ...(height ? { blockSize: height } : {}) }}>
          <span className="calendar-agenda-item">
            <span className="calendar-item-symbol">
              <Bone width={18} height={18} className="bone-round" />
            </span>
            <span className="calendar-item-copy">
              <Bone width={lineWidth(row)} />
              <Bone width="60%" />
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
};

type CalendarAgendaDayProps = Omit<CalendarAgendaProps, 'days'> & {
  day: CalendarDate;
  first: boolean;
};

const FirstDayEvents: FC<
  Pick<CalendarAgendaDayProps, 'timeZone' | 'onOpen'> & { entries: CalendarItem[] }
> = ({ entries, timeZone, onOpen }) => {
  const list = useRef<HTMLUListElement>(null);

  useRememberAgenda(list, entries.map(({ id }) => id).join('\n'));

  return <DayEvents list={list} entries={entries} timeZone={timeZone} onOpen={onOpen} />;
};

type DayEventsProps = Pick<CalendarAgendaDayProps, 'timeZone' | 'onOpen'> & {
  entries: CalendarItem[];
  list?: RefObject<HTMLUListElement | null>;
};

const DayEvents: FC<DayEventsProps> = ({ entries, timeZone, onOpen, list }) =>
  entries.length ? (
    <ul ref={list}>
      {entries.map((item) => (
        <CalendarAgendaItem key={item.id} item={item} timeZone={timeZone} onOpen={onOpen} />
      ))}
    </ul>
  ) : (
    <p className="calendar-empty-day">Nothing scheduled.</p>
  );

const CalendarAgendaDay: FC<CalendarAgendaDayProps> = ({
  day,
  first,
  items,
  timeZone,
  onOpen,
  loading,
}) => {
  const entries = items.filter((item) => item.day === day.toString());
  const label = longDay(day, timeZone);
  const isToday = day.compare(today(timeZone)) === 0;

  return (
    <section
      className="calendar-agenda-day"
      aria-label={label}
      data-empty={(!loading && entries.length === 0) || undefined}
      data-today={isToday || undefined}
    >
      <h2>
        {isToday && <span>Today</span>}
        <time dateTime={day.toString()}>{label}</time>
      </h2>
      {loading ? (
        <CalendarAgendaBones />
      ) : first ? (
        <FirstDayEvents entries={entries} timeZone={timeZone} onOpen={onOpen} />
      ) : (
        <DayEvents entries={entries} timeZone={timeZone} onOpen={onOpen} />
      )}
    </section>
  );
};

const CalendarAgenda: FC<CalendarAgendaProps> = ({ days, ...agenda }) => (
  <div className="calendar-agenda" {...{ [VIM.pane]: true, [VIM.list]: true }}>
    {days.length > 1 &&
      !agenda.loading &&
      !agenda.items.some((item) => days.some((day) => item.day === day.toString())) && (
        <p className="calendar-empty">Nothing planned for these {days.length} days.</p>
      )}
    {days.map((day, index) => (
      <CalendarAgendaDay key={day.toString()} day={day} first={index === 0} {...agenda} />
    ))}
  </div>
);

type CalendarViewProps = {
  date: CalendarDate;
  view: View;
  timeZone: string;
  items: CalendarItem[];
  onDate: (date: string) => void;
  onView: (view: View) => void;
  onOpen: (item: CalendarItem) => void;
  onCreate: () => void;
  calendars: CalendarInfo[];
  schedules: Cron[];
  loading?: boolean;
};

type CalendarDayChipProps = { item: CalendarItem; timeZone: string; overflow: boolean };

const CalendarDayChip: FC<CalendarDayChipProps> = ({ item, timeZone, overflow }) => {
  const time = chipTime(item.at, continues(item, timeZone), timeZone);
  const look = externalLook(item);

  return (
    <span
      className="calendar-day-item"
      data-kind={item.kind}
      data-icon={look ? true : undefined}
      data-overflow={overflow || undefined}
      style={look ? lookStyle(look) : kindStyle(item.kind)}
      title={`${itemTime(item, timeZone)} · ${item.title}${item.kind === 'home' || item.kind === 'google' ? ` · ${item.event.calendar.name}` : ''}`}
    >
      {look && <CalendarItemIcon kind={item.kind} icon={look.icon} size={12} />}
      {time && <span className="calendar-day-time">{time}</span>}
      <span className="calendar-day-title">{item.title}</span>
      {isEventItem(item) && item.reminder && <ReminderMark reminder={item.reminder} short />}
    </span>
  );
};

// How many of a list's chips fit in it whole, as it resizes. The rest stay laid out, unseen, so the
// next measure still finds them.
const useFittingChips = (count: number) => {
  const ref = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(count);

  useLayoutEffect(() => {
    const list = ref.current;

    if (!list) return;

    const fit = () => {
      const box = list.getBoundingClientRect();

      const first = [...list.children].findIndex((chip) => {
        const { bottom, right } = chip.getBoundingClientRect();

        return bottom > box.bottom + 0.5 || right > box.right + 0.5;
      });

      setFits(first < 0 ? list.children.length : first);
    };

    const observer = new ResizeObserver(fit);

    fit();
    observer.observe(list);

    return () => observer.disconnect();
  }, [count]);

  return { ref, fits: Math.min(fits, count) };
};

type CalendarMonthCellProps = { day: CalendarDate; items: CalendarItem[]; timeZone: string };

const CalendarMonthCell: FC<CalendarMonthCellProps> = ({ day, items, timeZone }) => {
  const entries = items.filter((item) => item.day === day.toString());
  const { ref, fits } = useFittingChips(entries.length);
  const more = entries.length - fits;

  return (
    <CalendarCell className="calendar-month-cell" date={day}>
      {({ formattedDate }) => (
        <>
          <span className="calendar-day-head">
            <span className="calendar-day-number">{formattedDate}</span>
            {more > 0 && <span className="calendar-more">+{more} more</span>}
          </span>
          <span ref={ref} className="calendar-day-items">
            {entries.map((item, index) => (
              <CalendarDayChip
                key={item.id}
                item={item}
                timeZone={timeZone}
                overflow={index >= fits}
              />
            ))}
          </span>
        </>
      )}
    </CalendarCell>
  );
};

type CalendarDayGridProps = Pick<CalendarViewProps, 'date' | 'view' | 'items' | 'onDate'> & {
  timeZone: string;
};

const CalendarWeekRow: FC<{ date: CalendarDate }> = ({ date }) => {
  const range = calendarRange(date, 'week');

  return (
    <>
      <CalendarGridHeader>
        {(day) => <CalendarHeaderCell>{day}</CalendarHeaderCell>}
      </CalendarGridHeader>
      <tbody>
        <tr>
          {daysInRange(range.start, range.end).map((day) => (
            <CalendarCell className="calendar-month-cell" date={day} key={day.toString()}>
              <span className="calendar-day-number">{day.day}</span>
            </CalendarCell>
          ))}
        </tr>
      </tbody>
    </>
  );
};

const useFocusedDay = (date: CalendarDate) => {
  const [focused, setFocused] = useState(date);
  const [previousDate, setPreviousDate] = useState(date);

  if (date.compare(previousDate) !== 0) {
    setPreviousDate(date);
    setFocused(date);
  }

  return [focused, setFocused] as const;
};

const CalendarDayGrid: FC<CalendarDayGridProps> = ({ date, view, items, timeZone, onDate }) => {
  const [focused, setFocused] = useFocusedDay(date);

  return (
    <Calendar
      className={`calendar-month calendar-${view}`}
      {...{ [VIM.pane]: true }}
      aria-label="Choose a day"
      value={date}
      onChange={(next) => onDate(next.toString())}
      focusedValue={focused}
      onFocusChange={(next) => {
        // Keep focus synchronous while Router replaces the date search parameter.
        setFocused(next);
        onDate(next.toString());
      }}
      firstDayOfWeek="mon"
      visibleDuration={view === 'week' ? { weeks: 1 } : { months: 1 }}
    >
      <Heading className="sr-only" />
      <CalendarGrid weekdayStyle="short">
        {view === 'week' ? (
          <CalendarWeekRow date={date} />
        ) : (
          (day) => <CalendarMonthCell day={day} items={items} timeZone={timeZone} />
        )}
      </CalendarGrid>
    </Calendar>
  );
};

type CalendarWeekProps = CalendarDayGridProps & Pick<CalendarAgendaProps, 'onOpen' | 'loading'>;

const CalendarWeek: FC<CalendarWeekProps> = ({ onOpen, loading, ...grid }) => {
  const range = calendarRange(grid.date, 'week');

  return (
    <div className="calendar-week-board">
      {/* Week-range alignment follows the locale, not the grid's firstDayOfWeek. */}
      <I18nProvider locale="en-GB">
        <CalendarDayGrid {...grid} />
      </I18nProvider>
      <div className="calendar-week-columns">
        <CalendarAgenda
          days={daysInRange(range.start, range.end)}
          items={grid.items}
          timeZone={grid.timeZone}
          onOpen={onOpen}
          loading={loading}
        />
      </div>
    </div>
  );
};

export const CalendarView: FC<CalendarViewProps> = ({
  onView,
  onOpen,
  onCreate,
  calendars,
  schedules,
  loading,
  ...props
}) => {
  const mobile = useIsMobile();
  const hidden = useStore(layout, (state) => state.calendarDayHidden);
  const content = useRef<HTMLDivElement>(null);
  const { date, view } = props;
  const range = calendarRange(date, view);

  // The month and week sit beside, or on phones above, the chosen day's list. A loading agenda
  // holds only its first day, so the days after it arrive below rather than push in.
  const days =
    view === 'agenda'
      ? daysInRange(range.start, range.end).slice(0, loading ? 1 : undefined)
      : [date];

  // Only the panel beside them folds away; phones keep it below and the agenda is all days.
  const dayHidden = hidden && !mobile && view !== 'agenda';

  return (
    <>
      <CalendarHeader
        date={date}
        view={view}
        timeZone={props.timeZone}
        mobile={mobile}
        calendars={calendars}
        schedules={schedules}
        onDate={props.onDate}
        onView={onView}
        onCreate={onCreate}
        dayHidden={mobile ? undefined : hidden}
        onDayHidden={(next) =>
          slideSideColumn(content.current, next, () => setFold('calendarDayHidden', next))
        }
      />
      <div
        ref={content}
        className="calendar-content"
        data-view={view}
        data-day-hidden={dayHidden || undefined}
      >
        {view === 'week' && <CalendarWeek {...props} onOpen={onOpen} loading={loading} />}
        {view === 'month' && <CalendarDayGrid {...props} />}
        {!dayHidden && (
          <CalendarAgenda
            days={days}
            items={props.items}
            timeZone={props.timeZone}
            onOpen={onOpen}
            loading={loading}
          />
        )}
      </div>
    </>
  );
};
