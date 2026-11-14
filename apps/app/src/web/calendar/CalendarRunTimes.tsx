import { Button } from '@visor/ui/controls';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';
import { Disclosure, DisclosurePanel } from 'react-aria-components';

import { clockTime } from './calendar-items';

type CalendarRunTimesProps = { times: string[]; timeZone: string };

/** The times of a day's collapsed runs, folded away until asked for. */
export const CalendarRunTimes: FC<CalendarRunTimesProps> = ({ times, timeZone }) => (
  <Disclosure className="calendar-run-times">
    <Button slot="trigger" className="button button-quiet">
      <ChevronRight size={16} aria-hidden="true" />
      {times.length} run times
    </Button>
    <DisclosurePanel>
      <ul>
        {times.map((at) => (
          <li key={at}>
            <time dateTime={at}>{clockTime(at, timeZone)}</time>
          </li>
        ))}
      </ul>
    </DisclosurePanel>
  </Disclosure>
);
