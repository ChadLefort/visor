import type { FileDiffMetadata } from '@pierre/diffs';
import type { GitFileChange, GitGraphRow } from '@visor/shared/git';
import type { DiffScope } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { GitCommitHorizontal } from 'lucide-react';
import type { FC } from 'react';

import { scopeLabels } from '@/web/diff/scopes';
import { useWorkspaceDiff } from '@/web/diff/useWorkspaceDiff';

import { ScopeChanges } from './ChangesTab';
import type { GitSide } from './git-api';
import type { GitView } from './git-views';
import { GitEmpty } from './GitEmpty';
import { GitPanel, type GitPanelTab, GitTab } from './GitPanel';
import { TreeBones } from './GitSkeletons';
import { ScopePicker } from './ScopePicker';

/** What a chat's Git window shows in its middle: a comparison's diff, or one of Git's views. */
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

// Against main or the base, the files only read: staging is for the working tree.
const ScopeFiles: FC<ScopeFilesProps> = ({ ticketKey, scope, onOpen }) => {
  const diff = useWorkspaceDiff(ticketKey, scope);

  if (diff.isPending) return <TreeBones label="Reading the diff" />;

  if (diff.error)
    return <ErrorNotice retry={() => void diff.refetch()}>{errorText(diff.error)}</ErrorNotice>;

  // A comparison the checkout can't make, like one against a base branch it never recorded.
  if (diff.data && !diff.data.snapshot.available)
    return (
      <GitEmpty icon={GitCommitHorizontal} title="Can't compare">
        <p>{diff.data.snapshot.reason}</p>
      </GitEmpty>
    );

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

// What a chat's checkout gives Git: the working tree stages, main and the base only compare.
const forChat = ({ ticketKey, scope, onScope, onOpen, showing }: ChatGitPanelProps) => ({
  target: { key: ticketKey },
  onOpenFile: (path: string, side: GitSide) => onOpen({ kind: 'change', side, path }),
  onOpenCommit: (row: GitGraphRow) => onOpen({ kind: 'commit', id: row.id }),
  selectedCommit: showing?.kind === 'commit' ? showing.id : undefined,
  changesBar: <ScopePicker ticketKey={ticketKey} scope={scope} onScope={onScope} />,
  changes:
    scope === 'working' ? undefined : (
      <ScopeFiles
        ticketKey={ticketKey}
        scope={scope}
        onOpen={(file) => onOpen({ kind: 'diff', scope, file })}
      />
    ),
});

/** A chat's Git with its own tabs, as the Git window shows it beside a diff. */
export const ChatGitPanel: FC<ChatGitPanelProps> = (props) => (
  <GitPanel {...forChat(props)} tab={props.tab} onTab={props.onTab} />
);

/** One of a chat's Git tabs, for a panel whose tab list holds it. */
export const ChatGitTab: FC<ChatGitPanelProps> = (props) => (
  <GitTab {...forChat(props)} tab={props.tab} onTab={props.onTab} />
);
