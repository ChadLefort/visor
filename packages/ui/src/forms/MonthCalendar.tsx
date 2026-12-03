import type { DateValue } from '@internationalized/date';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { FC } from 'react';
import { Calendar, CalendarCell, CalendarGrid, Heading } from 'react-aria-components';
import type { CalendarProps } from 'react-aria-components';

import { Button } from '../controls/controls';

type MonthCalendarProps = {
  value?: DateValue | null;
  onChange?: (date: DateValue) => void;
  focusOnOpen?: boolean;
  firstDayOfWeek?: CalendarProps<DateValue>['firstDayOfWeek'];
};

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
