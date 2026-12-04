import type { GIT_CHANGES, GitAction, GitFileChange } from '@visor/shared/git/git';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { copyText } from '@visor/ui/controls/useCopy';
import { Copy, FileDiff, FileText, Minus, Plus, Undo2 } from 'lucide-react';

import type { GitSide } from './git-api';

type ChangePlace = {
  side: GitSide;
  paths: string[];
  file?: string;
  path?: string;
  untracked?: boolean;
  multiple?: boolean;
};

const fileCount = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

const stageItems = (
  side: GitSide,
  paths: string[],
  run: (action: GitAction) => unknown,
  counted = false,
): ContextMenuSections[number] => [
  side === 'unstaged'
    ? {
        id: 'stage',
        label: counted ? `Stage ${fileCount(paths.length)}` : 'Stage',
        icon: Plus,
        onAction: () => run({ kind: 'stage', selection: { paths } }),
      }
    : {
        id: 'unstage',
        label: counted ? `Unstage ${fileCount(paths.length)}` : 'Unstage',
        icon: Minus,
        onAction: () => run({ kind: 'unstage', selection: { paths } }),
      },
  side === 'unstaged' && {
    id: 'discard',
    label: counted ? `Discard ${fileCount(paths.length)}` : 'Discard changes',
    icon: Undo2,
    tone: 'danger',
    onAction: () => run({ kind: 'discard', selection: { paths } }),
  },
];

export const bulkChangeMenu = (
  { staged, unstaged }: { staged: string[]; unstaged: string[] },
  run: (action: GitAction) => unknown,
): ContextMenuSections => [
  [
    ...(unstaged.length > 0 ? stageItems('unstaged', unstaged, run, true).slice(0, 1) : []),
    ...(staged.length > 0 ? stageItems('staged', staged, run, true) : []),
    ...(unstaged.length > 0 ? stageItems('unstaged', unstaged, run, true).slice(1) : []),
  ],
];

export const changeMenu = (
  { side, paths, file, path, untracked, multiple }: ChangePlace,
  open: (path: string, side: GitSide) => void,
  run?: (action: GitAction) => unknown,
): ContextMenuSections => [
  [
    file === undefined
      ? undefined
      : {
          id: 'open',
          label: untracked ? 'View file' : 'Open diff',
          icon: untracked ? FileText : FileDiff,
          onAction: () => open(file, side),
        },
    path === undefined
      ? undefined
      : { id: 'copy', label: 'Copy path', icon: Copy, onAction: () => void copyText(path) },
  ],
  run ? stageItems(side, paths, run, Boolean(multiple && paths.length > 1)) : [],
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

export const isDoneResult = (result: unknown) =>
  typeof result === 'object' && result !== null && 'outcome' in result && result.outcome === 'done';

export const lineCounts = ({ added, removed }: GitFileChange) =>
  [added ? `+${added}` : '', removed ? `−${removed}` : ''].filter(Boolean).join(' ');
