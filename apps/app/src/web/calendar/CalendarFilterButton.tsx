import type { CalendarInfo } from '@visor/shared/calendar/calendar-sources';
import type { Cron } from '@visor/shared/crons/crons';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ListFilter } from 'lucide-react';
import type { FC } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';

import { FILTER_KINDS, useHidden } from './calendar-filter';
import { CalendarFilterPanel } from './CalendarFilterPanel';

type CalendarFilterButtonProps = {
  calendars: CalendarInfo[];
  schedules: Cron[];
};

export const CalendarFilterButton: FC<CalendarFilterButtonProps> = ({ calendars, schedules }) => {
  const filter = useHidden();

  const hidden =
    FILTER_KINDS.filter((kind) => filter.kinds.has(kind)).length +
    calendars.filter(
      (calendar) => filter.calendars.has(calendar.key) || filter.calendars.has(calendar.source),
    ).length +
    schedules.filter((cron) => filter.crons.has(cron.id)).length;

  return (
    <DialogTrigger>
      <TooltipTrigger>
        <Button
          className={
            hidden
              ? 'button button-quiet calendar-filter-trigger'
              : 'icon-button calendar-filter-trigger'
          }
          aria-label={hidden ? `Calendar filter, ${hidden} hidden` : 'Calendar filter'}
        >
          <ListFilter size={18} aria-hidden="true" />
          {hidden > 0 && <span aria-hidden="true">{hidden} hidden</span>}
        </Button>
        <Tooltip placement="bottom">Calendar filter</Tooltip>
      </TooltipTrigger>
      <ResponsivePopover
        title="Calendar filter"
        className="popover calendar-key-popover"
        dialogClassName="calendar-key-dialog"
        placement="bottom end"
      >
        <CalendarFilterPanel calendars={calendars} schedules={schedules} hidden={hidden} />
      </ResponsivePopover>
    </DialogTrigger>
  );
};
