import type { FileDiffMetadata } from '@pierre/diffs';
import { errorText } from '@visor/ui/api';
import {
  ArrowRightLeft,
  FileMinus,
  FilePen,
  FilePlus,
  FileQuestionMark,
  FolderGit2,
  GitBranch,
} from 'lucide-react';

import { useWorkspaceDiff } from '~/web/diff/useWorkspaceDiff';

import { DetailRow } from './StatusDetailRow';

// Git change kinds, styled with the theme's colors as in the file tree and finder.
const KINDS = [
  { kind: 'added', label: 'added', icon: FilePlus },
  { kind: 'modified', label: 'modified', icon: FilePen },
  { kind: 'renamed', label: 'renamed', icon: ArrowRightLeft },
  { kind: 'deleted', label: 'deleted', icon: FileMinus },
  { kind: 'untracked', label: 'untracked', icon: FileQuestionMark },
] as const;

type ChangeKind = (typeof KINDS)[number]['kind'];

const KIND_OF: Record<FileDiffMetadata['type'], ChangeKind> = {
  new: 'added',
  change: 'modified',
  'rename-pure': 'renamed',
  'rename-changed': 'renamed',
  deleted: 'deleted',
};

const ChangeCounts = ({ diff }: { diff: ReturnType<typeof useWorkspaceDiff> }) => {
  if (diff.isPending) return <span className="status-muted">Checking…</span>;

  if (diff.error) return <span className="status-muted">{errorText(diff.error)}</span>;

  const { snapshot, files } = diff.data;

  if (!snapshot.available) return <span className="status-muted">{snapshot.reason}</span>;

  const counts = new Map<ChangeKind, number>([['untracked', snapshot.untracked.length]]);

  for (const file of files)
    counts.set(KIND_OF[file.type], (counts.get(KIND_OF[file.type]) ?? 0) + 1);

  const shown = KINDS.filter(({ kind }) => counts.get(kind));

  if (!shown.length) return <span className="status-muted">No changes</span>;

  return (
    <span className="status-changes">
      {shown.map(({ kind, label, icon: Icon }) => (
        <span key={kind} className="status-change" data-kind={kind}>
          <Icon size={14} aria-hidden="true" />
          {counts.get(kind)} {label}
        </span>
      ))}
    </span>
  );
};

type BranchDetailsProps = { ticketKey: string; path: string; branch?: string | null };

/** The branch, where it's checked out and what changed, read when the popover opens. */
export const BranchDetails = ({ ticketKey, path, branch }: BranchDetailsProps) => {
  const working = useWorkspaceDiff(ticketKey, 'working');
  const against = useWorkspaceDiff(ticketKey, 'branch');

  return (
    <dl className="status-details">
      {branch && (
        <DetailRow icon={GitBranch} label="Branch" tone="branch">
          <span className="status-mono">{branch}</span>
        </DetailRow>
      )}
      <DetailRow icon={FolderGit2} label="Folder" tone="folder">
        <span className="status-mono">{path}</span>
      </DetailRow>
      <DetailRow icon={FilePen} label="Uncommitted">
        <ChangeCounts diff={working} />
      </DetailRow>
      {branch && (
        <DetailRow icon={GitBranch} label="Changed from main">
          <ChangeCounts diff={against} />
        </DetailRow>
      )}
    </dl>
  );
};
