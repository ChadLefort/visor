import type { CalendarInfo } from '@visor/shared/calendar/calendar-sources';
import type { Cron } from '@visor/shared/crons/crons';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { ListFilter } from 'lucide-react';
import type { FC } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';

import { FILTER_KINDS, useHidden } from './calendar-filter';
import type { FilterKind } from './calendar-filter';
import { ITEM_LABELS } from './calendar-items';
import { kindStyle } from './calendar-style';
import { CalendarFilterPanel } from './CalendarFilterPanel';
import { CalendarItemIcon } from './CalendarItemIcon';

const CalendarKindList: FC<{ kinds: FilterKind[] }> = ({ kinds }) => (
  <ul className="calendar-legend" aria-label="Calendar item types">
    {kinds.map((kind) => (
      <li key={kind} data-kind={kind} style={kindStyle(kind)}>
        <CalendarItemIcon kind={kind} />
        {ITEM_LABELS[kind]}
      </li>
    ))}
  </ul>
);

type CalendarLegendProps = {
  calendars: CalendarInfo[];
  schedules: Cron[];
};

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
