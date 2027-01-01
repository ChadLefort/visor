import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { hasRepository, isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { SHELL_COMMANDS } from '@visor/shared/navigation/web-shell';
import { vmOf } from '@visor/shared/vms/runs-in';
import { useCommands } from '@visor/ui/commands/registry';
import type { Command } from '@visor/ui/commands/registry';
import { ToggleIconButton } from '@visor/ui/controls/controls';
import { slideSideColumn } from '@visor/ui/controls/disclosure-motion';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { Globe, PanelRight, Smartphone } from 'lucide-react';
import { lazy, Suspense, use, useState } from 'react';
import type { ReactNode } from 'react';
import { MenuItem, Separator, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { ArtifactsProvider } from '~/web/artifacts/ArtifactsContext';
import { useOpenClaudeArtifact } from '~/web/artifacts/claude-artifact-open';
import { ClaudeArtifactsProvider } from '~/web/artifacts/ClaudeArtifactCard';
import { useStartNewChat } from '~/web/chats/hooks';
import { unseenChats } from '~/web/chats/unseen-chats';
import {
  ConversationSkeleton,
  RunSkeleton,
  ToolbarSkeleton,
} from '~/web/conversation/ConversationSkeleton';
import { ConversationMentions } from '~/web/conversation/mentions/conversation-mentions';
import { FocusToggle } from '~/web/dashboard/FocusToggle';
import { focusToggle, terminalToggle } from '~/web/dashboard/layout-toggles';
import type { LayoutToggle } from '~/web/dashboard/layout-toggles';
import { SidebarResize } from '~/web/dashboard/resize/SidebarResize';
import { SideSheet } from '~/web/dashboard/sheet/SideSheet';
import { TicketSheet } from '~/web/dashboard/sheet/TicketSheet';
import { useLiveSnapshot } from '~/web/data/snapshots';
import { useFramedInstance } from '~/web/instances/frame';
import { useConversationSeen } from '~/web/notifications/useConversationSeen';
import { useDetailsHidden } from '~/web/preferences/layout';
import { isChatKey, useTerminalLayout } from '~/web/router/workspace-state';
import { RunHeader } from '~/web/runs/header/RunHeader';
import { RunPanelContext, runPanelTab, tabFor } from '~/web/runs/run-panel';
import type { RunPanelTab } from '~/web/runs/run-panel';
import { useRememberRunShape } from '~/web/runs/run-shape';
import { RunPanel } from '~/web/runs/RunPanel';
import { SidePaneContext, useRunSpace, useSidePanes } from '~/web/runs/side-panes/layout';
import { SidePaneToggle } from '~/web/runs/side-panes/SidePane';
import type { SidePaneVisibility } from '~/web/runs/side-panes/state';
import { RunToolbar } from '~/web/runs/toolbar/RunToolbar';
import { UnreadNotice } from '~/web/runs/UnreadNotice';
import { Conversation, StartingChat } from '~/web/views/run-views';

const BrowserPane = lazy(() =>
  import('~/web/browser/BrowserPane').then((module) => ({ default: module.BrowserPane })),
);

const DevicePane = lazy(() =>
  import('~/web/devices/DevicePane').then((module) => ({ default: module.DevicePane })),
);

const RunPanelSheet = ({
  ticket,
  snapshot,
  dashboard,
  zen,
  isOpen,
  onOpenChange,
}: {
  ticket: Ticket;
  snapshot?: ConversationSnapshot;
  dashboard?: Dashboard;
  zen: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) => (
  <SideSheet
    side="right"
    title="Run details"
    isOpen={isOpen}
    onOpenChange={onOpenChange}
    icon={<PanelRight size={18} />}
    availableOnDesktop={zen}
  >
    {() => <RunPanel ticket={ticket} snapshot={snapshot} dashboard={dashboard} />}
  </SideSheet>
);

type ActiveRunProps = {
  ticketKey: string;
  dashboard?: Dashboard;
  onSelect: (key: string) => void;
  zen: boolean;
  onZenChange: (enabled: boolean) => void;
  ticketsOpen: boolean;
  onTicketsOpenChange: (open: boolean) => void;
  onLocalTaskDeleted: (id: string) => void;
  paused: boolean;
};

type RunCommandsOptions = {
  zen: boolean;
  onZenChange: (enabled: boolean) => void;
  offersBrowser: boolean;
  browserVisibility: SidePaneVisibility;
  deviceVisibility?: SidePaneVisibility;
  toggle: (tab: RunPanelTab) => void;
};

const useRunCommands = ({
  zen,
  onZenChange,
  offersBrowser,
  browserVisibility,
  deviceVisibility,
  toggle,
}: RunCommandsOptions) => {
  const focus = focusToggle(zen, onZenChange);

  useCommands([
    {
      id: SHELL_COMMANDS.details.id,
      label: 'Toggle run details',
      icon: PanelRight,
      keys: 'app.details',
      run: () => toggle('details'),
    },
    {
      id: SHELL_COMMANDS.focus.id,
      label: focus.label,
      icon: focus.icon,
      keys: 'app.focus',
      run: focus.toggle,
    },
    ...(offersBrowser
      ? [
          {
            id: 'browser',
            label: browserVisibility.label,
            icon: Globe,
            keys: 'app.browser',
            run: browserVisibility.toggle,
          } satisfies Command,
        ]
      : []),
    ...(deviceVisibility
      ? [
          {
            id: 'device',
            label: deviceVisibility.label,
            icon: Smartphone,
            run: deviceVisibility.toggle,
          } satisfies Command,
        ]
      : []),
  ]);
};

const useRunPanel = (
  zen: boolean,
  column: boolean,
  coding: boolean,
  workspace: HTMLElement | null,
) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [hidden, toggleHidden] = useDetailsHidden();
  const [enteredZen, setEnteredZen] = useState(zen);
  const stored = useStore(runPanelTab).tab;
  const tab: RunPanelTab = coding ? stored : 'details';

  if (enteredZen !== zen) {
    setEnteredZen(zen);
    setSheetOpen(false);
  }

  const passing = zen || !column;
  const open = passing ? sheetOpen : !hidden;

  const flip = () => {
    const change = passing ? () => setSheetOpen(!open) : toggleHidden;

    if (column) slideSideColumn(workspace, open, change);
    else change();
  };

  const toggle = (pressed: RunPanelTab) => {
    const next: RunPanelTab = coding ? tabFor(pressed, tab) : 'details';

    if (coding) runPanelTab.setState({ tab: next });

    if (!open || next === tab) flip();
  };

  const show = (requested: RunPanelTab) => {
    if (coding) runPanelTab.setState({ tab: requested });

    if (!open) flip();
  };

  return { sheetOpen, setSheetOpen, panel: { open, tab, toggle, show } };
};

const useActiveRun = ({
  ticketKey,
  dashboard,
  zen,
  onZenChange,
  paused,
  workspace,
  width,
  narrow,
}: ActiveRunProps & { workspace: HTMLElement | null; width: number; narrow: boolean }) => {
  const snapshot = useLiveSnapshot(ticketKey, paused);
  const isMobile = useIsMobile();
  const listed = conversationsOf(dashboard).find((item) => item.key === ticketKey);
  const ticket = snapshot.data?.ticket ?? listed;
  const panes = useSidePanes({ ticketKey, browser: listed?.browser, isMobile, workspace, width });
  const detailsColumn = !panes.shown && !isMobile && !narrow;

  const details = useRunPanel(
    zen,
    detailsColumn,
    Boolean(ticket && hasRepository(ticket)),
    workspace,
  );

  const { offersBrowser, browserVisibility, deviceVisibility } = panes;

  useRunCommands({
    zen,
    onZenChange,
    offersBrowser,
    browserVisibility,
    deviceVisibility,
    toggle: details.panel.toggle,
  });

  return { snapshot, listed, panes, ...details, detailsColumn };
};

type RunState = ReturnType<typeof useActiveRun>;

type RunActionsProps = Pick<ActiveRunProps, 'dashboard' | 'zen' | 'onZenChange'> & {
  ticket: Ticket;
  snapshot: ConversationSnapshot;
  run: RunState;
};

const RunActions = ({ run: { panes } }: Pick<RunActionsProps, 'run'>) => {
  const terminal = terminalToggle(useTerminalLayout());

  return (
    <>
      <ToggleIconButton
        label={terminal.label}
        data-toolbar-action="terminal"
        isSelected={terminal.on}
        onChange={terminal.toggle}
      >
        <terminal.icon size={18} />
      </ToggleIconButton>
      {(panes.offersBrowser || panes.deviceVisibility) && (
        <span className="run-toolbar-previews">
          {panes.offersBrowser && (
            <SidePaneToggle visibility={panes.browserVisibility} icon={<Globe size={18} />} />
          )}
          {panes.deviceVisibility && (
            <SidePaneToggle visibility={panes.deviceVisibility} icon={<Smartphone size={18} />} />
          )}
        </span>
      )}
    </>
  );
};

const RunLayoutActions = ({
  ticket,
  dashboard,
  zen,
  onZenChange,
  snapshot,
  run,
}: RunActionsProps) => {
  const { detailsColumn, panel } = run;
  const showing = panel.open && panel.tab === 'details';

  return (
    <>
      {detailsColumn && (
        <ToggleIconButton
          label={showing ? 'Hide run details' : 'Show run details'}
          data-toolbar-action="details"
          isSelected={showing}
          onChange={() => panel.toggle('details')}
        >
          <PanelRight size={18} />
        </ToggleIconButton>
      )}
      <RunPanelSheet
        ticket={ticket}
        snapshot={snapshot}
        dashboard={dashboard}
        zen={!detailsColumn}
        isOpen={run.sheetOpen}
        onOpenChange={run.setSheetOpen}
      />
      <FocusToggle zen={zen} onChange={onZenChange} />
    </>
  );
};

type RunControlsProps = ActiveRunProps & {
  ticket: Ticket;
  snapshot: ConversationSnapshot;
  run: RunState;
};

type RunMenuActionsProps = Pick<ActiveRunProps, 'zen' | 'onZenChange'> & {
  visible: { focus: boolean; details: boolean; terminal: boolean };
};

type ToggleMenuItemProps = { id: string; toggle: LayoutToggle };

const ToggleMenuItem = ({ id, toggle: { label, icon: Icon, toggle } }: ToggleMenuItemProps) => (
  <MenuItem id={id} textValue={label} onAction={toggle}>
    <Icon size={16} aria-hidden="true" />
    <Text slot="label">{label}</Text>
  </MenuItem>
);

const TerminalMenuItem = () => (
  <ToggleMenuItem id="terminal" toggle={terminalToggle(useTerminalLayout())} />
);

const DetailsMenuItem = () => {
  const panel = use(RunPanelContext);

  return (
    <MenuItem id="details" textValue="Run details" onAction={() => panel.toggle('details')}>
      <PanelRight size={16} aria-hidden="true" />
      <Text slot="label">Run details</Text>
    </MenuItem>
  );
};

const RunMenuActions = ({ zen, onZenChange, visible }: RunMenuActionsProps) => (
  <>
    {!visible.terminal && <TerminalMenuItem />}
    {!visible.focus && <ToggleMenuItem id="focus" toggle={focusToggle(zen, onZenChange)} />}
    {!visible.details && <DetailsMenuItem />}
    {(!visible.terminal || !visible.focus || !visible.details) && <Separator />}
  </>
);

const RunControls = ({ ticket, snapshot, run, ...props }: RunControlsProps) => {
  const { dashboard, zen, onZenChange, onLocalTaskDeleted } = props;

  return (
    <RunToolbar
      ticket={ticket}
      dashboard={dashboard}
      onLocalTaskDeleted={onLocalTaskDeleted}
      actions={<RunActions run={run} />}
      trailingActions={
        <RunLayoutActions
          ticket={ticket}
          dashboard={dashboard}
          zen={zen}
          onZenChange={onZenChange}
          snapshot={snapshot}
          run={run}
        />
      }
      renderMenuActions={(visible) => (
        <RunMenuActions zen={zen} onZenChange={onZenChange} visible={visible} />
      )}
    />
  );
};

type RunBodyProps = ActiveRunProps & { ticket: Ticket; run: RunState };

const RunBar = ({ ticket, run, ...props }: RunBodyProps) => {
  const { ticketKey, dashboard, onSelect, zen, ticketsOpen, onTicketsOpenChange } = props;
  const isMobile = useIsMobile();
  const snapshot = run.snapshot.data;

  return (
    <RunHeader
      ticket={ticket}
      todos={snapshot?.todos}
      agents={snapshot?.agents}
      browserPane={run.panes.browserVisibility}
      navigation={
        zen && (
          <TicketSheet
            dashboard={dashboard}
            selected={ticketKey}
            onSelect={onSelect}
            zen
            isOpen={ticketsOpen}
            onOpenChange={onTicketsOpenChange}
          />
        )
      }
      switcher={
        isMobile && zen
          ? { onOpen: () => onTicketsOpenChange(true), unseen: unseenChats(dashboard, ticketKey) }
          : undefined
      }
    >
      {snapshot ? (
        <RunControls {...props} ticket={ticket} snapshot={snapshot} run={run} />
      ) : (
        <>
          {run.snapshot.isPending && !ticket.starting && <ToolbarSkeleton chat={isChat(ticket)} />}
          {run.snapshot.isError && zen && <FocusToggle zen onChange={props.onZenChange} />}
        </>
      )}
    </RunHeader>
  );
};

const RunBody = ({ ticket, run, ...props }: RunBodyProps) => {
  const { ticketKey, dashboard } = props;
  const { snapshot, panes } = run;
  const startNewChat = useStartNewChat();
  const opening = <ConversationSkeleton label={`Opening ${ticketKey}`} chat={isChat(ticket)} />;

  if (ticket.starting) {
    return (
      <Suspense fallback={opening}>
        <StartingChat ticket={ticket} starting={ticket.starting} />
      </Suspense>
    );
  }

  if (!snapshot.data) return snapshot.isPending ? opening : null;

  return (
    <>
      <Suspense fallback={opening}>
        <Conversation
          key={ticketKey}
          snapshot={snapshot.data}
          onNewChat={() => startNewChat(ticket.repository)}
        />
        {/* Hidden, the column would still render and refetch as the reply streams. */}
        {run.detailsColumn && run.panel.open && (
          <div className="desktop-run-details" data-run-shape="details">
            <SidebarResize side="details" />
            <RunPanel ticket={ticket} snapshot={snapshot.data} dashboard={dashboard} />
          </div>
        )}
      </Suspense>
      <SidePaneContext value={panes.layout}>
        {panes.showBrowser && panes.browser && (
          <Suspense fallback={null}>
            <BrowserPane
              ticketKey={ticketKey}
              browser={panes.browser}
              expanded={panes.browserExpanded}
              onExpandedChange={panes.setBrowserExpanded}
            />
          </Suspense>
        )}
        {panes.showDevice && (
          <Suspense fallback={null}>
            <DevicePane ticketKey={ticketKey} />
          </Suspense>
        )}
      </SidePaneContext>
    </>
  );
};

type RunProvidersProps = {
  ticketKey: string;
  browser?: Ticket['browser'];
  panel: RunState['panel'];
  snapshot?: ConversationSnapshot;
  children: ReactNode;
};

const RunProviders = ({ ticketKey, browser, panel, snapshot, children }: RunProvidersProps) => {
  const openClaudeArtifact = useOpenClaudeArtifact({ key: ticketKey, browser });

  return (
    <RunPanelContext value={panel}>
      <ArtifactsProvider ticketKey={ticketKey} artifacts={snapshot?.artifacts ?? []}>
        <ClaudeArtifactsProvider
          artifacts={snapshot?.claudeArtifacts ?? []}
          onOpen={openClaudeArtifact}
        >
          <ConversationMentions
            value={{
              ticketKey,
              handOffs: snapshot?.handOffs ?? [],
              agents: snapshot?.agents ?? [],
              vm: snapshot && vmOf(snapshot.ticket),
            }}
          >
            {children}
          </ConversationMentions>
        </ClaudeArtifactsProvider>
      </ArtifactsProvider>
    </RunPanelContext>
  );
};

export const ActiveRun = (props: ActiveRunProps) => {
  const { ticketKey, zen } = props;
  const { observe, workspace, width, narrow } = useRunSpace();
  const run = useActiveRun({ ...props, workspace, width, narrow });
  const { snapshot } = run;
  const seenRoot = useConversationSeen(useFramedInstance() !== null ? undefined : snapshot.data);
  const ticket = snapshot.data?.ticket ?? run.listed;

  useRememberRunShape(seenRoot, ticketKey, ticket && isChat(ticket));

  if (!ticket && snapshot.isPending) {
    return (
      <RunSkeleton
        label={`Opening ${ticketKey}`}
        chat={isChatKey(props.dashboard, ticketKey)}
        zen={zen}
      />
    );
  }

  if (!ticket) return <UnreadNotice chatKey={ticketKey} ticket={undefined} snapshot={snapshot} />;

  return (
    <RunProviders
      ticketKey={ticketKey}
      browser={run.listed?.browser ?? ticket.browser}
      panel={run.panel}
      snapshot={snapshot.data}
    >
      <section ref={seenRoot} className="active-run" aria-label={`Run ${ticketKey}`}>
        <RunBar {...props} ticket={ticket} run={run} />
        <UnreadNotice chatKey={ticketKey} ticket={ticket} snapshot={snapshot} />
        <div
          className="run-workspace"
          ref={observe}
          data-details={!run.panel.open || narrow ? 'hidden' : undefined}
          {...run.panes.workspaceProps}
        >
          <RunBody {...props} ticket={ticket} run={run} />
        </div>
      </section>
    </RunProviders>
  );
};
