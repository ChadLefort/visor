import { type CalendarDate, today } from '@internationalized/date';
import { type Reminder, REMINDER_LABELS } from '@visor/shared/calendar';
import type { CalendarInfo } from '@visor/shared/calendar-sources';
import type { Cron } from '@visor/shared/crons';
import { Button } from '@visor/ui/controls';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Bell, BellOff } from 'lucide-react';
import { type FC, useLayoutEffect, useRef, useState } from 'react';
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

import { layout, setFold } from '@/web/preferences/layout';

import {
  type CalendarItem,
  calendarRange,
  type CalendarView as View,
  chipTime,
  daysInRange,
  externalLook,
  isEventItem,
  ITEM_LABELS,
  itemTime,
  runsLabel,
} from './calendar-items';
import { lookStyle } from './calendar-style';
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

// A bell and the event's own lead, shown only where it isn't the default.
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
};

type CalendarAgendaItemProps = Pick<CalendarAgendaProps, 'timeZone' | 'onOpen'> & {
  item: CalendarItem;
};

const CalendarAgendaItem: FC<CalendarAgendaItemProps> = ({ item, timeZone, onOpen }) => {
  const look = externalLook(item);

  return (
    <li>
      <Button
        className="calendar-agenda-item"
        {...{ [VIM.item]: true }}
        data-kind={item.kind}
        data-icon={look ? true : undefined}
        style={look && lookStyle(look)}
        onPress={() => onOpen(item)}
      >
        <span className="calendar-item-symbol">
          <CalendarItemIcon kind={item.kind} icon={look?.icon} />
        </span>
        <span className="calendar-item-copy">
          <strong>{item.title}</strong>
          <span>
            {item.kind === 'home' || item.kind === 'google'
              ? item.event.calendar.name
              : ITEM_LABELS[item.kind]}
            {isEventItem(item) && item.event.location ? ` · ${item.event.location}` : ''}
            {isEventItem(item) && item.reminder && <ReminderMark reminder={item.reminder} />}
            {item.kind === 'run' && item.times && ` · ${runsLabel(item.cron, item.times)}`}
          </span>
        </span>
        <time dateTime={item.at ?? item.day}>{itemTime(item, timeZone)}</time>
      </Button>
      {item.kind === 'run' && item.times && (
        <CalendarRunTimes times={item.times} timeZone={timeZone} />
      )}
    </li>
  );
};

const longDay = (day: CalendarDate, timeZone: string) =>
  day
    .toDate(timeZone)
    .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone });

type CalendarAgendaDayProps = Omit<CalendarAgendaProps, 'days'> & { day: CalendarDate };

const CalendarAgendaDay: FC<CalendarAgendaDayProps> = ({ day, items, timeZone, onOpen }) => {
  const entries = items.filter((item) => item.day === day.toString());
  const label = longDay(day, timeZone);
  const isToday = day.compare(today(timeZone)) === 0;

  return (
    <section
      className="calendar-agenda-day"
      aria-label={label}
      data-empty={entries.length === 0 || undefined}
      data-today={isToday || undefined}
    >
      <h2>
        {isToday && <span>Today</span>}
        <time dateTime={day.toString()}>{label}</time>
      </h2>
      {entries.length ? (
        <ul>
          {entries.map((item) => (
            <CalendarAgendaItem key={item.id} item={item} timeZone={timeZone} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="calendar-empty-day">Nothing scheduled.</p>
      )}
    </section>
  );
};

const CalendarAgenda: FC<CalendarAgendaProps> = ({ days, ...agenda }) => (
  // The day panel beside the grid, or the agenda's days: a pane whose events j and k step through.
  <div className="calendar-agenda" {...{ [VIM.pane]: true, [VIM.list]: true }}>
    {days.length > 1 &&
      !agenda.items.some((item) => days.some((day) => item.day === day.toString())) && (
        <p className="calendar-empty">Nothing planned for these {days.length} days.</p>
      )}
    {days.map((day) => (
      <CalendarAgendaDay key={day.toString()} day={day} {...agenda} />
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
  /** Home Assistant's and Google's calendars that Settings shows, for the filter. */
  calendars: CalendarInfo[];
  /** The crons the filter offers. */
  schedules: Cron[];
};

type CalendarDayChipProps = { item: CalendarItem; timeZone: string; overflow: boolean };

const CalendarDayChip: FC<CalendarDayChipProps> = ({ item, timeZone, overflow }) => {
  const time = chipTime(item, timeZone);
  const look = externalLook(item);

  return (
    <span
      className="calendar-day-item"
      data-kind={item.kind}
      data-icon={look ? true : undefined}
      data-overflow={overflow || undefined}
      style={look && lookStyle(look)}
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

// A month cell shows as many items as fit, and how many more there are beside its date.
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

// The grid's focused day follows the chosen date, and moves on its own as arrow keys do.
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
    // The grid is a pane of its own beside the day panel.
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

type CalendarWeekProps = CalendarDayGridProps & Pick<CalendarAgendaProps, 'onOpen'>;

const CalendarWeek: FC<CalendarWeekProps> = ({ onOpen, ...grid }) => {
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
  ...props
}) => {
  const mobile = useIsMobile();
  const hidden = useStore(layout, (state) => state.calendarDayHidden);
  const { date, view } = props;
  const range = calendarRange(date, view);
  // The month and week sit beside, or on phones above, the chosen day's list.
  const days = view === 'agenda' ? daysInRange(range.start, range.end) : [date];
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
        onDayHidden={(next) => setFold('calendarDayHidden', next)}
      />
      <div className="calendar-content" data-view={view} data-day-hidden={dayHidden || undefined}>
        {view === 'week' && <CalendarWeek {...props} onOpen={onOpen} />}
        {view === 'month' && <CalendarDayGrid {...props} />}
        {!dayHidden && (
          <CalendarAgenda
            days={days}
            items={props.items}
            timeZone={props.timeZone}
            onOpen={onOpen}
          />
        )}
      </div>
    </>
  );
};
