import { useLeaveGuard } from '@visor/editor/file-editor/drafts';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { useCommands } from '@visor/ui/commands/registry';
import { RotateCcw, RotateCw } from 'lucide-react';
import { useState } from 'react';

import { ARCHIVED_KEY } from '~/web/archive/archive';
import { useSignOut } from '~/web/auth/useSignOut';
import { useDesktopBrowserSync } from '~/web/browser/hooks';
import { desktopBrowserSupport } from '~/web/browser/views';
import { useCodeTerminal } from '~/web/code/hooks';
import { useInvalidateOnChange } from '~/web/data/lookups';
import { useTellAppInstances } from '~/web/instances/useTellAppInstances';
import { useTerminalLayout } from '~/web/router/workspace-state';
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
import { usePage } from './usePage';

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
  const desktopBrowser = desktopBrowserSupport();

  useDesktopBrowserSync(desktopBrowser, dashboard);
  useAgentCount(dashboard);
  useTellAppInstances();

  return useDashboardStream(paused, desktopBrowser);
};

export const useWorkspace = () => {
  const page = usePage();
  const { dashboard, view, selected, panel, zen, paused } = page;

  useThemeSync();
  useInvalidateOnChange(dashboard.data?.archivedCount, ARCHIVED_KEY);
  useInvalidateOnChange(dashboard.data?.doneTodos, TODOS_KEY);

  const connection = useLiveDashboard(paused, dashboard.data);
  const logout = useSignOut();

  useLeaveGuard();

  const codeTerminal = useCodeTerminal(view === 'code');
  const [ticketsOpen, setTicketsOpen] = useState(false);
  const [terminal, setTerminal] = useTerminalLayout();
  const running = selected && !panel ? selected : undefined;

  useWorkspaceCommands({ zen, ticketsOpen, setTicketsOpen, terminal, setTerminal });

  return {
    ...page,
    connection,
    logout,
    codeTerminal,
    ticketsOpen,
    setTicketsOpen,
    terminal,
    setTerminal,
    running,
  };
};

export type WorkspaceState = ReturnType<typeof useWorkspace>;
