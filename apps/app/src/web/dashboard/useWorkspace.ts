import type { Dashboard } from '@visor/shared/home/dashboard';
import { viewById } from '@visor/shared/navigation/views';
import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';
import { useCommands } from '@visor/ui/commands/registry';
import { RotateCcw, RotateCw } from 'lucide-react';
import { useState } from 'react';

import { ARCHIVED_KEY, useArchivedLookup } from '~/web/archive/archive';
import { useSignOut } from '~/web/auth/useSignOut';
import { useDesktopBrowser, useDesktopBrowserSync } from '~/web/browser/hooks';
import { useCodeEverywhere, useCodeTerminal } from '~/web/code/hooks';
import { useDashboard } from '~/web/data/dashboard';
import { useInvalidateOnChange } from '~/web/data/lookups';
import { useHostPaused } from '~/web/instances/useHostPaused';
import {
  isChatKey,
  movedItemView,
  useDashboardView,
  useFollowItem,
  useOpenView,
  useSelectedTicket,
  useTerminalLayout,
  useWorkspaceSearch,
  useZenMode,
  workLanding,
} from '~/web/router/workspace-state';
import { useRerunSetup } from '~/web/settings/rerun-setup';
import { useSettings } from '~/web/settings/useSettings';
import { useDesktopBridge } from '~/web/shared/desktop-bridge';
import { useSidebarCommand } from '~/web/shell/useSidebarCommand';
import { useSidebarLayout } from '~/web/shell/useSidebarLayout';
import { useThemeSync } from '~/web/themes/apply';
import { TODOS_KEY } from '~/web/todos/data';

import { terminalToggle } from './layout-toggles';
import { useAgentCount } from './useAgentCount';
import { useDashboardStream } from './useDashboardStream';

type TerminalLayout = ReturnType<typeof useTerminalLayout>;

type WorkspaceCommandsOptions = {
  zen: boolean;
  ticketsOpen: boolean;
  setTicketsOpen: (open: boolean) => void;
  terminal: TerminalLayout[0];
  setTerminal: TerminalLayout[1];
};

const useWorkspaceCommands = ({
  zen,
  ticketsOpen,
  setTicketsOpen,
  terminal,
  setTerminal,
}: WorkspaceCommandsOptions) => {
  const sidebar = useSidebarLayout();

  useSidebarCommand(sidebar, zen ? () => setTicketsOpen(!ticketsOpen) : undefined);

  const restart = useDesktopBridge()?.restartBackend;
  const settings = useSettings().data;
  const rerun = useRerunSetup();
  const terminalAction = terminalToggle([terminal, setTerminal]);

  useCommands([
    {
      id: SHELL_COMMANDS.terminal.id,
      label: terminalAction.label,
      icon: terminalAction.icon,
      keys: 'app.terminal',
      run: terminalAction.toggle,
    },
    ...(restart
      ? [{ id: 'restart-backend', label: 'Restart backend', icon: RotateCw, run: () => restart() }]
      : []),
    // Here rather than in the palette, which closes before the save lands and setup opens.
    ...(settings
      ? [
          {
            id: 'rerun-setup',
            label: 'Run setup again',
            icon: RotateCcw,
            run: () => rerun.start(settings),
          },
        ]
      : []),
  ]);
};

const useLiveDashboard = (paused: boolean, dashboard: Dashboard | undefined) => {
  const desktopBrowser = useDesktopBrowser();

  useDesktopBrowserSync(desktopBrowser, dashboard);
  useAgentCount(dashboard);

  return useDashboardStream(paused, desktopBrowser);
};

export const useWorkspace = () => {
  const dashboard = useDashboard();

  useThemeSync();

  const [requestedKey, select] = useSelectedTicket();
  const [view, setView] = useDashboardView();

  useInvalidateOnChange(dashboard.data?.archivedCount, ARCHIVED_KEY);
  useInvalidateOnChange(dashboard.data?.doneTodos, TODOS_KEY);

  const [archived] = useArchivedLookup(
    dashboard.data,
    requestedKey && !CHAT_ID.test(requestedKey) ? [requestedKey] : [],
  );

  // One that changed kind stays open while its address catches up, rather than the list showing.
  // It's read against the view the key came from, not the one the router is on its way to.
  const openView = useOpenView();
  const moved = movedItemView(dashboard.data, requestedKey, openView);

  useFollowItem(requestedKey, moved);

  const chatKey =
    requestedKey && (moved || isChatKey(dashboard.data, requestedKey, archived))
      ? requestedKey
      : '';

  const landing = workLanding(dashboard.data, view, useWorkspaceSearch().project);
  const selected = view === 'chat' ? chatKey : (requestedKey ?? landing.key ?? '');
  const panel = Boolean(viewById(view).panel);

  const [focus, setZen] = useZenMode(requestedKey ?? landing.key, landing.pending);

  const zen = focus && !panel;

  const paused = useHostPaused();
  const connection = useLiveDashboard(paused, dashboard.data);
  const logout = useSignOut();

  useCodeEverywhere();

  const codeTerminal = useCodeTerminal(view === 'code');
  const [ticketsOpen, setTicketsOpen] = useState(false);
  const [terminal, setTerminal] = useTerminalLayout();
  const running = selected && !panel ? selected : undefined;

  useWorkspaceCommands({ zen, ticketsOpen, setTicketsOpen, terminal, setTerminal });

  const onLocalTaskDeleted = (id: string) => {
    if (requestedKey === id) setView(view);
  };

  return {
    dashboard,
    select,
    view,
    setZen,
    selected,
    panel,
    zen,
    paused,
    connection,
    logout,
    codeTerminal,
    ticketsOpen,
    setTicketsOpen,
    terminal,
    setTerminal,
    running,
    onLocalTaskDeleted,
  };
};

export type WorkspaceState = ReturnType<typeof useWorkspace>;
