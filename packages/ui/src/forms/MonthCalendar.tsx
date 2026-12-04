import type { DateValue } from '@internationalized/date';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { FC } from 'react';
import { Calendar, CalendarCell, CalendarGrid, Heading } from 'react-aria-components';
import type { CalendarProps } from 'react-aria-components';

import { useBottomSheetReady } from '../bottom-sheet/bottom-sheet-state';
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
}) => {
  const calendar = useRef<HTMLDivElement>(null);
  const sheetReady = useBottomSheetReady();

  useEffect(() => {
    if (focusOnOpen && sheetReady) {
      calendar.current
        ?.querySelector<HTMLElement>('[role="grid"] [tabindex="0"]')
        ?.focus({ preventScroll: true });
    }
  }, [focusOnOpen, sheetReady]);

  return (
    <Calendar
      ref={calendar}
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
      <CalendarGrid>
        {(date) => <CalendarCell className="calendar-cell" date={date} />}
      </CalendarGrid>
    </Calendar>
  );
};
