import type { Dashboard } from '@visor/shared/home/dashboard';
import { displayTime } from '@visor/shared/time/display-time';
import { IconButton } from '@visor/ui/controls/controls';
import { GitBranch, LogOut, Radio, Search } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import type { useSignOut } from '~/web/auth/useSignOut';
import { openPaletteForTouch } from '~/web/commands/CommandPalette';
import { useConnectionHealth } from '~/web/data/connection-health';
import type { ConnectionHealth } from '~/web/data/connection-health';
import type { useEventStream } from '~/web/data/event-stream';
import { Notifications } from '~/web/notifications/Notifications';
import { useOpenNotification } from '~/web/notifications/useNotificationNavigation';
import { NewPaneButton } from '~/web/panes/window/NewPaneButton';

const DOWN_LABELS = { reconnecting: 'Reconnecting...', offline: 'Offline, retrying' };

type ConnectionStateProps = { connection: ReturnType<typeof useEventStream> };

const connectionLabel = (
  health: ConnectionHealth,
  connection: ConnectionStateProps['connection'],
) => {
  if (health !== 'live') return DOWN_LABELS[health];

  return connection === 'connecting' ? 'Connecting...' : 'Connected';
};

const ConnectionState: FC<ConnectionStateProps> = ({ connection }) => {
  const health = useConnectionHealth();

  return (
    <span className={`connection-state ${health === 'live' ? 'connected' : ''}`} role="status">
      <Radio size={15} />
      {connectionLabel(health, connection)}
    </span>
  );
};

export const ConnectionPill: FC = () => {
  const health = useConnectionHealth();

  if (health === 'live') return null;

  return (
    <span className="connection-pill" role="status" data-health={health}>
      <Radio size={14} aria-hidden="true" />
      {DOWN_LABELS[health]}
    </span>
  );
};

type WorkspaceActionsProps = ConnectionStateProps & {
  dashboard?: Dashboard;
  canLogout: boolean;
  logout: ReturnType<typeof useSignOut>;
  children?: ReactNode;
};

export const WorkspaceActions: FC<WorkspaceActionsProps> = ({
  connection,
  dashboard,
  canLogout,
  logout,
  children,
}) => {
  const openNotification = useOpenNotification();

  return (
    <div className="topbar-actions" data-topbar-actions>
      <ConnectionState connection={connection} />
      <IconButton
        label="Command palette"
        className="mobile-palette-trigger"
        onPress={openPaletteForTouch}
      >
        <Search size={18} />
      </IconButton>
      <NewPaneButton />
      <Notifications dashboard={dashboard} onOpen={openNotification} />
      {children}
      {canLogout && (
        <IconButton label="Sign out" onPress={() => logout.mutate()} isDisabled={logout.isPending}>
          <LogOut size={18} />
        </IconButton>
      )}
    </div>
  );
};

export const JiraWatcher: FC<{ jira: Dashboard['jira'] }> = ({ jira }) => {
  if (!jira.enabled) return null;

  return (
    <section className="jira-watcher" aria-label="Jira watcher">
      <span>
        <GitBranch size={15} />
        {jira.baseline ? 'Jira watcher active' : 'Jira watcher initializing'}
      </span>
      {jira.lastPoll && (
        <time dateTime={jira.lastPoll}>Last poll {displayTime(jira.lastPoll)}</time>
      )}
    </section>
  );
};
