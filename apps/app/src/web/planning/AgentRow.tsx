import type { Cron } from '@visor/shared/crons';
import { Button, IconButton } from '@visor/ui/controls';
import { preloadable } from '@visor/ui/preloadable';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Clock, MoreHorizontal } from 'lucide-react';
import { type FC, type ReactNode, Suspense, useState } from 'react';
import { Menu, MenuItem, MenuTrigger } from 'react-aria-components';

import { useStartNewChat } from '@/web/chats/hooks';
import { nextLabel } from '@/web/crons/next-run';
import type { ScheduledAgentDialogProps } from '@/web/crons/ScheduledAgentDialog';
import { useDashboard } from '@/web/data/dashboard';
import { StartChatPicker } from '@/web/panels/ConversationPickers';

import './assets/planning.css';

const ScheduledAgentDialog = preloadable(() =>
  import('@/web/crons/ScheduledAgentDialog').then((module) => module.ScheduledAgentDialog),
);

const CronEditor = preloadable(() =>
  import('@/web/crons/CronEditor').then((module) => module.CronEditor),
);

type AgentRowProps = {
  /** The to-do or event a new chat starts linked to. */
  sourceId: string;
  /** What schedules name it by when that isn't `sourceId`: a repeating to-do's series. */
  scheduleId?: string;
  /** What a new schedule starts from: its context, name and time. */
  schedule: Omit<ScheduledAgentDialogProps, 'onClose'>;
  isDisabled?: boolean;
  /** "Do with an agent", a new chat linked to it; a to-do has Start in its place. */
  startsChat?: boolean;
  /** More ways to get it done, as menu items after "Do on a schedule". */
  menu?: ReactNode;
  onMenu?: (key: string) => void;
  children?: ReactNode;
};

type MoreWaysProps = { menu?: ReactNode; onAction: (key: string) => void };

const MoreWays: FC<MoreWaysProps> = ({ menu, onAction }) => (
  <MenuTrigger>
    <IconButton label="More ways to do it">
      <MoreHorizontal size={18} />
    </IconButton>
    <ResponsivePopover title="More ways to do it" className="popover" placement="bottom end">
      <Menu aria-label="More ways to do it" onAction={(key) => onAction(String(key))}>
        <MenuItem id="schedule">Do on a schedule</MenuItem>
        {menu}
      </Menu>
    </ResponsivePopover>
  </MenuTrigger>
);

/**
 * What an agent can do for a to-do or event, in one row: a chat linked to it, the schedules that
 * run with it as context, and more behind a menu. Each uses the chats and crons Visor already has.
 */
export const AgentRow: FC<AgentRowProps> = ({
  sourceId,
  scheduleId = sourceId,
  schedule,
  isDisabled,
  startsChat = true,
  menu,
  onMenu,
  children,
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
          label="Do with an agent"
          trigger="button"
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
      <MoreWays
        menu={menu}
        onAction={(key) => (key === 'schedule' ? setScheduling(true) : onMenu?.(key))}
      />
      {children}
      <Suspense fallback={null}>
        {scheduling && <ScheduledAgentDialog {...schedule} onClose={() => setScheduling(false)} />}
        {editing && <CronEditor cron={editing} onClose={() => setEditing(undefined)} />}
      </Suspense>
    </div>
  );
};
