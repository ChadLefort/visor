import type { Cron } from '@visor/shared/crons/crons';
import { preloadable } from '@visor/ui/preloadable';
import { Clock } from 'lucide-react';
import { Suspense, useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useStartNewChat } from '~/web/chats/hooks';
import { nextLabel } from '~/web/crons/next-run';
import type { ScheduledAgentDialogProps } from '~/web/crons/ScheduledAgentDialog';
import { useDashboard } from '~/web/data/dashboard';
import { StartChatPicker } from '~/web/panels/StartChatPicker';

import './assets/planning.css';

const ScheduledAgentDialog = preloadable(() =>
  import('~/web/crons/ScheduledAgentDialog').then((module) => module.ScheduledAgentDialog),
);

const CronEditor = preloadable(() =>
  import('~/web/crons/CronEditor').then((module) => module.CronEditor),
);

type AgentRowProps = {
  sourceId: string;
  scheduleId?: string;
  schedule: Omit<ScheduledAgentDialogProps, 'onClose'>;
  isDisabled?: boolean;
  startsChat?: boolean;
};

export const AgentRow: FC<AgentRowProps> = ({
  sourceId,
  scheduleId = sourceId,
  schedule,
  isDisabled,
  startsChat = true,
}) => {
  const dashboard = useDashboard().data;
  const startNew = useStartNewChat();
  const [scheduling, setScheduling] = useState(false);
  const [editing, setEditing] = useState<Cron>();

  const schedules = (dashboard?.crons ?? []).filter(
    (cron) =>
      cron.context?.todoIds?.includes(scheduleId) || cron.context?.eventIds?.includes(scheduleId),
  );

  return (
    <div className="item-agent" role="group" aria-label="Agent work">
      {startsChat && (
        <StartChatPicker
          projects={dashboard?.projects ?? []}
          isDisabled={isDisabled}
          onStart={(project) => startNew(project, sourceId)}
        />
      )}
      {schedules.map((cron) => (
        <Button
          key={cron.id}
          className="filter-chip property-chip item-schedule"
          onPress={() => setEditing(cron)}
        >
          <Clock size={15} aria-hidden="true" />
          <span>{cron.name}</span>
          <span className="item-schedule-next">· {nextLabel(cron)}</span>
        </Button>
      ))}
      <Button className="button" onPress={() => setScheduling(true)}>
        <Clock size={15} aria-hidden="true" />
        Do on a schedule
      </Button>
      <Suspense fallback={null}>
        {scheduling && <ScheduledAgentDialog {...schedule} onClose={() => setScheduling(false)} />}
        {editing && <CronEditor cron={editing} onClose={() => setEditing(undefined)} />}
      </Suspense>
    </div>
  );
};
