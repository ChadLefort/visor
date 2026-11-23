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

// Each side is a top folder of one tree, so both scroll together and take one set of keys.
const entries = (
  status: Pick<GitStatus, 'staged' | 'unstaged'>,
  sections: Record<GitSide, string>,
) => {
  const all = new Map<string, Entry>();

  for (const side of ['staged', 'unstaged'] as const)
    for (const change of status[side])
      all.set(`${sections[side]}/${change.path}`, { side, change });

  return all;
};

/** The side and paths a tree row stands for: a file, a folder, or a whole side. */
const placeOf = (path: string, files: Map<string, Entry>) => {
  const file = files.get(path);

  if (file) return { side: file.side, paths: [file.change.path], file: file.change.path };

  const [section = '', ...rest] = path.replace(/\/$/, '').split('/');
  const side = section === SECTIONS.staged ? 'staged' : 'unstaged';
  const folder = rest.join('/');

  return {
    side,
    paths: folder
      ? [folder]
      : [...files.values()].filter((entry) => entry.side === side).map(({ change }) => change.path),
  } as const;
};

type ChangeTreeProps = {
  status: Pick<GitStatus, 'staged' | 'unstaged'>;
  /** Left out where the files only compare: no menu, and their one folder is `compared`. */
  run?: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
  compared?: string;
};

// The tree keeps its own model, so ChangesTab remounts it by key when the files change.
export const ChangeTree: FC<ChangeTreeProps> = ({ status, run, onOpen, compared }) => {
  const files = entries(status, compared ? { ...SECTIONS, unstaged: compared } : SECTIONS);
  const openMenu = useContextMenu();

  const { model } = useFileTree({
    paths: [...files.keys()],
    gitStatus: [...files].map(([path, { change }]) => ({
      path,
      status: TREE_STATUS[change.change],
    })),
    initialExpansion: 'open',
    flattenEmptyDirectories: true,
    unsafeCSS: TREE_CSS,
    composition: {
      contextMenu: {
        enabled: Boolean(run),
        triggerMode: 'both',
        buttonVisibility: 'when-needed',
        onOpen: (item, context) => {
          if (!run) return;

          const { left, bottom } = context.anchorRect;

          context.close({ restoreFocus: false });
          openMenu?.(
            {
              clientX: left,
              clientY: bottom,
              target: context.anchorElement,
              preventDefault: () => {},
            },
            changeMenu(placeOf(item.path, files), run, onOpen),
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
