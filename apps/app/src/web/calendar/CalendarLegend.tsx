import type { CalendarInfo } from '@visor/shared/calendar-sources';
import type { Cron } from '@visor/shared/crons';
import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { ListFilter } from 'lucide-react';
import type { FC } from 'react';
import { DialogTrigger } from 'react-aria-components';

import { FILTER_KINDS, type FilterKind, useHidden } from './calendar-filter';
import { ITEM_LABELS } from './calendar-items';
import { CalendarFilterPanel } from './CalendarFilterPanel';
import { CalendarItemIcon } from './CalendarItemIcon';

const CalendarKindList: FC<{ kinds: FilterKind[] }> = ({ kinds }) => (
  <ul className="calendar-legend" aria-label="Calendar item types">
    {kinds.map((kind) => (
      <li key={kind} data-kind={kind}>
        <CalendarItemIcon kind={kind} />
        {ITEM_LABELS[kind]}
      </li>
    ))}
  </ul>
);

type CalendarLegendProps = {
  /** Home Assistant's and Google's calendars that Settings shows. */
  calendars: CalendarInfo[];
  schedules: Cron[];
};

// An inline row of kinds where the header has room, and a button that opens the key as a filter.
export const CalendarLegend: FC<CalendarLegendProps> = ({ calendars, schedules }) => {
  const filter = useHidden();

  const hidden =
    FILTER_KINDS.filter((kind) => filter.kinds.has(kind)).length +
    calendars.filter(
      (calendar) => filter.calendars.has(calendar.key) || filter.calendars.has(calendar.source),
    ).length +
    schedules.filter((cron) => filter.crons.has(cron.id)).length;

  return (
    <div className="calendar-key">
      <CalendarKindList kinds={FILTER_KINDS.filter((kind) => !filter.kinds.has(kind))} />
      <DialogTrigger>
        <TooltipTrigger>
          {/* One button either way, so the popover hands focus back to it after a change. */}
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
    </div>
  );
};
