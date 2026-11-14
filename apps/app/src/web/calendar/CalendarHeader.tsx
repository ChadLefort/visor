import { type CalendarDate, isSameMonth, today } from '@internationalized/date';
import type { CalendarInfo } from '@visor/shared/calendar-sources';
import type { Cron } from '@visor/shared/crons';
import { Button, IconButton } from '@visor/ui/controls';
import { ChevronLeft, ChevronRight, PanelRightClose, PanelRightOpen, Plus } from 'lucide-react';
import { type FC, useRef } from 'react';
import { Radio, RadioGroup } from 'react-aria-components';

import { calendarRange, type CalendarView as View, periodLabel } from './calendar-items';
import { CalendarDateJump } from './CalendarDateJump';
import { CalendarLegend } from './CalendarLegend';

const VIEW_LABELS = { month: 'Month', week: 'Week', agenda: 'Agenda' } as const;

type CalendarViewSelectionProps = { view: View; onView: (view: View) => void; mobile: boolean };

const CalendarViewSelection: FC<CalendarViewSelectionProps> = ({ view, onView, mobile }) => (
  <RadioGroup
    className="calendar-view-selection"
    aria-label="Calendar view"
    value={view}
    onChange={(next) => {
      if (next === 'month' || next === 'week' || next === 'agenda') onView(next);
    }}
  >
    <div className="segmented">
      {(mobile ? (['agenda', 'month'] as const) : (['month', 'week', 'agenda'] as const)).map(
        (option) => (
          <Radio className="segment" value={option} key={option}>
            {VIEW_LABELS[option]}
          </Radio>
        ),
      )}
    </div>
  </RadioGroup>
);

// The month view counts only its own month, not the neighbours' days at its edges.
const showsDay = (day: CalendarDate, date: CalendarDate, view: View) => {
  if (view === 'month') return isSameMonth(day, date);

  const { start, end } = calendarRange(date, view);

  return day.compare(start) >= 0 && day.compare(end) < 0;
};

type CalendarHeaderProps = {
  date: CalendarDate;
  view: View;
  timeZone: string;
  mobile: boolean;
  calendars: CalendarInfo[];
  schedules: Cron[];
  onDate: (date: string) => void;
  onView: (view: View) => void;
  onCreate: () => void;
  /** Whether the chosen day's panel is hidden, or undefined on phones, which keep it below. */
  dayHidden?: boolean;
  onDayHidden: (hidden: boolean) => void;
};

export const CalendarHeader: FC<CalendarHeaderProps> = ({
  date,
  view,
  timeZone,
  mobile,
  calendars,
  schedules,
  onDate,
  onView,
  onCreate,
  dayHidden,
  onDayHidden,
}) => {
  const title = useRef<HTMLButtonElement>(null);
  const label = periodLabel(date, view);
  const period = view === 'month' ? 'month' : 'week';
  const now = today(timeZone);

  const move = (direction: number) =>
    onDate(date.add(view === 'month' ? { months: direction } : { days: 7 * direction }).toString());

  return (
    <header className="calendar-header">
      <h1 className="sr-only">Calendar</h1>
      <span className="sr-only" aria-live="polite">
        {label}
      </span>
      <CalendarDateJump ref={title} date={date} label={label} onDate={onDate} />
      <IconButton
        label={`Previous ${period}`}
        className="calendar-previous"
        onPress={() => move(-1)}
      >
        <ChevronLeft size={19} />
      </IconButton>
      <IconButton label={`Next ${period}`} className="calendar-next" onPress={() => move(1)}>
        <ChevronRight size={19} />
      </IconButton>
      <div className="calendar-header-tools">
        {!showsDay(now, date, view) && (
          <Button
            className="button button-quiet"
            onPress={() => {
              // Today leaves once it's showing, so focus goes to the title rather than nowhere.
              title.current?.focus();
              onDate(now.toString());
            }}
          >
            Today
          </Button>
        )}
        <CalendarLegend calendars={calendars} schedules={schedules} />
      </div>
      <CalendarViewSelection view={view} onView={onView} mobile={mobile} />
      {dayHidden !== undefined && (
        <IconButton
          label={dayHidden ? 'Show day panel' : 'Hide day panel'}
          className="calendar-day-toggle"
          // The agenda has no panel, but the button keeps its place so the views don't move.
          data-unused={view === 'agenda' || undefined}
          aria-expanded={!dayHidden}
          onPress={() => onDayHidden(!dayHidden)}
        >
          {dayHidden ? <PanelRightOpen size={19} /> : <PanelRightClose size={19} />}
        </IconButton>
      )}
      <IconButton
        label="New event"
        className="calendar-new"
        aria-haspopup="dialog"
        onPress={onCreate}
      >
        <Plus size={20} aria-hidden="true" />
      </IconButton>
    </header>
  );
};
