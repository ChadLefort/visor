import type { FileTree as FileTreeModel, GitStatus as TreeStatus } from '@pierre/trees';
import { FileTree, useFileTree, useFileTreeSelection } from '@pierre/trees/react';
import { TREE_CSS } from '@visor/editor/tree/tree-css';
import type { GitAction, GitFileChange, GitStatus } from '@visor/shared/git/git';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { useEffect, useRef } from 'react';
import type { FC, RefObject } from 'react';

import { bulkChangeMenu, changeMenu, isDoneResult, lineCounts } from './change-menu';
import type { GitSide } from './git-api';
import { SelectionBar } from './SelectionBar';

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

const trimSlash = (value: string) => value.replace(/\/+$/, '');

const isPathSelected = (path: string, selected: readonly string[]) => {
  const normalized = trimSlash(path);

  return selected.some((each) => trimSlash(each) === normalized);
};

const entries = (status: Pick<GitStatus, 'staged' | 'unstaged'>, compared: boolean) => {
  const all = new Map<string, Entry>();

  for (const side of ['staged', 'unstaged'] as const) {
    for (const change of status[side]) {
      all.set(compared ? change.path : `${SECTIONS[side]}/${change.path}`, { side, change });
    }
  }

  return all;
};

const resolveSelection = (selectedPaths: readonly string[], files: Map<string, Entry>) => {
  const picked: Record<GitSide, Set<string>> = { staged: new Set(), unstaged: new Set() };

  for (const selected of selectedPaths) {
    const direct = files.get(selected);

    if (direct) {
      picked[direct.side].add(direct.change.path);
      continue;
    }

    const prefix = `${trimSlash(selected)}/`;

    for (const [key, entry] of files) {
      if (key.startsWith(prefix)) picked[entry.side].add(entry.change.path);
    }
  }

  const ordered = (side: GitSide) =>
    [...files.values()]
      .filter((entry) => entry.side === side && picked[side].has(entry.change.path))
      .map((entry) => entry.change.path);

  return { staged: ordered('staged'), unstaged: ordered('unstaged') };
};

const clearTree = (
  tree: FileTreeModel | undefined,
  clearing: RefObject<boolean>,
  selected: RefObject<readonly string[]>,
) => {
  if (!tree) return;

  clearing.current = true;

  try {
    for (const path of tree.getSelectedPaths()) tree.getItem(path)?.deselect();
  } finally {
    clearing.current = false;
    selected.current = [];
  }
};

const placeOf = (path: string, files: Map<string, Entry>, compared: boolean) => {
  const file = files.get(path);

  if (file) {
    return {
      side: file.side,
      paths: [file.change.path],
      file: file.change.path,
      path: file.change.path,
      untracked: file.side === 'unstaged' && file.change.change === 'untracked',
    };
  }

  const parts = path.replace(/\/$/, '').split('/');
  const side = !compared && parts[0] === SECTIONS.staged ? 'staged' : 'unstaged';
  const directory = (compared ? parts : parts.slice(1)).join('/');

  return {
    side,
    path: directory || undefined,
    paths: directory
      ? [directory]
      : [...files.values()].filter((entry) => entry.side === side).map(({ change }) => change.path),
  } as const;
};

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
  run?: (action: GitAction) => unknown;
  onOpen: (path: string, side: GitSide) => void;
  compared?: boolean;
};

type TreeMenuContext = {
  files: Map<string, Entry>;
  compared: boolean;
  selectedRef: RefObject<readonly string[]>;
  clear: () => void;
  onOpen: (path: string, side: GitSide) => void;
  run?: (action: GitAction) => unknown;
  runBulk?: (action: GitAction) => Promise<unknown>;
};

const treeMenuFor = (path: string, context: TreeMenuContext) => {
  const { files, compared, selectedRef, clear, onOpen, run, runBulk } = context;
  const picked = selectedRef.current;
  const included = isPathSelected(path, picked);

  if (runBulk && included && picked.length > 1) {
    const resolved = resolveSelection(picked, files);

    if (resolved.staged.length + resolved.unstaged.length > 1) {
      return bulkChangeMenu(resolved, runBulk);
    }
  }

  if (runBulk && !included && picked.length > 0) clear();

  return changeMenu(placeOf(path, files, compared), onOpen, run);
};

