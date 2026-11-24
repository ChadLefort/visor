import type { GIT_CHANGES, GitAction, GitFileChange } from '@visor/shared/git';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { copyText } from '@visor/ui/useCopy';
import { Copy, FileDiff, Minus, Plus, Undo2 } from 'lucide-react';

import type { GitSide } from './git-api';

type ChangePlace = {
  side: GitSide;
  paths: string[];
  file?: string;
  /** The file's or folder's path, to copy; a whole side has none. */
  path?: string;
};

const stageItems = (
  side: GitSide,
  paths: string[],
  run: (action: GitAction) => unknown,
): ContextMenuSections[number] => [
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
];

export const changeMenu = (
  { side, paths, file, path }: ChangePlace,
  open: (path: string, side: GitSide) => void,
  run?: (action: GitAction) => unknown,
): ContextMenuSections => [
  [
    file === undefined
      ? undefined
      : { id: 'open', label: 'Open diff', icon: FileDiff, onAction: () => open(file, side) },
    path === undefined
      ? undefined
      : { id: 'copy', label: 'Copy path', icon: Copy, onAction: () => void copyText(path) },
  ],
  run ? stageItems(side, paths, run) : [],
];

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
