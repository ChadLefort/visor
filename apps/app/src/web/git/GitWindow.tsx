import { useQuery } from '@tanstack/react-query';
import { OPEN_GIT, SHOW_GIT, SHOW_GIT_HISTORY } from '@visor/editor/tab-commands';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { commitScope, DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import type { GitStatus } from '@visor/shared/git/git';
import { conversationsOf } from '@visor/shared/home/dashboard';
import { definition } from '@visor/shared/navigation/keybindings';
import { useCommands } from '@visor/ui/commands/registry';
import { IconButton, Modal, ToggleIconButton } from '@visor/ui/controls/controls';
import { morph } from '@visor/ui/controls/disclosure-motion';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { persistedStore } from '@visor/ui/state/persisted';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { jumpOnceShown } from '@visor/ui/vim/pending-jump';
import {
  ArrowLeft,
  GitBranch,
  History,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Dialog, Heading, ModalOverlay, ToggleButton } from 'react-aria-components';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { SidebarResize } from '~/web/dashboard/resize/SidebarResize';
import { useDashboard } from '~/web/data/dashboard';
import { DiffViewer } from '~/web/diff/DiffViewer';
import { ToolbarEnd } from '~/web/diff/toolbar-end';
import { useSidebarWidth } from '~/web/preferences/sidebar-widths';
import { ExpandedRail } from '~/web/shell/ExpandedNavigation';
import { jumpTo } from '~/web/vim/usePaneJump';

import { ChangeView } from './ChangeView';
import { ChatGitPanel } from './ChatGitPanel';
import type { ChatGitView } from './ChatGitPanel';
import { CommitView } from './CommitView';
import { CompareWithWorkingTree } from './compare-context';
import { statusQuery } from './git-api';
import type { GitPanelTab } from './GitPanel';
import { GraphView } from './GraphView';
import { ScopePicker } from './ScopePicker';
import '@visor/editor/code-view/assets/diff.css';
import './assets/git.css';

const resolvedChangeView = (
  view: Extract<ChatGitView, { kind: 'change' }>,
  status: GitStatus | undefined,
): ChatGitView => {
  if (!status) return view;

  const inUnstaged = status.unstaged.some((file) => file.path === view.path);
  const inStaged = status.staged.some((file) => file.path === view.path);

  if (view.side === 'unstaged' && !inUnstaged) {
    return { kind: 'diff', scope: 'working', ...(inStaged ? { file: view.path } : {}) };
  }

  if (view.side === 'staged' && !inStaged) {
    return inUnstaged
      ? { kind: 'change', path: view.path, side: 'unstaged' }
      : { kind: 'diff', scope: 'working' };
  }

  return view;
};

type CenterProps = {
  ticketKey: string;
  view: ChatGitView;
  onView: (view: ChatGitView) => void;
  fullScreen: boolean;
};

const Center: FC<CenterProps> = ({ ticketKey, view, onView, fullScreen }) => {
  const target = { key: ticketKey };
  const status = useQuery({ ...statusQuery(target), enabled: view.kind === 'change' }).data;
  const active = view.kind === 'change' ? resolvedChangeView(view, status) : view;

  if (active.kind === 'diff') {
    return (
      <DiffViewer
        key={active.file}
        ticketKey={ticketKey}
        file={active.file}
        fullScreen={fullScreen}
        scope={active.scope}
        onScope={(scope) => onView({ kind: 'diff', scope })}
        scopePicker={
          <ScopePicker
            ticketKey={ticketKey}
            scope={active.scope}
            onScope={(scope) => onView({ kind: 'diff', scope })}
          />
        }
      />
    );
  }

  if (active.kind === 'change') {
    return (
      <ChangeView
        target={target}
        path={active.path}
        side={active.side}
        onSide={(side) => onView({ kind: 'change', path: active.path, side })}
        leading={
          <Button
            className="button button-quiet"
            onPress={() => onView({ kind: 'diff', scope: 'working' })}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            Working tree
          </Button>
        }
      />
    );
  }

  if (active.kind === 'commit') {
    return <CommitView target={target} id={active.id} fullScreen={fullScreen} />;
  }

  return (
    <GraphView target={target} onOpenCommit={(row) => onView({ kind: 'commit', id: row.id })} />
  );
};

const PanelToggle: FC<{ shown: boolean }> = ({ shown }) => (
  <ToggleButton
    className="button button-quiet diff-tree-toggle git-window-panel-toggle"
    aria-label={shown ? 'Hide Git beside the diff' : 'Show Git beside the diff'}
    isSelected={shown}
    onChange={toggleWindowPanel}
  >
    {shown ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}
    <span className="diff-label">Git</span>
  </ToggleButton>
);

type WindowHeadingProps = {
  ticketKey: string;
  expanded: boolean;
  onExpanded?: (expanded: boolean) => void;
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
        {onExpanded && (
          <ToggleIconButton
            label={expanded ? 'Restore Git size' : 'Expand Git'}
            isSelected={expanded}
            onPress={(event) =>
              morph(event.target.closest('.diff-modal'), () => onExpanded(!expanded))
            }
          >
            {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </ToggleIconButton>
        )}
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

const windowPanel = persistedStore<{ shown: boolean }>({
  key: 'visor:git:window-panel',
  defaults: { shown: true },
  schema: z.object({ shown: z.optional(z.boolean()) }),
});

const toggleWindowPanel = () => windowPanel.setState(({ shown }) => ({ shown: !shown }));

const usePanelCommands = (tab: GitPanelTab, setTab: (tab: GitPanelTab) => void) => {
  const shown = useStore(windowPanel, (state) => state.shown);
  const label = shown ? 'Hide Git' : 'Show Git';
  const icon = shown ? PanelRightClose : PanelRightOpen;

  const goTo = (leader: 'leader.go-git' | 'leader.git-history', on: GitPanelTab) => {
    if (shown && tab === on) return jumpTo(leader);

    jumpOnceShown(leader);
    setTab(on);
    windowPanel.setState({ shown: true });
  };

  useCommands([
    {
      id: 'git-window-panel',
      label,
      icon,
      keys: 'app.details',
      leader: 'leader.diff',
      replaces: ['details', `${OPEN_GIT}-chat`],
      run: toggleWindowPanel,
    },
    {
      id: 'git-window-go-git',
      label: definition('leader.go-git').label,
      icon: GitBranch,
      leader: 'leader.go-git',
      replaces: ['leader.go-git', SHOW_GIT],
      palette: false,
      run: () => goTo('leader.go-git', tab),
    },
    {
      id: 'git-window-history',
      label: definition('leader.git-history').label,
      icon: History,
      leader: 'leader.git-history',
      replaces: ['leader.git-history', SHOW_GIT_HISTORY],
      palette: false,
      run: () => goTo('leader.git-history', 'history'),
    },
  ]);

  return shown;
};

const useName = (ticketKey: string) => {
  const ticket = conversationsOf(useDashboard().data).find((item) => item.key === ticketKey);

  return ticket?.summary || ticket?.branch || ticketKey;
};

export const GitWindow: FC<GitWindowProps> = ({
  ticketKey,
  isOpen,
  onOpenChange,
  view,
  onView,
}) => {
  const [chosen, setExpanded] = useState(true);
  const isMobile = useIsMobile();
  const expanded = chosen || isMobile;

  const [tab, setTab] = useState<GitPanelTab>(view.kind === 'commit' ? 'history' : 'changes');

  const scope: DiffScope = view.kind === 'diff' ? view.scope : 'working';
  const sideWidth = useSidebarWidth('details');
  const panelShown = usePanelCommands(tab, setTab);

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
        <Dialog className="diff-dialog diff-window" data-diff-window {...{ [VIM.window]: true }}>
          <ExpandedRail active={expanded} onNavigate={() => setOpen(false)} />
          <div className="expanded-view-content">
            <WindowHeading
              ticketKey={ticketKey}
              expanded={expanded}
              onExpanded={isMobile ? undefined : setExpanded}
            />
            <CompareWithWorkingTree
              value={(id) => {
                onView({ kind: 'diff', scope: commitScope(id) });
                setTab('changes');
              }}
            >
              <div className="git-window-body">
                <div className="git-window-center">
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
                    style={cssVars({ '--git-side-width': `${sideWidth}px` })}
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