const useChangeTree = ({ status, run, onOpen, compared = false }: ChangeTreeProps) => {
  const files = entries(status, compared);
  const openMenu = useContextMenu();
  const modelRef = useRef<FileTreeModel | undefined>(undefined);
  const selectedRef = useRef<readonly string[]>([]);
  const modifierRef = useRef(false);
  const clearingRef = useRef(false);
  const clear = () => clearTree(modelRef.current, clearingRef, selectedRef);

  const runBulk = run
    ? async (action: GitAction) => {
        const result = await run(action);

        if (isDoneResult(result)) clear();

        return result;
      }
    : undefined;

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
            treeMenuFor(item.path, { files, compared, selectedRef, clear, onOpen, run, runBulk }),
          );
        },
      },
    },
    onSelectionChange: (paths) => {
      selectedRef.current = paths;

      const modified = modifierRef.current;

      modifierRef.current = false;

      if (clearingRef.current || modified || paths.length !== 1) return;

      const file = files.get(paths[0]);

      if (file) onOpen(file.change.path, file.side);
    },
    renderRowDecoration: ({ item }) => {
      const file = files.get(item.path);
      const counts = file && lineCounts(file.change);

      return counts ? { text: counts } : null;
    },
  });

  useEffect(() => {
    modelRef.current = model;
  }, [model]);

  return { model, files, clear, runBulk, modelRef, selectedRef, modifierRef, clearingRef };
};

type TreeListeners = {
  enabled: boolean;
  modelRef: RefObject<FileTreeModel | undefined>;
  selectedRef: RefObject<readonly string[]>;
  modifierRef: RefObject<boolean>;
  clearingRef: RefObject<boolean>;
};

const useTreeListeners = (wrapRef: RefObject<HTMLDivElement | null>, state: TreeListeners) => {
  const { enabled, modelRef, selectedRef, modifierRef, clearingRef } = state;

  useEffect(() => {
    const element = wrapRef.current;

    if (!element) return;

    const noteModifier = (event: MouseEvent | KeyboardEvent) => {
      modifierRef.current = event.shiftKey || event.ctrlKey || event.metaKey;
    };

    const resetModifier = () => {
      modifierRef.current = false;
    };

    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && enabled && selectedRef.current.length > 1) {
        event.preventDefault();
        event.stopPropagation();
        clearTree(modelRef.current, clearingRef, selectedRef);

        return;
      }

      noteModifier(event);
    };

    const onDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !enabled) return;

      if (selectedRef.current.length < 2 || event.target !== document.body) return;

      event.preventDefault();
      clearTree(modelRef.current, clearingRef, selectedRef);
    };

    element.addEventListener('click', noteModifier, true);
    element.addEventListener('click', resetModifier);
    element.addEventListener('keydown', onKeyDownCapture, true);
    element.addEventListener('keydown', resetModifier);
    document.addEventListener('keydown', onDocumentKeyDown);

    return () => {
      element.removeEventListener('click', noteModifier, true);
      element.removeEventListener('click', resetModifier);
      element.removeEventListener('keydown', onKeyDownCapture, true);
      element.removeEventListener('keydown', resetModifier);
      document.removeEventListener('keydown', onDocumentKeyDown);
    };
  }, [wrapRef, enabled, modelRef, selectedRef, modifierRef, clearingRef]);
};

// The tree keeps its own model, so ChangesTab remounts it by key when the files change.
export const ChangeTree: FC<ChangeTreeProps> = (props) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const { model, files, clear, runBulk, ...refs } = useChangeTree(props);

  useTreeListeners(wrapRef, { enabled: Boolean(runBulk), ...refs });

  const selectedPaths = useFileTreeSelection(model);

  const resolved =
    runBulk && selectedPaths.length > 1 ? resolveSelection(selectedPaths, files) : undefined;

  const bulk = Boolean(resolved && resolved.staged.length + resolved.unstaged.length > 1);

  return (
    <div ref={wrapRef} className="git-change-tree-wrap" data-multi-selected={bulk || undefined}>
      {runBulk && bulk && resolved && (
        <SelectionBar
          staged={resolved.staged}
          unstaged={resolved.unstaged}
          run={runBulk}
          onClear={clear}
        />
      )}
      <FileTree
        className="diff-file-tree git-change-tree"
        model={model}
        aria-label="Changed files"
      />
    </div>
  );
};
