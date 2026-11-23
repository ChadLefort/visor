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
import { ChangesTab } from './ChangesTab';
import { ConflictBanner } from './ConflictBanner';
import { type GitActions, useGitActions } from './git-actions';
import { gitCalls, type GitSide, statusQuery } from './git-api';
import { GitDialogs } from './GitDialogs';
import { GraphRows } from './GraphRows';
import { PanelFooter } from './PanelFooter';
import { useRowKeys } from './row-keys';
import './assets/git.css';

type GitPanelTab = 'changes' | 'history';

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
  /** Beside the branch on the Changes tab, like a conversation's choice of comparison. */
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

// A poll of a read with nothing to show puts the skeleton back over its error, so a status that
// never loaded waits for Try again; one that has loaded backs off while it fails.
const statusPoll = (state: QueryState<GitStatus>) => {
  if (!state.fetchFailureCount) return POLL_MS;

  return state.data ? Math.min(POLL_MS * 2 ** state.fetchFailureCount, 60_000) : false;
};

/** A checkout's Git: its changes to stage and commit, and its history, beside the code or a chat. */
export const GitPanel: FC<GitPanelProps> = ({ tab, onTab, changesBar, ...props }) => {
  const status = useQuery({
    ...statusQuery(props.target),
    refetchInterval: (query) => statusPoll(query.state),
  });

  const actions = useGitActions(props.target);
  const rowKeys = useRowKeys();
  const count = status.data ? status.data.staged.length + status.data.unstaged.length : undefined;

  return (
    <aside className="git-panel" aria-label="Git" onKeyDown={rowKeys}>
      <Tabs
        className="git-panel-frame"
        selectedKey={tab}
        onSelectionChange={(key) => onTab(key === 'history' ? 'history' : 'changes')}
      >
        <TabList aria-label="Git" className="git-panel-tabs">
          <Tab id="changes">
            Changes {count ? <span className="git-count">{count}</span> : null}
          </Tab>
          <Tab id="history">History</Tab>
        </TabList>
        {status.data && (
          <div className="git-panel-head">
            <BranchRow status={status.data} run={actions.run} />
            {tab === 'changes' && changesBar}
          </div>
        )}
        {status.isPending && <Loading label="Reading Git" />}
        {status.error && !status.data && (
          <ErrorNotice retry={() => void status.refetch()}>{errorText(status.error)}</ErrorNotice>
        )}
        {status.data && (
          <>
            <TabPanel id="changes" className="git-panel-body">
              <ChangesBody {...props} status={status.data} actions={actions} onTab={onTab} />
            </TabPanel>
            <TabPanel id="history" className="git-panel-body">
              <HistoryBody {...props} status={status.data} actions={actions} onTab={onTab} />
            </TabPanel>
          </>
        )}
      </Tabs>
      <GitDialogs {...actions.dialogs} />
    </aside>
  );
};
