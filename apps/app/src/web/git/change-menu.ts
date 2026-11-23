import type { GIT_CHANGES, GitAction, GitFileChange } from '@visor/shared/git';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { FileDiff, Minus, Plus, Undo2 } from 'lucide-react';

import type { GitSide } from './git-api';

type ChangePlace = {
  side: GitSide;
  /** A file, a folder, or every path of the side. */
  paths: string[];
  /** The file, to open its diff. */
  file?: string;
};

/** Stage, unstage or discard a file or folder, and open a file's diff. */
export const changeMenu = (
  { side, paths, file }: ChangePlace,
  run: (action: GitAction) => unknown,
  open: (path: string, side: GitSide) => void,
): ContextMenuSections => [
  [
    file
      ? { id: 'open', label: 'Open diff', icon: FileDiff, onAction: () => open(file, side) }
      : undefined,
  ],
  [
    side === 'unstaged'
      ? {
          id: 'stage',
          label: 'Stage',
          icon: Plus,
          onAction: () => run({ kind: 'stage', selection: { paths } }),
        }
      : {
          id: 'unstage',
          label: 'Unstage',
          icon: Minus,
          onAction: () => run({ kind: 'unstage', selection: { paths } }),
        },
    side === 'unstaged' && {
      id: 'discard',
      label: 'Discard changes',
      icon: Undo2,
      tone: 'danger',
      onAction: () => run({ kind: 'discard', selection: { paths } }),
    },
  ],
];

/** How a change shows in the row: its letter and its line counts. */
export const CHANGE_LETTERS: Record<(typeof GIT_CHANGES)[number], string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  typechange: 'T',
  untracked: 'U',
  conflicted: '!',
};

export const lineCounts = ({ added, removed }: GitFileChange) =>
  [added ? `+${added}` : '', removed ? `−${removed}` : ''].filter(Boolean).join(' ');
