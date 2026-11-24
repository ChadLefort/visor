import { useQuery } from '@tanstack/react-query';
import { SHOW_GIT, SHOW_GIT_HISTORY } from '@visor/editor/tab-commands';
import type { GitGraphRow, GitStatus, GitTarget } from '@visor/shared/git';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { GitBranch, History, Network } from 'lucide-react';
import { type FC, type ReactNode, useState } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

import { usePaneJump } from '@/web/vim/usePaneJump';

import { askVisor } from './ask-visor';
import { BranchRow } from './BranchRow';
import { ChangesBar, ChangesTab } from './ChangesTab';
import { ConflictBanner } from './ConflictBanner';
import { type GitActions, useGitActions } from './git-actions';
import { type GitSide, statusQuery } from './git-api';
import { GitDialogs } from './GitDialogs';
import { GitTabBones } from './GitSkeletons';
import { GraphRows } from './GraphRows';
import { GitMenu, PanelFooter } from './PanelFooter';
import { useRowKeys } from './row-keys';
import './assets/git.css';

export type GitPanelTab = 'changes' | 'history';

type GitPanelProps = {
  target: GitTarget;
  tab: GitPanelTab;
  onTab: (tab: GitPanelTab) => void;
  onOpenFile: (path: string, side: GitSide) => void;
  onOpenCommit: (row: GitGraphRow) => void;
  /** Opens every branch's graph, where there's room for it. */
  onOpenGraph?: () => void;
  selectedCommit?: string;
  /** In place of the working tree's changes, like a conversation's diff against main. */
  changes?: ReactNode;
  /** Above the changes, beside how they show, like a conversation's choice of comparison. */
  changesBar?: ReactNode;
  /** Opens the conversation Visor was asked in, for a panel with none of its own, like a Code folder's. */
  onAsked?: (key: string) => void;
};

type PanelBodyProps = Omit<GitPanelProps, 'tab' | 'onTab'> & {
  status: GitStatus;
  actions: GitActions;
  onTab: (tab: GitPanelTab) => void;
  committing: boolean;
  onCommitting: (committing: boolean) => void;
};

const ChangesBody: FC<PanelBodyProps> = ({
  target,
  status,
  actions,
  onOpenFile,
  onTab,
  changes,
  onAsked,
  committing,
  onCommitting,
}) => {
  const ask = askVisor(target, onAsked);

  return (
    <>
      {status.agents.length > 0 && (
        <p className="git-agent-note">
          Visor is working in this checkout. A commit now can include its unfinished edits.
        </p>
      )}
      {status.operation && (
        <ConflictBanner
          operation={status.operation}
          run={actions.run}
          onAsk={() => void ask({ intent: 'resolve' })}
          onOpen={(path) => onOpenFile(path, 'unstaged')}
        />
      )}
      {changes ?? (
        <ChangesTab
          status={status}
          run={actions.run}
          onOpen={onOpenFile}
          onHistory={() => onTab('history')}
        />
      )}
      {!changes && (
        <PanelFooter
          status={status}
          run={actions.run}
          onAsk={() => void ask({ intent: 'commit' })}
          committing={committing}
          onCommitting={onCommitting}
        />
      )}
    </>
  );
};

const HistoryBody: FC<PanelBodyProps> = ({
  target,
  status,
  actions,
  onOpenCommit,
  onOpenGraph,
  selectedCommit,
  onAsked,
}) => {
  const jump = usePaneJump({
    leader: 'leader.git-history',
    icon: History,
    replaces: SHOW_GIT_HISTORY,
  });

  return (
    <>
      {onOpenGraph && (
        <div className="git-history-bar">
          <span>This branch and {status.defaultBranch ?? 'its upstream'}</span>
          <Button className="button button-quiet" onPress={onOpenGraph}>
            <Network size={14} aria-hidden="true" />
            Full graph
          </Button>
        </div>
      )}
      <GraphRows
        target={target}
        filters={{ scope: 'branch' }}
        variant="panel"
        label="History"
        selected={selectedCommit}
        onOpen={onOpenCommit}
        status={status}
        actions={actions}
        onAsked={onAsked}
        paneJump={jump}
      />
    </>
  );
};

const useGitStatus = (target: GitTarget) => useQuery(statusQuery(target));

type GitTabProps = Omit<GitPanelProps, 'tab'> & { tab: GitPanelTab };

/**
 * One of Git's tabs for a checkout: where its branch stands, with any `changesBar` beside it on
 * Changes, and the changes to stage and commit or the history. A panel's tab list hosts it.
 */
export const GitTab: FC<GitTabProps> = ({ tab, onTab, changesBar, ...props }) => {
  const status = useGitStatus(props.target);
  const actions = useGitActions(props.target);
  const [committing, setCommitting] = useState(false);
  const body = { ...props, actions, onTab, committing, onCommitting: setCommitting };

  const jump = usePaneJump({
    leader: 'leader.go-git',
    icon: GitBranch,
    replaces: SHOW_GIT,
    shown: Boolean(status.data),
  });

  return (
    <>
      {status.data && (
        <header className="git-panel-head" {...jump}>
          <BranchRow status={status.data} run={actions.run} />
          {/* Committing by hand happens under the changes, so it goes there from History. */}
          <GitMenu
            status={status.data}
            run={actions.run}
            onCommit={() => {
              onTab('changes');
              setCommitting(true);
            }}
          />
        </header>
      )}
      {/* With nothing changed and nothing to compare, there's nothing to show a tree or list of. */}
      {status.data &&
        tab === 'changes' &&
        (changesBar || status.data.staged.length + status.data.unstaged.length > 0) && (
          <ChangesBar leading={changesBar} />
        )}
      {status.isPending && (
        <GitTabBones
          tab={tab}
          comparison={Boolean(changesBar)}
          historyBar={Boolean(props.onOpenGraph)}
        />
      )}
      {status.error && !status.data && (
        <ErrorNotice retry={() => void status.refetch()}>{errorText(status.error)}</ErrorNotice>
      )}
      {status.data &&
        (tab === 'changes' ? (
          <ChangesBody {...body} status={status.data} />
        ) : (
          <HistoryBody {...body} status={status.data} />
        ))}
      <GitDialogs {...actions.dialogs} />
    </>
  );
};

const ChangesCount: FC<{ target: GitTarget }> = ({ target }) => {
  const { data } = useGitStatus(target);
  const count = data ? data.staged.length + data.unstaged.length : 0;

  return count ? <span className="git-count">{count}</span> : null;
};

/** A checkout's Git: its changes to stage and commit, and its history, beside the code or a chat. */
export const GitPanel: FC<GitPanelProps> = ({ tab, onTab, ...props }) => (
  <aside className="git-panel" aria-label="Git" onKeyDown={useRowKeys()}>
    <Tabs
      className="git-panel-frame"
      selectedKey={tab}
      onSelectionChange={(key) => onTab(key === 'history' ? 'history' : 'changes')}
    >
      <TabList aria-label="Git" className="panel-tabs" {...{ [VIM.pane]: true }}>
        <Tab id="changes">
          Changes <ChangesCount target={props.target} />
        </Tab>
        <Tab id="history">History</Tab>
      </TabList>
      {(['changes', 'history'] as const).map((id) => (
        <TabPanel key={id} id={id} className="git-panel-body">
          <GitTab {...props} tab={id} onTab={onTab} />
        </TabPanel>
      ))}
    </Tabs>
  </aside>
);
