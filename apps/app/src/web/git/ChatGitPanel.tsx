import type { FileDiffMetadata } from '@pierre/diffs';
import { useQueryClient } from '@tanstack/react-query';
import { scopeLabels } from '@visor/shared/git/diff-scopes';
import type { DiffScope } from '@visor/shared/git/diff-scopes';
import type { GitFileChange, GitGraphRow } from '@visor/shared/git/git';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { GitCommitHorizontal } from 'lucide-react';
import type { FC } from 'react';

import { useWorkspaceDiff } from '~/web/diff/useWorkspaceDiff';

import { ScopeChanges } from './ChangesTab';
import { ChatVmBar } from './ChatVmBar';
import { statusQuery } from './git-api';
import type { GitSide } from './git-api';
import type { GitView } from './git-views';
import { GitEmpty } from './GitEmpty';
import { GitPanel, GitTab } from './GitPanel';
import type { GitPanelTab } from './GitPanel';
import { TreeBones } from './GitSkeletons';
import { ScopePicker } from './ScopePicker';

export type ChatGitView = { kind: 'diff'; scope: DiffScope; file?: string } | GitView;

type ScopeFilesProps = { ticketKey: string; scope: DiffScope; onOpen: (file: string) => void };

const CHANGES: Record<FileDiffMetadata['type'], GitFileChange['change']> = {
  new: 'added',
  deleted: 'deleted',
  change: 'modified',
  'rename-pure': 'renamed',
  'rename-changed': 'renamed',
};

const sum = (file: FileDiffMetadata, lines: 'additionLines' | 'deletionLines') =>
  file.hunks.reduce((total, hunk) => total + hunk[lines], 0);

const asChange = (file: FileDiffMetadata): GitFileChange => ({
  path: file.name,
  oldPath: file.prevName,
  change: CHANGES[file.type],
  added: sum(file, 'additionLines'),
  removed: sum(file, 'deletionLines'),
});

const ScopeFiles: FC<ScopeFilesProps> = ({ ticketKey, scope, onOpen }) => {
  const diff = useWorkspaceDiff(ticketKey, scope);

  if (diff.isPending) return <TreeBones label="Reading the diff" />;

  if (diff.error) {
    return <ErrorNotice retry={() => void diff.refetch()}>{errorText(diff.error)}</ErrorNotice>;
  }

  if (diff.data && !diff.data.snapshot.available) {
    return (
      <GitEmpty icon={GitCommitHorizontal} title="Can't compare">
        <p>{diff.data.snapshot.reason}</p>
      </GitEmpty>
    );
  }

  return (
    <ScopeChanges
      compared={scopeLabels(scope).full}
      files={(diff.data?.files ?? []).map(asChange)}
      onOpen={onOpen}
    />
  );
};

type ChatGitPanelProps = {
  ticketKey: string;
  scope: DiffScope;
  onScope: (scope: DiffScope) => void;
  tab: GitPanelTab;
  onTab: (tab: GitPanelTab) => void;
  onOpen: (view: ChatGitView) => void;
  showing?: ChatGitView;
};

type ChatGitTabProps = ChatGitPanelProps & {
  draft?: string;
  onDraft?: (draft: string) => void;
};

const useChatGit = ({ ticketKey, scope, onScope, onOpen, showing }: ChatGitPanelProps) => {
  const client = useQueryClient();
  const target = { key: ticketKey };

  return {
    target,
    onOpenFile: (path: string, side: GitSide) => {
      const status = client.getQueryData(statusQuery(target).queryKey);

      const untracked =
        side === 'unstaged' &&
        status?.unstaged.some((file) => file.path === path && file.change === 'untracked');

      onOpen(
        untracked ? { kind: 'change', side, path } : { kind: 'diff', scope: 'working', file: path },
      );
    },
    onOpenCommit: (row: GitGraphRow) => onOpen({ kind: 'commit', id: row.id }),
    selectedCommit: showing?.kind === 'commit' ? showing.id : undefined,
    vmBar: <ChatVmBar ticketKey={ticketKey} />,
    changesBar: <ScopePicker ticketKey={ticketKey} scope={scope} onScope={onScope} />,
    changes:
      scope === 'working' ? undefined : (
        <ScopeFiles
          ticketKey={ticketKey}
          scope={scope}
          onOpen={(file) => onOpen({ kind: 'diff', scope, file })}
        />
      ),
  };
};

export const ChatGitPanel: FC<ChatGitPanelProps> = (props) => (
  <GitPanel {...useChatGit(props)} tab={props.tab} onTab={props.onTab} />
);

export const ChatGitTab: FC<ChatGitTabProps> = (props) => (
  <GitTab
    {...useChatGit(props)}
    tab={props.tab}
    onTab={props.onTab}
    draft={props.draft}
    onDraft={props.onDraft}
  />
);
