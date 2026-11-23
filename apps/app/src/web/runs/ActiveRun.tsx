import { SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { hasRepository, isChat, type Ticket } from '@visor/shared/types';
import { SHELL_COMMANDS } from '@visor/shared/web-shell';
import { errorText } from '@visor/ui/api';
import { type Command, useCommands } from '@visor/ui/commands/registry';
import { IconButton } from '@visor/ui/controls';
import { slideSideColumn } from '@visor/ui/disclosure-motion';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Globe, PanelRight, Smartphone } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { MenuItem, Separator, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { ArtifactsProvider } from '@/web/artifacts/ArtifactsContext';
import { useStartNewChat } from '@/web/chats/hooks';
import { unseenChats } from '@/web/chats/unseen-chats';
import {
  ConversationSkeleton,
  EvidenceSkeleton,
  RunSkeleton,
} from '@/web/conversation/ConversationSkeleton';
import { ConversationMentions } from '@/web/conversation/mentions/conversation-mentions';
import { FocusToggle } from '@/web/dashboard/FocusToggle';
import { focusToggle, type LayoutToggle, terminalToggle } from '@/web/dashboard/layout-toggles';
import { SidebarResize } from '@/web/dashboard/resize/SidebarResize';
import { SideSheet } from '@/web/dashboard/sheet/SideSheet';
import { TicketSheet } from '@/web/dashboard/sheet/TicketSheet';
import { useLiveSnapshot } from '@/web/data/snapshots';
import { chatGit } from '@/web/git/chat-git';
import { useFramedInstance } from '@/web/instances/frame';
import { useConversationSeen } from '@/web/notifications/useConversationSeen';
import { useDetailsHidden } from '@/web/preferences/layout';
import { isChatKey, useTerminalLayout } from '@/web/router/workspace-state';
import { useRememberRunShape } from '@/web/runs/run-shape';
import { RunHeader, RunTitle } from '@/web/runs/RunHeader';
import { SidePaneContext, useRunSpace, useSidePanes } from '@/web/runs/side-panes/layout';
import { SidePaneToggle } from '@/web/runs/side-panes/SidePane';
import type { SidePaneVisibility } from '@/web/runs/side-panes/state';
import { RunToolbar } from '@/web/runs/toolbar/RunToolbar';
import { Conversation, EvidencePanel } from '@/web/views/preload';

const BrowserPane = lazy(() =>
  import('@/web/browser/BrowserPane').then((module) => ({ default: module.BrowserPane })),
);

const ChatGit = lazy(() =>
  import('@/web/git/ChatGit').then((module) => ({ default: module.ChatGit })),
);

const DevicePane = lazy(() =>
  import('@/web/devices/DevicePane').then((module) => ({ default: module.DevicePane })),
);

const RunDetailsSheet = ({
  snapshot,
  dashboard,
  zen,
  isOpen,
  onOpenChange,
}: {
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
    {() =>
      snapshot ? (
        <Suspense fallback={<EvidenceSkeleton label="Loading run details" />}>
          <EvidencePanel snapshot={snapshot} dashboard={dashboard} />
        </Suspense>
      ) : (
        <EvidenceSkeleton label="Loading run details" />
      )
    }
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
  /** Hidden behind a framed instance, so its stream stays closed. */
  paused: boolean;
};

type RunCommandsOptions = {
  zen: boolean;
  onZenChange: (enabled: boolean) => void;
  offersBrowser: boolean;
  browserVisibility: SidePaneVisibility;
  /** Left out on phones, which don't offer the device panel. */
  deviceVisibility?: SidePaneVisibility;
  detailsColumn: boolean;
  toggleDetails: () => void;
  detailsOpen: boolean;
  setDetailsOpen: (open: boolean) => void;
};

const useRunCommands = ({
  zen,
  onZenChange,
  offersBrowser,
  browserVisibility,
  deviceVisibility,
  detailsColumn,
  toggleDetails,
  detailsOpen,
  setDetailsOpen,
}: RunCommandsOptions) => {
  const focus = focusToggle(zen, onZenChange);

  useCommands([
    {
      id: SHELL_COMMANDS.details.id,
      label: 'Toggle run details',
      icon: PanelRight,
      keys: 'app.details',
      run: detailsColumn ? toggleDetails : () => setDetailsOpen(!detailsOpen),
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

// Focus mode always opens on the conversation alone; the details icon docks them beside it.
const useRunDetails = (zen: boolean, workspace: HTMLElement | null) => {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsHidden, toggleDetails] = useDetailsHidden();
  const [enteredZen, setEnteredZen] = useState(zen);

  if (enteredZen !== zen) {
    setEnteredZen(zen);
    setDetailsOpen(false);
  }

  const hidden = zen ? !detailsOpen : detailsHidden;

  return {
    detailsOpen,
    setDetailsOpen,
    detailsHidden: hidden,
    toggleDetails: () =>
      slideSideColumn(workspace, !hidden, zen ? () => setDetailsOpen(!detailsOpen) : toggleDetails),
  };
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
  const details = useRunDetails(zen, workspace);
  const isMobile = useIsMobile();
  const listed = conversationsOf(dashboard).find((item) => item.key === ticketKey);
  const panes = useSidePanes({ ticketKey, browser: listed?.browser, isMobile, workspace, width });
  // Side panes, phones and narrow workspaces replace the details column with a sheet.
  const detailsColumn = !panes.shown && !isMobile && !narrow;
  const { offersBrowser, browserVisibility, deviceVisibility } = panes;

  useRunCommands({
    zen,
    onZenChange,
    offersBrowser,
    browserVisibility,
    deviceVisibility,
    detailsColumn,
    ...details,
  });

  // The details column keeps at least its default width beside Git.
  const gitRoom =
    width - (detailsColumn && !details.detailsHidden ? SIDEBAR_LIMITS.details.default : 0);

  return { snapshot, listed, panes, ...details, detailsColumn, gitRoom };
};

type RunState = ReturnType<typeof useActiveRun>;

type RunActionsProps = Pick<ActiveRunProps, 'ticketKey' | 'dashboard' | 'zen' | 'onZenChange'> & {
  snapshot: ConversationSnapshot;
  run: RunState;
};

const RunActions = ({ run: { panes } }: Pick<RunActionsProps, 'run'>) => {
  const terminal = terminalToggle(useTerminalLayout());

  return (
    <>
      <IconButton
        label={terminal.label}
        data-toolbar-action="terminal"
        aria-pressed={terminal.on}
        onPress={terminal.toggle}
      >
        <terminal.icon size={18} />
      </IconButton>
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

const RunLayoutActions = ({ dashboard, zen, onZenChange, snapshot, run }: RunActionsProps) => {
  const { detailsColumn, detailsHidden, toggleDetails } = run;

  return (
    <>
      {detailsColumn && (
        <IconButton
          label={detailsHidden ? 'Show run details' : 'Hide run details'}
          data-toolbar-action="details"
          aria-pressed={!detailsHidden}
          onPress={toggleDetails}
        >
          <PanelRight size={18} />
        </IconButton>
      )}
      <RunDetailsSheet
        snapshot={snapshot}
        dashboard={dashboard}
        zen={!detailsColumn}
        isOpen={run.detailsOpen}
        onOpenChange={run.setDetailsOpen}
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
  run: RunState;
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

const DetailsMenuItem = ({ run }: Pick<RunMenuActionsProps, 'run'>) => (
  <MenuItem
    id="details"
    textValue="Run details"
    onAction={() => {
      if (run.detailsColumn) run.toggleDetails();
      else run.setDetailsOpen(true);
    }}
  >
    <PanelRight size={16} aria-hidden="true" />
    <Text slot="label">Run details</Text>
  </MenuItem>
);

const RunMenuActions = ({ zen, onZenChange, run, visible }: RunMenuActionsProps) => (
  <>
    {!visible.terminal && <TerminalMenuItem />}
    {!visible.focus && <ToggleMenuItem id="focus" toggle={focusToggle(zen, onZenChange)} />}
    {!visible.details && <DetailsMenuItem run={run} />}
    {(!visible.terminal || !visible.focus || !visible.details) && <Separator />}
  </>
);

const RunControls = ({ ticket, snapshot, run, ...props }: RunControlsProps) => {
  const { ticketKey, dashboard, zen, onZenChange, onLocalTaskDeleted } = props;

  return (
    <RunToolbar
      ticket={ticket}
      dashboard={dashboard}
      onLocalTaskDeleted={onLocalTaskDeleted}
      actions={<RunActions run={run} />}
      trailingActions={
        <RunLayoutActions
          ticketKey={ticketKey}
          dashboard={dashboard}
          zen={zen}
          onZenChange={onZenChange}
          snapshot={snapshot}
          run={run}
        />
      }
      renderMenuActions={(visible) => (
        <RunMenuActions zen={zen} onZenChange={onZenChange} run={run} visible={visible} />
      )}
    />
  );
};

type RunGitProps = { ticket: Ticket; column: boolean; room: number };

// Only once it's open does a chat load its Git.
const RunGit = ({ ticket, column, room }: RunGitProps) => {
  const open = useStore(chatGit, (state) => state.open);

  return (
    open &&
    hasRepository(ticket) && (
      <Suspense fallback={null}>
        <ChatGit ticketKey={ticket.key} column={column} room={room} />
      </Suspense>
    )
  );
};

type RunBodyProps = ActiveRunProps & { ticket: Ticket; run: RunState };

const RunBody = ({ ticket, run, ...props }: RunBodyProps) => {
  const { ticketKey, dashboard, onSelect, zen, ticketsOpen, onTicketsOpenChange } = props;
  const { snapshot, panes } = run;
  const startNewChat = useStartNewChat();
  const isMobile = useIsMobile();

  const switcher =
    isMobile && zen
      ? { onOpen: () => onTicketsOpenChange(true), unseen: unseenChats(dashboard, ticketKey) }
      : undefined;

  const opening = (
    <ConversationSkeleton
      label={`Opening ${ticketKey}`}
      chat={isChat(ticket)}
      title={zen || isMobile ? <RunTitle ticket={ticket} switcher={switcher} /> : undefined}
    />
  );

  if (!snapshot.data) return snapshot.isPending ? opening : null;

  return (
    <>
      {/* Until the conversation's code is here, it's still opening. */}
      <Suspense fallback={opening}>
        <Conversation
          key={ticketKey}
          snapshot={snapshot.data}
          onNewChat={() => startNewChat(ticket.repository)}
          title={zen || isMobile ? <RunTitle ticket={ticket} switcher={switcher} /> : undefined}
          navigation={
            zen ? (
              <TicketSheet
                dashboard={dashboard}
                selected={ticketKey}
                onSelect={onSelect}
                zen
                isOpen={ticketsOpen}
                onOpenChange={onTicketsOpenChange}
              />
            ) : undefined
          }
          controls={<RunControls {...props} ticket={ticket} snapshot={snapshot.data} run={run} />}
        />
        {/* Hidden, the column would still render and refetch as the reply streams. */}
        {run.detailsColumn && !run.detailsHidden && (
          <div className="desktop-run-details">
            <SidebarResize side="details" />
            <EvidencePanel snapshot={snapshot.data} dashboard={dashboard} />
          </div>
        )}
      </Suspense>
      <RunGit ticket={ticket} column={run.detailsColumn} room={run.gitRoom} />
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

export const ActiveRun = (props: ActiveRunProps) => {
  const { ticketKey, zen } = props;
  const { observe, workspace, width, narrow } = useRunSpace();
  const run = useActiveRun({ ...props, workspace, width, narrow });
  const { snapshot } = run;
  // Behind another instance's frame nobody's reading it, so it waits until the frame closes.
  const seenRoot = useConversationSeen(useFramedInstance() !== null ? undefined : snapshot.data);
  const ticket = snapshot.data?.ticket ?? run.listed;

  useRememberRunShape(seenRoot, ticketKey, ticket && isChat(ticket));

  if (!ticket && snapshot.isPending)
    return (
      <RunSkeleton
        label={`Opening ${ticketKey}`}
        chat={isChatKey(props.dashboard, ticketKey)}
        zen={zen}
      />
    );

  if (!ticket)
    return (
      <ErrorNotice
        retry={() => {
          void snapshot.refetch();
        }}
      >
        {errorText(snapshot.error)}
      </ErrorNotice>
    );

  return (
    <ArtifactsProvider ticketKey={ticketKey} artifacts={snapshot.data?.artifacts ?? []}>
      <ConversationMentions
        value={{
          ticketKey,
          handOffs: snapshot.data?.handOffs ?? [],
          agents: snapshot.data?.agents ?? [],
        }}
      >
        <section ref={seenRoot} className="active-run" aria-label={`Run ${ticketKey}`}>
          {!zen && <RunHeader ticket={ticket} />}
          {snapshot.error && !snapshot.data && (
            <ErrorNotice
              retry={() => {
                void snapshot.refetch();
              }}
            >
              {errorText(snapshot.error)}
            </ErrorNotice>
          )}
          <div
            className="run-workspace"
            ref={observe}
            data-details={run.detailsHidden || narrow ? 'hidden' : undefined}
            {...run.panes.workspaceProps}
          >
            <RunBody {...props} ticket={ticket} run={run} />
          </div>
        </section>
      </ConversationMentions>
    </ArtifactsProvider>
  );
};
