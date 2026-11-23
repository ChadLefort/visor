import { type QueryState, useQuery } from '@tanstack/react-query';
import type { GitGraphRow, GitStatus, GitTarget } from '@visor/shared/git';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { Loading } from '@visor/ui/ui';
import { Network } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

import { BranchRow } from './BranchRow';
import { ChangesBar, ChangesTab } from './ChangesTab';
import { ConflictBanner } from './ConflictBanner';
import { type GitActions, useGitActions } from './git-actions';
import { gitCalls, type GitSide, statusQuery } from './git-api';
import { GitDialogs } from './GitDialogs';
import { GraphRows } from './GraphRows';
import { PanelFooter } from './PanelFooter';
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

const useAsk =
  (target: GitTarget, onAsked?: (key: string) => void) => async (intent: 'commit' | 'resolve') => {
    try {
      const { key } = await gitCalls(target).ask(intent);

      if (onAsked) return onAsked(key);

      toast.success(
        intent === 'commit' ? 'Asked Visor to commit' : 'Asked Visor to resolve the conflicts',
      );
    } catch (error) {
      toast.error("Couldn't ask Visor", { error });
    }
  };

type PanelBodyProps = Omit<GitPanelProps, 'tab' | 'onTab'> & {
  status: GitStatus;
  actions: GitActions;
  onTab: (tab: GitPanelTab) => void;
};

const ChangesBody: FC<PanelBodyProps> = ({
  target,
  status,
  actions,
  onOpenFile,
  onTab,
  changes,
  onAsked,
}) => {
  const ask = useAsk(target, onAsked);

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
          onAsk={() => void ask('resolve')}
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
        <PanelFooter status={status} run={actions.run} onAsk={() => void ask('commit')} />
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
}) => (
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
    />
  </>
);

const POLL_MS = 4000;

const FAILING_POLL_MS = 30_000;

// A poll of a read with nothing to show puts the skeleton back over its error, so a status that
// never loaded waits for Try again; one that has loaded polls slowly while it fails.
const statusPoll = (state: QueryState<GitStatus>) => {
  if (!state.fetchFailureCount) return POLL_MS;

  return state.data ? FAILING_POLL_MS : false;
};

const useGitStatus = (target: GitTarget) =>
  useQuery({ ...statusQuery(target), refetchInterval: (query) => statusPoll(query.state) });

type GitTabProps = Omit<GitPanelProps, 'tab'> & { tab: GitPanelTab };

/**
 * One of Git's tabs for a checkout: where its branch stands, with any `changesBar` beside it on
 * Changes, and the changes to stage and commit or the history. A panel's tab list hosts it.
 */
export const GitTab: FC<GitTabProps> = ({ tab, onTab, changesBar, ...props }) => {
  const status = useGitStatus(props.target);
  const actions = useGitActions(props.target);

  return (
    <>
      {status.data && (
        <div className="git-panel-head">
          <BranchRow status={status.data} run={actions.run} />
        </div>
      )}
      {status.data && tab === 'changes' && <ChangesBar leading={changesBar} />}
      {status.isPending && <Loading label="Reading Git" />}
      {status.error && !status.data && (
        <ErrorNotice retry={() => void status.refetch()}>{errorText(status.error)}</ErrorNotice>
      )}
      {status.data &&
        (tab === 'changes' ? (
          <ChangesBody {...props} status={status.data} actions={actions} onTab={onTab} />
        ) : (
          <HistoryBody {...props} status={status.data} actions={actions} onTab={onTab} />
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
      <TabList aria-label="Git" className="panel-tabs">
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
