import type { GitStatus as TreeStatus } from '@pierre/trees';
import { FileTree, useFileTree } from '@pierre/trees/react';
import { TREE_CSS } from '@visor/editor/tree/tree-css';
import type { GitAction, GitFileChange, GitStatus } from '@visor/shared/git';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { FC } from 'react';

import { changeMenu, lineCounts } from './change-menu';
import type { GitSide } from './git-api';

const SECTIONS: Record<GitSide, string> = { staged: 'Staged', unstaged: 'Unstaged' };

const TREE_STATUS: Record<GitFileChange['change'], TreeStatus> = {
  added: 'added',
  modified: 'modified',
  deleted: 'deleted',
  renamed: 'renamed',
  copied: 'added',
  typechange: 'modified',
  untracked: 'untracked',
  conflicted: 'modified',
};

type Entry = { side: GitSide; change: GitFileChange };

// Each side is a top folder of one tree, so both scroll together and take one set of keys. A
// comparison has one side, so its files start at the repository's own folders.
const entries = (status: Pick<GitStatus, 'staged' | 'unstaged'>, compared: boolean) => {
  const all = new Map<string, Entry>();

  for (const side of ['staged', 'unstaged'] as const)
    for (const change of status[side])
      all.set(compared ? change.path : `${SECTIONS[side]}/${change.path}`, { side, change });

  return all;
};

/** The side and paths a tree row stands for: a file, a folder, or a whole side. */
const placeOf = (path: string, files: Map<string, Entry>, compared: boolean) => {
  const file = files.get(path);

  if (file)
    return {
      side: file.side,
      paths: [file.change.path],
      file: file.change.path,
      path: file.change.path,
    };

  const parts = path.replace(/\/$/, '').split('/');
  const side = !compared && parts[0] === SECTIONS.staged ? 'staged' : 'unstaged';
  const folder = (compared ? parts : parts.slice(1)).join('/');

  return {
    side,
    path: folder || undefined,
    paths: folder
      ? [folder]
      : [...files.values()].filter((entry) => entry.side === side).map(({ change }) => change.path),
  } as const;
};

// A clicked row keeps the tree's focus without the keyboard's ring, as the app's other controls do.
// In a narrow tree, line counts that don't fit end in an ellipsis rather than lose their start.
const ROW_CSS = `
  [data-type='item'][data-item-focused='true']:not(:focus-visible)::before {
    outline: none;
  }

  [data-item-section='decoration'] > span {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

type ChangeTreeProps = {
  status: Pick<GitStatus, 'staged' | 'unstaged'>;
  /** Left out where the files only compare, whose menu only opens and copies. */
  run?: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
  /** What the files compare with, for a comparison's tree. */
  compared?: string;
};

// The tree keeps its own model, so ChangesTab remounts it by key when the files change.
export const ChangeTree: FC<ChangeTreeProps> = ({ status, run, onOpen, compared }) => {
  const files = entries(status, Boolean(compared));
  const openMenu = useContextMenu();

  const { model } = useFileTree({
    paths: [...files.keys()],
    gitStatus: [...files].map(([path, { change }]) => ({
      path,
      status: TREE_STATUS[change.change],
    })),
    initialExpansion: 'open',
    flattenEmptyDirectories: true,
    unsafeCSS: TREE_CSS + ROW_CSS,
    composition: {
      contextMenu: {
        enabled: true,
        triggerMode: 'both',
        buttonVisibility: 'when-needed',
        onOpen: (item, context) => {
          const { left, bottom } = context.anchorRect;

          context.close({ restoreFocus: false });
          openMenu?.(
            {
              clientX: left,
              clientY: bottom,
              target: context.anchorElement,
              preventDefault: () => {},
            },
            changeMenu(placeOf(item.path, files, Boolean(compared)), onOpen, run),
          );
        },
      },
    },
    onSelectionChange: (paths) => {
      const file = files.get(paths.at(-1) ?? '');

      if (file) onOpen(file.change.path, file.side);
    },
    renderRowDecoration: ({ item }) => {
      const file = files.get(item.path);
      const counts = file && lineCounts(file.change);

      return counts ? { text: counts } : null;
    },
  });

  return (
    <FileTree className="diff-file-tree git-change-tree" model={model} aria-label="Changed files" />
  );
};
