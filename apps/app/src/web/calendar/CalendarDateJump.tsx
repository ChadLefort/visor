import type { CalendarDate } from '@internationalized/date';
import { Button } from '@visor/ui/controls';
import { MonthCalendar } from '@visor/ui/MonthCalendar';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ChevronDown } from 'lucide-react';
import { type FC, type Ref, useState } from 'react';
import { DialogTrigger } from 'react-aria-components';

type CalendarDateJumpProps = {
  date: CalendarDate;
  /** The period on screen, which the button shows. */
  label: string;
  onDate: (date: string) => void;
  ref?: Ref<HTMLButtonElement>;
};

/** The period's title, opening a month to pick a day from; picking one goes there and closes. */
export const CalendarDateJump: FC<CalendarDateJumpProps> = ({ date, label, onDate, ref }) => {
  const [open, setOpen] = useState(false);

  return (
    <DialogTrigger isOpen={open} onOpenChange={setOpen}>
      <Button
        ref={ref}
        className="button button-quiet calendar-title"
        aria-label={`${label}, jump to date`}
      >
        <span>{label}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </Button>
      <ResponsivePopover
        title="Jump to date"
        className="popover calendar-popover calendar-jump"
        dialogClassName="calendar-dialog"
        placement="bottom start"
      >
        <MonthCalendar
          value={date}
          focusOnOpen
          firstDayOfWeek="mon"
          onChange={(next) => {
            setOpen(false);
            onDate(next.toString());
          }}
        />
      </ResponsivePopover>
    </DialogTrigger>
  );
};
