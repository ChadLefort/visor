import { today } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import type { CalendarInfo } from '@visor/shared/calendar/calendar-sources';
import { periodLabel, showsDay } from '@visor/shared/calendar/calendar-view';
import type { CalendarView as View } from '@visor/shared/calendar/calendar-view';
import type { Cron } from '@visor/shared/crons/crons';
import { IconButton } from '@visor/ui/controls/controls';
import { Segmented } from '@visor/ui/controls/Segmented';
import { ChevronLeft, ChevronRight, PanelRightClose, PanelRightOpen, Plus } from 'lucide-react';
import { useRef } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { PageBar } from '~/web/panels/PageBar';

import { CalendarDateJump } from './CalendarDateJump';
import { CalendarFilterButton } from './CalendarFilterButton';

const MONTH = { id: 'month', label: 'Month' } as const;
const AGENDA = { id: 'agenda', label: 'Agenda' } as const;
const VIEWS = [MONTH, { id: 'week', label: 'Week' }, AGENDA] as const;
const MOBILE_VIEWS = [AGENDA, MONTH] as const;

type CalendarViewSelectionProps = { view: View; onView: (view: View) => void; mobile: boolean };

const CalendarViewSelection: FC<CalendarViewSelectionProps> = ({ view, onView, mobile }) => (
  <Segmented<View>
    className="calendar-view-selection"
    aria-label="Calendar view"
    options={mobile ? MOBILE_VIEWS : VIEWS}
    value={view}
    onChange={onView}
  />
);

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
    <PageBar
      title="Calendar"
      titleId="calendar-title"
      actions={
        <>
          <CalendarFilterButton calendars={calendars} schedules={schedules} />
          {dayHidden !== undefined && view !== 'agenda' && (
            <IconButton
              label={dayHidden ? 'Show day panel' : 'Hide day panel'}
              className="calendar-day-toggle"
              aria-expanded={!dayHidden}
              onPress={() => onDayHidden(!dayHidden)}
            >
              {dayHidden ? <PanelRightOpen size={18} /> : <PanelRightClose size={18} />}
            </IconButton>
          )}
          <Button className="button button-primary" aria-haspopup="dialog" onPress={onCreate}>
            <Plus size={16} aria-hidden="true" />
            New event
          </Button>
        </>
      }
    >
      <CalendarViewSelection view={view} onView={onView} mobile={mobile} />
      <CalendarDateJump ref={title} date={date} label={label} onDate={onDate} />
      <div className="tool-capsule">
        <IconButton label={`Previous ${period}`} onPress={() => move(-1)}>
          <ChevronLeft size={18} />
        </IconButton>
        <IconButton label={`Next ${period}`} onPress={() => move(1)}>
          <ChevronRight size={18} />
        </IconButton>
      </div>
      {!showsDay(now, date, view) && (
        <Button
          className="button button-quiet"
          onPress={() => {
            title.current?.focus();
            onDate(now.toString());
          }}
        >
          Today
        </Button>
      )}
      <span className="sr-only" aria-live="polite">
        {label}
      </span>
    </PageBar>
  );
};
