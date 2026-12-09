import { DashboardSchema } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { INSTANCES_EVENT } from '@visor/shared/link/instances';
import { viewById } from '@visor/shared/navigation/views';
import { carriesItem, SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { dashboardEventsPath, VIEW_STREAMS } from '@visor/shared/streams/transport';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';
import { useCommands } from '@visor/ui/commands/registry';
import { RotateCcw, RotateCw } from 'lucide-react';
import { useState } from 'react';

import { ARCHIVED_KEY, useArchivedLookup } from '~/web/archive/archive';
import { useSignOut } from '~/web/auth/useSignOut';
import { useDesktopBrowser, useDesktopBrowserSync } from '~/web/browser/hooks';
import type { DesktopBrowser } from '~/web/browser/hooks';
import { useCodeEverywhere, useCodeTerminal } from '~/web/code/hooks';
import { useDashboard } from '~/web/data/dashboard';
import { useEventStream } from '~/web/data/event-stream';
import { useInvalidateOnChange } from '~/web/data/lookups';
import { DASHBOARD_KEY, EXTENSION_PAIRINGS_KEY } from '~/web/data/query-keys';
import { useHostPaused } from '~/web/instances/useHostPaused';
import {
  isChatKey,
  movedItemView,
  useDashboardView,
  useFollowItem,
  useOpenView,
  useSelectedTicket,
  useTerminalLayout,
  useZenMode,
} from '~/web/router/workspace-state';
import { SETTINGS_KEY } from '~/web/settings/data';
import { useRerunSetup } from '~/web/settings/rerun-setup';
import { useSettings } from '~/web/settings/useSettings';
import { useDesktopBridge } from '~/web/shared/desktop-bridge';
import { useSidebarCommand } from '~/web/shell/useSidebarCommand';
import { useSidebarLayout } from '~/web/shell/useSidebarLayout';
import { TERMINAL_HARNESSES } from '~/web/terminal/harnesses';
import { useThemeSync } from '~/web/themes/apply';
import { TODOS_KEY } from '~/web/todos/data';

import { terminalToggle } from './layout-toggles';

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

export const useDashboardStream = (
  paused: boolean,
  { desktop, paneHost }: Pick<DesktopBrowser, 'desktop' | 'paneHost'>,
) => {
  const from = paneHost === undefined ? 'own' : { paneHost };

  return useEventStream(
    paused ? null : dashboardEventsPath(desktop ? from : undefined),
    VIEW_STREAMS.dashboard.event,
    DASHBOARD_KEY,
    DashboardSchema,
    undefined,
    // The instance list lives in Settings, which linking changes as instances join and leave.
    [
      { event: VIEW_STREAMS.dashboard.notice, key: EXTENSION_PAIRINGS_KEY },
      { event: INSTANCES_EVENT, key: SETTINGS_KEY },
    ],
    TERMINAL_HARNESSES,
  );
};

const useLiveDashboard = (paused: boolean, dashboard: Dashboard | undefined) => {
  const desktopBrowser = useDesktopBrowser();

  useDesktopBrowserSync(desktopBrowser, dashboard);

  return useDashboardStream(paused, desktopBrowser);
};

export const useWorkspace = () => {
  const dashboard = useDashboard();

  useThemeSync();

  const [requestedKey, select] = useSelectedTicket();
  const [view, setView] = useDashboardView();
  const [focus, setZen] = useZenMode();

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

  const chatView = carriesItem(view) && view !== 'conversation';

  const selected = chatView ? chatKey : (requestedKey ?? dashboard.data?.tickets[0]?.key ?? '');
  const panel = Boolean(viewById(view).panel);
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
