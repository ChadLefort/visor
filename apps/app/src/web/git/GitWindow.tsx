import { conversationsOf } from '@visor/shared/dashboard';
import { commitScope } from '@visor/shared/diff-scopes';
import { type DiffScope } from '@visor/shared/types';
import { useCommands } from '@visor/ui/commands/registry';
import { Button, IconButton, Modal } from '@visor/ui/controls';
import { morph } from '@visor/ui/disclosure-motion';
import { hasFields, isBoolean, persistedStore } from '@visor/ui/state/persisted';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { Maximize2, Minimize2, PanelRightClose, PanelRightOpen, X } from 'lucide-react';
import { type CSSProperties, type FC, useState } from 'react';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';
import { useStore } from 'zustand';

import { SidebarResize } from '@/web/dashboard/resize/SidebarResize';
import { useDashboard } from '@/web/data/dashboard';
import { DiffViewer } from '@/web/diff/DiffViewer';
import { DEFAULT_SCOPE } from '@/web/diff/scopes';
import { ToolbarEnd } from '@/web/diff/toolbar-end';
import { useSidebarWidth } from '@/web/preferences/sidebar-widths';
import { ExpandedRail } from '@/web/shell/ExpandedNavigation';

import { ChangeView } from './ChangeView';
import { ChatGitPanel, type ChatGitView } from './ChatGitPanel';
import { CommitView } from './CommitView';
import { CompareWithWorkingTree } from './compare-context';
import { GraphView } from './GraphView';
import { ScopePicker } from './ScopePicker';
import '@visor/editor/code-view/assets/diff.css';
import './assets/git.css';

type CenterProps = {
  ticketKey: string;
  view: ChatGitView;
  onView: (view: ChatGitView) => void;
  fullScreen: boolean;
};

const Center: FC<CenterProps> = ({ ticketKey, view, onView, fullScreen }) => {
  const target = { key: ticketKey };

  if (view.kind === 'diff')
    return (
      <DiffViewer
        key={view.file}
        ticketKey={ticketKey}
        file={view.file}
        fullScreen={fullScreen}
        scope={view.scope}
        onScope={(scope) => onView({ kind: 'diff', scope })}
        scopePicker={
          <ScopePicker
            ticketKey={ticketKey}
            scope={view.scope}
            onScope={(scope) => onView({ kind: 'diff', scope })}
          />
        }
      />
    );

  if (view.kind === 'commit')
    return <CommitView target={target} id={view.id} fullScreen={fullScreen} />;

  if (view.kind === 'change')
    return (
      <ChangeView
        target={target}
        path={view.path}
        side={view.side}
        onSide={(side) => onView({ ...view, side })}
      />
    );

  return (
    <GraphView target={target} onOpenCommit={(row) => onView({ kind: 'commit', id: row.id })} />
  );
};

