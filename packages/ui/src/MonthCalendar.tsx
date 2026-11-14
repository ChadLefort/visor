import type { DateValue } from '@internationalized/date';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { FC } from 'react';
import {
  Calendar,
  CalendarCell,
  CalendarGrid,
  type CalendarProps,
  Heading,
} from 'react-aria-components';

import { Button } from './controls';

type MonthCalendarProps = {
  value?: DateValue | null;
  onChange?: (date: DateValue) => void;
  /** Focus the chosen day as the calendar opens, as in a popover. */
  focusOnOpen?: boolean;
  firstDayOfWeek?: CalendarProps<DateValue>['firstDayOfWeek'];
};

/** A month of days to pick from, as date pickers and the calendar's date jump show. */
export const MonthCalendar: FC<MonthCalendarProps> = ({
  value,
  onChange,
  focusOnOpen,
  firstDayOfWeek,
}) => (
  <Calendar
    className="calendar"
    value={value}
    onChange={onChange}
    autoFocus={focusOnOpen}
    firstDayOfWeek={firstDayOfWeek}
  >
    <header>
      <Button className="icon-button" slot="previous" aria-label="Previous month">
        <ChevronLeft size={17} />
      </Button>
      <Heading />
      <Button className="icon-button" slot="next" aria-label="Next month">
        <ChevronRight size={17} />
      </Button>
    </header>
    <CalendarGrid>{(date) => <CalendarCell className="calendar-cell" date={date} />}</CalendarGrid>
  </Calendar>
);
