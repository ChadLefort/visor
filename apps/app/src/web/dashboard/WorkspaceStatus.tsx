import type { Dashboard } from '@visor/shared/home/dashboard';
import type { AttentionItem, Need } from '@visor/shared/needs-you/listed-needs';
import { displayTime } from '@visor/shared/time/display-time';
import { IconButton } from '@visor/ui/controls/controls';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { Activity, GitBranch, LogOut, Radio, Search, ShieldCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import type { useSignOut } from '~/web/auth/useSignOut';
import { openPaletteForTouch } from '~/web/commands/CommandPalette';
import { useConnectionHealth } from '~/web/data/connection-health';
import type { ConnectionHealth } from '~/web/data/connection-health';
import type { useEventStream } from '~/web/data/event-stream';
import { Notifications } from '~/web/notifications/Notifications';
import { useOpenNotification } from '~/web/notifications/useNotificationNavigation';
import { NewPaneButton } from '~/web/panes/window/NewPaneButton';
import { useWorking } from '~/web/tickets/attention';
import { AttentionMenu } from '~/web/tickets/AttentionMenu';
import { useNeeds } from '~/web/tickets/needs-you';
import { NeedsMenu } from '~/web/tickets/NeedsMenu';

const DOWN_LABELS = { reconnecting: 'Reconnecting...', offline: 'Offline, retrying' };

type ConnectionStateProps = { connection: ReturnType<typeof useEventStream> };

// Says nothing new for a moment's drop; the page polls meanwhile, so nothing is lost.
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

/** Phones have no room in the top bar, so a drop that lasts floats over it instead of moving the page. */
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
      {/* Phones have no ⌘P, so the palette gets a button, and a pull down the top bar. */}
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

type SummaryBadgeProps = {
  icon: LucideIcon;
  label: string;
  /** The label's plural ending, kept in place but unseen for one, so the chip never changes width. */
  plural?: string;
  loaded: boolean;
} & ({ title: string; items: AttentionItem[] } | { needs: Need[] });

const SummaryBadge: FC<SummaryBadgeProps> = ({ icon: Icon, label, plural, loaded, ...list }) => {
  const count = 'needs' in list ? list.needs.length : list.items.length;

  const content = (
    <>
      <Icon size={17} />
      {/* Until the first load, a count would read as a real zero, so it holds its place. */}
      <strong>{loaded ? count : <Bone width="1ch" />}</strong>
      <span>
        {label}
        {plural && (
          <span className="summary-badge-plural" data-hidden={count === 1 || undefined}>
            {plural}
          </span>
        )}
      </span>
    </>
  );

  if (!count) return <div className="summary-badge">{content}</div>;

  const button = <Button className="summary-badge">{content}</Button>;

  if ('needs' in list) {
    return (
      <NeedsMenu needs={list.needs} placement="bottom start">
        {button}
      </NeedsMenu>
    );
  }

  return (
    <AttentionMenu title={list.title} items={list.items}>
      {button}
    </AttentionMenu>
  );
};

export const DevelopmentOverview = ({ dashboard }: { dashboard?: Dashboard }) => {
  const working = useWorking(dashboard);
  const needs = useNeeds().all;
  const jira = dashboard?.jira;

  return (
    <section className="workspace-summary" aria-label="Development overview">
      <SummaryBadge
        icon={Activity}
        label="active run"
        plural="s"
        loaded={Boolean(dashboard)}
        title="Active runs"
        items={working}
      />
      <SummaryBadge icon={ShieldCheck} label="need you" loaded={Boolean(dashboard)} needs={needs} />
      {/* Only a server that watches Jira says so; one that doesn't has nothing to show. */}
      {jira?.enabled && (
        <div className="jira-summary">
          <GitBranch size={17} />
          <span>{jira.baseline ? 'Jira watcher active' : 'Jira watcher initializing'}</span>
        </div>
      )}
      {jira?.enabled && jira.lastPoll && (
        <time dateTime={jira.lastPoll}>Last poll {displayTime(jira.lastPoll)}</time>
      )}
    </section>
  );
};
