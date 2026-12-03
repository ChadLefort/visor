import { useQuery } from '@tanstack/react-query';
import { SHOW_GIT, SHOW_GIT_HISTORY } from '@visor/editor/tab-commands';
import type { GitGraphRow, GitStatus, GitTarget } from '@visor/shared/git/git';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { GitBranch, History, Network } from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

import { usePaneJump } from '~/web/vim/usePaneJump';

import { askVisor } from './ask-visor';
import { BranchRow } from './BranchRow';
import { ChangesBar, ChangesTab } from './ChangesTab';
import { CommitComposer } from './CommitComposer';
import { ConflictBanner } from './ConflictBanner';
import { useGitActions } from './git-actions';
import type { GitActions } from './git-actions';
import { statusQuery } from './git-api';
import type { GitSide } from './git-api';
import { GitDialogs } from './GitDialogs';
import { GitTabBones } from './GitSkeletons';
import { GraphRows } from './GraphRows';
import { GitMenu } from './PanelFooter';
import { useRowKeys } from './row-keys';
import './assets/git.css';

export type GitPanelTab = 'changes' | 'history';

type GitPanelProps = {
  target: GitTarget;
  tab: GitPanelTab;
  onTab: (tab: GitPanelTab) => void;
  onOpenFile: (path: string, side: GitSide) => void;
  onOpenCommit: (row: GitGraphRow) => void;
  onOpenGraph?: () => void;
  selectedCommit?: string;
  changes?: ReactNode;
  changesBar?: ReactNode;
  onAsked?: (key: string) => void;
};

type GitTabProps = GitPanelProps & {
  draft?: string;
  onDraft?: (draft: string) => void;
};

type PanelBodyProps = Omit<GitPanelProps, 'tab' | 'onTab'> & {
  status: GitStatus;
  actions: GitActions;
  onTab: (tab: GitPanelTab) => void;
  draft: string;
  onDraft: (draft: string) => void;
};

const ChangesBody: FC<PanelBodyProps> = ({
  target,
  status,
  actions,
  onOpenFile,
  onTab,
  changes,
  onAsked,
  draft,
  onDraft,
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
      {!changes && !status.operation && (
        <CommitComposer
          target={target}
          status={status}
          message={draft}
          onChange={onDraft}
          run={actions.run}
          onAsk={() => void ask({ intent: 'commit' })}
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

export const GitTab: FC<GitTabProps> = ({ tab, onTab, changesBar, draft, onDraft, ...props }) => {
  const status = useGitStatus(props.target);
  const [localDraft, setLocalDraft] = useState('');
  const setDraft = onDraft ?? setLocalDraft;

  const actions = useGitActions(props.target, {
    onDone: (action) => {
      if (action.kind === 'commit') setDraft('');
    },
  });

  const body = {
    ...props,
    actions,
    onTab,
    draft: draft ?? localDraft,
    onDraft: setDraft,
  };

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
          <GitMenu status={status.data} run={actions.run} />
        </header>
      )}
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

export const GitPanel: FC<GitPanelProps> = ({ tab, onTab, ...props }) => {
  const [draft, setDraft] = useState('');

  return (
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
            <GitTab {...props} tab={id} onTab={onTab} draft={draft} onDraft={setDraft} />
          </TabPanel>
        ))}
      </Tabs>
    </aside>
  );
};