// At the end of the diff's toolbar, as Files is at its start, showing and hiding Git beside it.
const PanelToggle: FC<{ shown: boolean }> = ({ shown }) => (
  <Button
    className="button button-quiet diff-tree-toggle git-window-panel-toggle"
    aria-label={shown ? 'Hide Git beside the diff' : 'Show Git beside the diff'}
    aria-pressed={shown}
    onPress={toggleWindowPanel}
  >
    {shown ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
    <span className="diff-label">Git</span>
  </Button>
);

type WindowHeadingProps = {
  ticketKey: string;
  expanded: boolean;
  onExpanded: (expanded: boolean) => void;
};

const WindowHeading: FC<WindowHeadingProps> = ({ ticketKey, expanded, onExpanded }) => {
  const name = useName(ticketKey);

  return (
    <header className="diff-heading">
      <div>
        <Heading slot="title">Git</Heading>
        <span className="git-window-name" title={name}>
          {name}
        </span>
      </div>
      <div className="diff-window-actions">
        <IconButton
          label={expanded ? 'Restore Git size' : 'Expand Git'}
          aria-pressed={expanded}
          onPress={(event) =>
            morph(event.target.closest('.diff-modal'), () => onExpanded(!expanded))
          }
        >
          {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </IconButton>
        <IconButton label="Close Git" slot="close">
          <X size={18} />
        </IconButton>
      </div>
    </header>
  );
};

type GitWindowProps = {
  ticketKey: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  view: ChatGitView;
  onView: (view: ChatGitView) => void;
};

/** Whether the Git window shows Git beside its diff, on this device, as Files does its tree. */
const windowPanel = persistedStore<{ shown: boolean }>({
  key: 'visor:git:window-panel',
  defaults: { shown: true },
  accept: (value): value is { shown: boolean } => hasFields(value, { shown: isBoolean }),
});

const toggleWindowPanel = () => windowPanel.setState(({ shown }) => ({ shown: !shown }));

// Covering the window, the details key shows and hides Git beside the diff.
const usePanelToggle = () => {
  const shown = useStore(windowPanel, (state) => state.shown);

  useCommands([
    {
      id: 'git-window-panel',
      label: shown ? 'Hide Git' : 'Show Git',
      icon: shown ? PanelRightClose : PanelRightOpen,
      keys: 'app.details',
      replaces: 'details',
      run: toggleWindowPanel,
    },
  ]);

  return shown;
};

// The conversation by what it's called: its title, else its branch, and its key only as a last resort.
const useName = (ticketKey: string) => {
  const ticket = conversationsOf(useDashboard().data).find((item) => item.key === ticketKey);

  return ticket?.summary || ticket?.branch || ticketKey;
};

/** A chat's Git, the whole window: the diff, a commit or a changed file, with the Git panel beside. */
export const GitWindow: FC<GitWindowProps> = ({
  ticketKey,
  isOpen,
  onOpenChange,
  view,
  onView,
}) => {
  const [expanded, setExpanded] = useState(true);
  // A phone has room for the diff alone, which has its own comparisons.
  const isMobile = useIsMobile();

  const [tab, setTab] = useState<'changes' | 'history'>(
    view.kind === 'commit' ? 'history' : 'changes',
  );

  const scope: DiffScope = view.kind === 'diff' ? view.scope : 'working';
  // The conversation's panel's width, which the Git beside a diff shares and resizes too.
  const sideWidth = useSidebarWidth('details');
  const panelShown = usePanelToggle();

  const setOpen = (open: boolean) => {
    setExpanded(true);
    onOpenChange(open);
  };

  return (
    <ModalOverlay
      isOpen={isOpen}
      onOpenChange={setOpen}
      className={`diff-overlay dialog-overlay${expanded ? ' diff-overlay-expanded' : ''}`}
      isDismissable
    >
      <Modal className="diff-modal dialog-modal">
        <Dialog className="diff-dialog diff-window" data-diff-window>
          <ExpandedRail active={expanded} onNavigate={() => setOpen(false)} />
          <div className="expanded-view-content">
            <WindowHeading ticketKey={ticketKey} expanded={expanded} onExpanded={setExpanded} />
            <CompareWithWorkingTree
              value={(id) => {
                onView({ kind: 'diff', scope: commitScope(id) });
                setTab('changes');
              }}
            >
              <div className="git-window-body">
                <div className="git-window-center">
                  {/* A phone has no room for Git beside the diff. */}
                  <ToolbarEnd value={!isMobile && <PanelToggle shown={panelShown} />}>
                    <Center
                      ticketKey={ticketKey}
                      view={view}
                      onView={onView}
                      fullScreen={expanded}
                    />
                  </ToolbarEnd>
                </div>
                {!isMobile && panelShown && (
                  <div
                    className="git-side"
                    style={{ '--git-side-width': `${sideWidth}px` } as CSSProperties}
                  >
                    <SidebarResize side="details" />
                    <ChatGitPanel
                      ticketKey={ticketKey}
                      scope={scope}
                      onScope={(next) => onView({ kind: 'diff', scope: next })}
                      tab={tab}
                      onTab={setTab}
                      onOpen={onView}
                      showing={view}
                    />
                  </div>
                )}
              </div>
            </CompareWithWorkingTree>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

type GitModalProps = {
  ticketKey: string;
  file?: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
};

type CommitModalProps = { ticketKey: string; id: string; onClose: () => void };

/** The Git window at a commit, as a commit chip in the conversation opens it. */
export const CommitModal: FC<CommitModalProps> = ({ ticketKey, id, onClose }) => {
  const [view, setView] = useState<ChatGitView>({ kind: 'commit', id });

  return (
    <GitWindow
      ticketKey={ticketKey}
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      view={view}
      onView={setView}
    />
  );
};

/** The Git window at a file's diff, as the editor opens it from a changed line. */
export const GitModal: FC<GitModalProps> = ({ ticketKey, file, isOpen, onOpenChange }) => {
  const [view, setView] = useState<ChatGitView>({ kind: 'diff', scope: DEFAULT_SCOPE, file });

  return (
    <GitWindow
      ticketKey={ticketKey}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      view={view}
      onView={setView}
    />
  );
};
