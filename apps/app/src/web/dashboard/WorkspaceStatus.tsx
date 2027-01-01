import type { Dashboard } from '@visor/shared/home/dashboard';
import { IconButton } from '@visor/ui/controls/controls';
import { LogOut, Radio, Search } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import type { useSignOut } from '~/web/auth/useSignOut';
import { openPaletteForTouch } from '~/web/commands/CommandPalette';
import { useConnectionHealth } from '~/web/data/connection-health';
import { Notifications } from '~/web/notifications/Notifications';
import { useOpenNotification } from '~/web/notifications/useNotificationNavigation';
import { NewPaneButton } from '~/web/panes/window/NewPaneButton';

const DOWN_LABELS = { reconnecting: 'Reconnecting...', offline: 'Offline, retrying' };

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

type WorkspaceActionsProps = {
  dashboard?: Dashboard;
  canLogout: boolean;
  logout: ReturnType<typeof useSignOut>;
  children?: ReactNode;
};

export const WorkspaceActions: FC<WorkspaceActionsProps> = ({
  dashboard,
  canLogout,
  logout,
  children,
}) => {
  const openNotification = useOpenNotification();

  return (
    <div className="topbar-actions" data-topbar-actions>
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
