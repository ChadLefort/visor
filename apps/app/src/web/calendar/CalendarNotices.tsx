import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import type { FC } from 'react';

import type { useCalendarData } from './useCalendarData';

type CalendarNoticesProps = Pick<
  ReturnType<typeof useCalendarData>,
  'events' | 'planned' | 'dashboard' | 'selected' | 'search' | 'change'
>;

export const CalendarNotices: FC<CalendarNoticesProps> = ({
  events,
  planned,
  dashboard,
  selected,
  search,
  change,
}) => (
  <>
    {(events.error || planned.error || dashboard.error) && (
      <ErrorNotice>
        {errorText(events.error ?? planned.error ?? dashboard.error)}
        <Button
          className="button button-quiet"
          isDisabled={events.isFetching || planned.isFetching || dashboard.isFetching}
          onPress={() => {
            void events.refetch();
            void planned.refetch();
            void dashboard.refetch();
          }}
        >
          Retry calendar
        </Button>
      </ErrorNotice>
    )}
    {/* Heard, not seen: the agenda's bones show it, and a line here would push the grid down. */}
    {events.isPending && (
      <p className="sr-only" role="status">
        Loading calendar…
      </p>
    )}
    {events.data?.homeError && <ErrorNotice>{events.data.homeError}</ErrorNotice>}
    {events.data?.googleError && <ErrorNotice>{events.data.googleError}</ErrorNotice>}
    {selected.error && search.event && (
      <ErrorNotice>
        {errorText(selected.error)}
        <Button
          className="button button-quiet"
          onPress={() => {
            void selected.refetch();
          }}
        >
          Retry event
        </Button>
        <Button className="button button-quiet" onPress={() => change({ event: undefined })}>
          Dismiss
        </Button>
      </ErrorNotice>
    )}
  </>
);
