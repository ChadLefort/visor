import { now, toCalendarDateTime } from '@internationalized/date';
import { MAX_CRON_NAME } from '@visor/shared/crons/crons';
import type { CronInput } from '@visor/shared/crons/crons';
import { localTimeZone } from '@visor/shared/time/time-zone';
import type { FC } from 'react';

import { CronEditor } from './CronEditor';

export type ScheduledAgentDialogProps = {
  context: NonNullable<CronInput['context']>;
  name: string;
  prompt?: string;
  project?: string;
  timeZone?: string;
  at?: string;
  onClose: () => void;
};

export const ScheduledAgentDialog: FC<ScheduledAgentDialogProps> = ({
  context,
  name,
  prompt = '',
  project,
  timeZone = localTimeZone(),
  at,
  onClose,
}) => (
  <CronEditor
    template={{
      name: name.slice(0, MAX_CRON_NAME),
      prompt,
      context,
      project,
      timeZone,
      enabled: false,
      schedule: {
        kind: 'once',
        at:
          at ??
          toCalendarDateTime(now(timeZone))
            .add({ days: 1 })
            .set({ hour: 9, minute: 0, second: 0, millisecond: 0 })
            .toString()
            .slice(0, 16),
      },
    }}
    onClose={onClose}
  />
);
