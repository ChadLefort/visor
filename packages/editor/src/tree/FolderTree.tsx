import type { FileTreeDropResult, FileTreeRenameEvent } from '@pierre/trees';
import { FileTree, useFileTree } from '@pierre/trees/react';
import type { CodeTreeFile } from '@visor/shared/code/code';
import { type ContextMenuSections, useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button, IconButton } from '@visor/ui/controls';
import { deepActiveElement, pressMotion } from '@visor/ui/vim/keys';
import { createMotionReader, type MotionKey } from '@visor/ui/vim/motions';
import {
  Copy,
  CopyPlus,
  ExternalLink,
  FilePlus,
  FolderInput,
  FolderPlus,
  ListCollapse,
  PencilLine,
  Trash2,
  X,
} from 'lucide-react';
import {
  type FC,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { EditorLaunchError } from '../open-in/OpenInEditor';
import { useEditorLaunch } from '../open-in/useEditorLaunch';
import { copyPath, foldersOf, nameOf, parentOf, plainPath } from './paths';
import { entriesAt, focusRow, useRowMarking } from './rows';
import { TREE_CSS } from './tree-css';
import { TreeDialogs } from './TreeDialogs';
import { TreeFilter } from './TreeFilter';
import { type TreeActions, useTreeActions } from './useTreeActions';

const ancestors = (path?: string) =>
  (path ?? '')
    .split('/')
    .slice(0, -1)
    .map((_, index, parts) => parts.slice(0, index + 1).join('/'));

// The tree has no Page Down, so half and whole pages move by rows.
const rowMotion = (motion: MotionKey, half: number): MotionKey => {
  switch (motion.motion) {
    case 'half-down':
      return { motion: 'down', count: half };
    case 'half-up':
      return { motion: 'up', count: half };
    case 'page-down':
      return { motion: 'down', count: half * 2 };
    case 'page-up':
      return { motion: 'up', count: half * 2 };
    default:
      return motion;
  }
};

type TreeModel = ReturnType<typeof useFileTree>['model'];

const showRow = (model: TreeModel, selected: string) => {
  for (const path of ancestors(selected)) {
    const item = model.getItem(path);

    if (item && 'expand' in item && !item.isExpanded()) item.expand();
  }

  for (const path of model.getSelectedPaths()) model.getItem(path)?.deselect();

  model.getItem(selected)?.select();
  model.scrollToPath(selected, { offset: 'center' });
};

const revealPath = (model: TreeModel, selected?: string) => {
  if (selected && !model.getSelectedPaths().includes(selected)) showRow(model, selected);
};

// What can be done from the tree, however it's asked for.
type TreeCommands = {
  newFile: (path?: string) => void;
  newFolder: (path?: string) => void;
  undo: (path?: string) => void;
  rename: (path: string) => void;
  move: (path: string) => void;
  duplicate: (path: string) => void;
  trash: (path: string) => void;
};

// A new thing goes in the folder of what's focused, or that folder itself.
const startingPath = (model: TreeModel, path?: string) => {
  const folder = path && model.getItem(path)?.isDirectory() ? path : parentOf(path ?? '');

  return folder ? `${folder}/` : '';
};

const treeCommands = (model: TreeModel, actions: TreeActions): TreeCommands => ({
  newFile: (path) => actions.setDialog({ kind: 'new', path: startingPath(model, path) }),
  newFolder: (path) => actions.setDialog({ kind: 'new-folder', path: startingPath(model, path) }),
  undo: () => actions.undo?.(),
  rename: (path) => {
    model.startRenaming(path);
  },
  move: (path) => actions.setDialog({ kind: 'move', from: path, to: path }),
  duplicate: (path) => actions.duplicate.mutate(path),
  trash: (path) => actions.setDialog({ kind: 'trash', paths: entriesAt(model, path) }),
});

const TREE_KEYS: Record<string, keyof TreeCommands> = {
  a: 'newFile',
  A: 'newFolder',
  r: 'rename',
  d: 'trash',
  u: 'undo',
};

const isHeld = (event: KeyboardEvent) => event.ctrlKey || event.metaKey || event.altKey;

// l, o or Enter on a row. Whether it was the keys' to answer.
const openKey = (
  event: KeyboardEvent,
  model: TreeModel,
  onOpen: (path: string) => void,
  claim: () => void,
) => {
  const focused = model.getFocusedItem();

  if (isHeld(event) || !['l', 'o', 'Enter'].includes(event.key) || !focused) return false;

  if (!focused.isDirectory()) {
    claim();
    onOpen(focused.getPath());

    return true;
  }

  if (event.key !== 'o' || !('toggle' in focused)) return false;

  claim();
  focused.toggle();

  return true;
};

const commandKey = (
  event: KeyboardEvent,
  model: TreeModel,
  commands: TreeCommands | undefined,
  claim: () => void,
) => {
  const command = !isHeld(event) && commands ? TREE_KEYS[event.key] : undefined;

  if (!command) return false;

  claim();

  const focused = model.getFocusedItem();
  const path = focused && plainPath(focused.getPath());

  if (path) commands?.[command](path);
  else if (command === 'newFile' || command === 'newFolder' || command === 'undo')
    commands?.[command]();

  return true;
};

type TreeKeyOptions = {
  model: TreeModel;
  onOpen: (path: string) => void;
  commands?: TreeCommands;
  marking: ReturnType<typeof useRowMarking>;
  openFilter: () => void;
};

// nvim-tree's keys, played as the tree's own arrows: j, k, h closes or goes up, l or o opens. a, A, r
// and d add, rename and remove, and u takes it back, when the view can edit. v marks rows, and / filters.
const useTreeKeys = ({ model, onOpen, commands, marking, openFilter }: TreeKeyOptions) => {
  const [readMotion] = useState(createMotionReader);

  return (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;

    // Typing a new name in the row, which owns its own keys.
    if (deepActiveElement()?.hasAttribute('data-item-rename-input')) return;

    const claim = () => {
      event.preventDefault();
      event.stopPropagation();
    };

    if (marking.key(event, claim)) return;

    if (event.key === '/' && !isHeld(event)) {
      claim();
      openFilter();

      return;
    }

    if (openKey(event, model, onOpen, claim) || commandKey(event, model, commands, claim)) return;

    const motion = readMotion(event.nativeEvent);

    if (motion === 'pending') claim();

    if (!motion || motion === 'pending') return;

    claim();

    const half = Math.max(
      1,
      Math.floor(event.currentTarget.clientHeight / model.getItemHeight() / 2),
    );

    if (!marking.extend(rowMotion(motion, half)))
      pressMotion(deepActiveElement, rowMotion(motion, half));
  };
};

// The row a right click landed on, inside the tree's shadow root.
const rowAt = (event: MouseEvent) => {
  for (const element of event.nativeEvent.composedPath()) {
    if (element instanceof HTMLElement && element.dataset.itemPath)
      return plainPath(element.dataset.itemPath);
  }

  return undefined;
};

// What only looks at the tree, which works whether or not files can change here.
type TreeView = {
  collapseAll: () => void;
  isFile: (path: string) => boolean;
  /** The installed editor, in the desktop app. */
  openInEditor?: { label: string; open: (path: string) => void };
};

const changeItems = (path: string | undefined, commands: TreeCommands, view: TreeView) => [
  {
    id: 'new-file',
    label: 'New file…',
    icon: FilePlus,
    shortcut: 'a',
    onAction: () => commands.newFile(path),
  },
  {
    id: 'new-folder',
    label: 'New folder…',
    icon: FolderPlus,
    shortcut: 'A',
    onAction: () => commands.newFolder(path),
  },
  path &&
    view.isFile(path) && {
      id: 'duplicate',
      label: 'Duplicate',
      icon: CopyPlus,
      onAction: () => commands.duplicate(path),
    },
  path && {
    id: 'rename',
    label: 'Rename',
    icon: PencilLine,
    shortcut: 'r',
    onAction: () => commands.rename(path),
  },
  path && {
    id: 'move',
    label: 'Move…',
    icon: FolderInput,
    onAction: () => commands.move(path),
  },
];

const viewItems = (path: string | undefined, { collapseAll, openInEditor }: TreeView) => [
  path &&
    openInEditor && {
      id: 'open-in-editor',
      label: openInEditor.label,
      icon: ExternalLink,
      onAction: () => openInEditor.open(path),
    },
  path && { id: 'copy-path', label: 'Copy path', icon: Copy, onAction: () => copyPath(path) },
  { id: 'collapse-all', label: 'Collapse all', icon: ListCollapse, onAction: collapseAll },
];

type MenuPlace = { path?: string; count: number };

// With several selected the row's own changes don't apply, and the Trash takes them all.
const treeMenu = (
  { path, count }: MenuPlace,
  commands: TreeCommands | undefined,
  view: TreeView,
): ContextMenuSections => [
  (commands && count === 1 ? changeItems(path, commands, view) : []).map(
    (item) => item || undefined,
  ),
  viewItems(path, view).map((item) => item || undefined),
  commands && path
    ? [
        {
          id: 'trash',
          label: count === 1 ? 'Move to Trash' : `Move ${count} items to Trash`,
          icon: Trash2,
          tone: 'danger',
          shortcut: 'd',
          onAction: () => commands.trash(path),
        },
      ]
    : [],
];

const openTreeMenu = (
  event: MouseEvent,
  model: TreeModel,
  commands: TreeCommands | undefined,
  view: TreeView,
  openMenu: ReturnType<typeof useContextMenu>,
) => {
  if (deepActiveElement()?.hasAttribute('data-item-rename-input')) return;

  const path = rowAt(event);

  if (path) model.focusPath(path);

  openMenu?.(
    event,
    treeMenu({ path, count: path ? entriesAt(model, path).length : 1 }, commands, view),
  );
};

const expandedFolders = (model: TreeModel, paths: readonly string[]) =>
  foldersOf(paths).filter((path) => {
    const item = model.getItem(path);

    return item && 'isExpanded' in item && item.isExpanded();
  });

const collapseFolders = (model: TreeModel, paths: readonly string[]) => {
  for (const path of expandedFolders(model, paths)) {
    const item = model.getItem(path);

    if (item && 'collapse' in item) item.collapse();
  }
};

// What looking at the tree offers, with opening a file in the installed editor if this is the
// desktop app, the only thing that can.
const useTreeView = (folder: string, model: TreeModel, paths: readonly string[]) => {
  const launch = useEditorLaunch();
  const [opened, setOpened] = useState<string>();

  const open = (path: string) => {
    setOpened(path);
    launch.open({ folder, path });
  };

  const view: TreeView = {
    collapseAll: () => collapseFolders(model, paths),
    isFile: (path) => !model.getItem(path)?.isDirectory(),
    ...(launch.native ? { openInEditor: { label: launch.label, open } } : {}),
  };

  return { view, launch, selection: { folder, path: opened } };
};

type TreeNoticeProps = { actions: TreeActions };

const TreeNotice: FC<TreeNoticeProps> = ({ actions: { notice, undo, moving, clearNotice } }) => {
  if (moving)
    return (
      <p className="code-tree-notice" role="status">
        <span>Moving…</span>
      </p>
    );

  if (!notice) return null;

  return (
    <div className="code-tree-notice" role="status">
      <span>{notice}</span>
      {undo && (
        <Button
          className="button button-quiet"
          onPress={() => {
            clearNotice();
            undo();
          }}
        >
          Undo
        </Button>
      )}
      <IconButton label="Dismiss" onPress={clearNotice}>
        <X size={14} aria-hidden="true" />
      </IconButton>
    </div>
  );
};

type FolderTreeProps = {
  folder: string;
  /** Whether files can be added, moved and removed here, as with the in-app editor on. */
  editable: boolean;
  files: CodeTreeFile[];
  /** Real folders with nothing in them, which show as folders like any other. */
  folders?: readonly string[];
  selected?: string;
  onSelect: (path: string) => void;
  /** A file opened from the keyboard, so the code takes focus like nvim-tree. */
  onOpen: (path: string) => void;
  /** After removing the file showing: the tab to show next, if there's one. */
  onClosed: (next: string | undefined) => void;
  /** A row asked for from elsewhere, like a tab's menu, which shows however the tree was left. */
  reveal?: { path: string };
};

const listedStatus = (files: readonly CodeTreeFile[]) =>
  files.flatMap((file) => (file.status ? [{ path: file.path, status: file.status }] : []));

type Latest = {
  actions: TreeActions;
  reset: () => void;
  followFilter: (value: string | null) => void;
  onSelect: (path: string) => void;
  listed: ReadonlySet<string>;
  selected?: string;
};

// The rows dropped, and where each goes. What's already there isn't going anywhere.
const dropMoves = ({ draggedPaths, target }: FileTreeDropResult) => {
  const into = target.directoryPath ? plainPath(target.directoryPath) : '';

  return draggedPaths
    .map((dragged) => {
      const from = plainPath(dragged);

      return { from, to: into ? `${into}/${nameOf(from)}` : nameOf(from) };
    })
    .filter(({ from, to }) => from !== to);
};

// Touch has long press for the menu, whose Move does the same, and a drag would get in its way.
const canDragRows = () => !window.matchMedia('(pointer: coarse)').matches;

// Renaming in the row and dragging, which the tree draws itself before asking the server. It
// selects the row first, which isn't the owner choosing to open it.
const editingOptions = (latest: () => Latest, hold: () => void) => ({
  renaming: {
    canRename: () => {
      hold();

      return true;
    },
    onRename: ({ sourcePath, destinationPath }: FileTreeRenameEvent) =>
      latest().actions.treeMove.mutate([{ from: sourcePath, to: destinationPath }]),
    onError: (problem: string) => {
      latest().reset();
      latest().actions.moveRefused(problem);
    },
  },
  dragAndDrop: {
    canDrag: () => {
      hold();

      return canDragRows();
    },
    onDropComplete: (drop: FileTreeDropResult) => {
      const moves = dropMoves(drop);

      if (moves.length) latest().actions.treeMove.mutate(moves);
    },
    onDropError: (problem: string) => {
      latest().reset();
      latest().actions.moveRefused(problem);
    },
  },
});

// For the tree's callbacks, which it keeps from when it started.
const useLatest = <T,>(first: T) => {
  const held = useRef(first);
  const here = useRef(true);

  useEffect(() => {
    here.current = true;

    return () => {
      here.current = false;
    };
  }, []);

  return {
    latest: () => held.current,
    isHere: () => here.current,
    keep: (value: T) => {
      held.current = value;
    },
  };
};

// Selecting a row to show it isn't the owner choosing it, so what does that happens quietly. Nor is
// picking out rows with a modifier held, even when that leaves only one.
const useQuietSelection = () => {
  const quiet = useRef(false);
  const modified = useRef(false);

  return {
    isQuiet: () => quiet.current || modified.current,
    note: ({
      shiftKey,
      ctrlKey,
      metaKey,
    }: Pick<MouseEvent, 'shiftKey' | 'ctrlKey' | 'metaKey'>) => {
      modified.current = shiftKey || ctrlKey || metaKey;
    },
    quietly: (change: () => void) => {
      quiet.current = true;
      change();
      quiet.current = false;
    },
    /** For what the tree's about to do itself, straight after asking. */
    holdForNow: () => {
      quiet.current = true;
      queueMicrotask(() => {
        quiet.current = false;
      });
    },
  };
};

type Quietly = ReturnType<typeof useQuietSelection>['quietly'];

// The tree keeps a search's matches from the old list, and won't look again for the same text, so
// it's emptied first and typed again over the new list. Emptying also brings back the owner's own
// open folders to carry over, rather than the ones the matches opened. Typing it again focuses the
// first match, so the one the owner had arrowed to, which Enter opens, gets focus back.
const listAgain = (model: TreeModel, next: readonly string[]) => {
  const filtering = model.isSearchOpen() ? model.getSearchValue() : undefined;
  const focused = filtering ? model.getFocusedPath() : null;

  if (filtering) model.setSearch('');

  model.resetPaths(next, { initialExpandedPaths: expandedFolders(model, next) });

  if (filtering !== undefined) model.setSearch(filtering);

  if (focused && model.getSearchMatchingPaths().includes(focused)) model.focusPath(focused);
};

const samePaths = (a: readonly string[], b: readonly string[]) =>
  a === b || (a.length === b.length && a.every((path, index) => path === b[index]));

// Agents add and remove files all the time, which mustn't close the folders that are open.
const useTreeListing = (
  model: TreeModel,
  paths: readonly string[],
  quietly: Quietly,
  selected: () => string | undefined,
) => {
  const shown = useRef(paths);

  // Puts the tree back to what's listed, with its folders as they were.
  const reset = (next: readonly string[]) => quietly(() => listAgain(model, next));

  // Only a different list of paths resets it, compared path by path rather than as one string.
  useEffect(() => {
    const was = shown.current;

    if (samePaths(was, paths)) return;

    const file = selected();

    shown.current = paths;
    reset(paths);

    // Only one that's just arrived: whatever else is selected, like a folder, stays where it is.
    if (file && !was.includes(file)) quietly(() => revealPath(model, file));
  });

  return { reset };
};

type TreeOptions = Pick<FolderTreeProps, 'editable' | 'files' | 'selected' | 'onSelect'> & {
  listing: readonly string[];
  actions: TreeActions;
  latest: () => Latest;
};

// The tree's model starts with its options, so what changes later reaches it through `latest`.
const useTreeModel = ({ editable, files, listing, selected, latest }: TreeOptions) => {
  const { isQuiet, quietly, holdForNow, note } = useQuietSelection();

  const { model } = useFileTree({
    paths: listing,
    gitStatus: listedStatus(files),
    initialExpansion: 'closed',
    initialExpandedPaths: ancestors(selected),
    initialSelectedPaths: selected ? [selected] : [],
    flattenEmptyDirectories: true,
    fileTreeSearchMode: 'hide-non-matches',
    unsafeCSS: TREE_CSS,
    onSearchChange: (value) => latest().followFilter(value),
    onSelectionChange: (selection) => {
      // Picking out several isn't choosing one to open.
      const path = selection.length === 1 ? selection[0] : undefined;

      // Showing the open file selects it, which isn't the owner choosing it: that would open it
      // again without the line a link or a definition asked for. A row can also be a new name that
      // isn't there yet, which opens when its move is done.
      if (path && latest().listed.has(path) && !isQuiet()) latest().onSelect(path);
    },
    ...(editable ? editingOptions(latest, holdForNow) : {}),
  });

  useEffect(() => model.setGitStatus(listedStatus(files)), [model, files]);

  return { model, quietly, note };
};

// A dialog hands focus back to the tree's outer element, or nowhere, which takes no keys. Something
// that opened since, like the file just made, keeps it.
const useFocusAfterDialog = (dialog: unknown, holder: RefObject<HTMLDivElement | null>) => {
  const open = useRef(false);

  useEffect(() => {
    if (dialog) open.current = true;
    else if (open.current) {
      open.current = false;

      const active = deepActiveElement();

      if (!active || active === document.body || active.shadowRoot) focusRow(holder.current);
    }
  }, [dialog, holder]);
};

type ShownRows = { selected?: string; reveal?: { path: string } };

const useShownRows = (model: TreeModel, { selected, reveal }: ShownRows, quietly: Quietly) => {
  // A file opened from search or a link shows in the tree too.
  useEffect(() => {
    quietly(() => revealPath(model, selected));
  }, [model, selected, quietly]);

  useEffect(() => {
    if (!reveal) return;

    quietly(() => showRow(model, reveal.path));
    model.focusPath(reveal.path);
  }, [model, reveal, quietly]);
};

// The tree knows a folder by its slash, and only that it has nothing in it from there being nothing.
const listingOf = (paths: readonly string[], folders: readonly string[] = []) => [
  ...paths,
  ...folders.map((path) => `${path}/`),
];

const useFolderTree = (props: FolderTreeProps) => {
  const { folder, editable, files, folders, selected, onSelect, onOpen, onClosed, reveal } = props;
  const paths = files.map((file) => file.path);
  const listing = listingOf(paths, folders);
  const holder = useRef<HTMLDivElement>(null);
  // What's typed, as the tree has it, since it closes its search itself when a row is clicked.
  const [query, setQuery] = useState<string>();

  const actions = useTreeActions({
    folder,
    paths,
    // A move that finishes after leaving this folder has nothing here to follow.
    showing: () => (isHere() ? latest().selected : undefined),
    onOpen,
    onClosed,
    onMoveFailed: () => latest().reset(),
  });

  const { latest, keep, isHere } = useLatest<Latest>({
    actions,
    reset: () => {},
    followFilter: () => {},
    onSelect,
    listed: new Set(paths),
    selected,
  });

  const { model, quietly, note } = useTreeModel({ ...props, listing, actions, latest });
  const { reset } = useTreeListing(model, listing, quietly, () => latest().selected);
  const marking = useRowMarking(model, quietly, () => latest().selected);

  useLayoutEffect(() => {
    keep({
      actions,
      // A move that didn't happen took the selection with it, so that comes back too.
      reset: () => {
        reset(listing);
        quietly(() => revealPath(model, selected));
      },
      followFilter: (value) => setQuery(value ?? undefined),
      onSelect,
      listed: new Set(paths),
      selected,
    });
  });

  useShownRows(model, { selected, reveal }, quietly);
  useFocusAfterDialog(actions.dialog, holder);

  const commands = editable ? treeCommands(model, actions) : undefined;

  return { paths, listing, holder, query, actions, model, note, marking, commands };
};

// Its folder changes by remounting.
export const FolderTree: FC<FolderTreeProps> = (props) => {
  const { folder, editable, onOpen } = props;

  const { paths, listing, holder, query, actions, model, note, marking, commands } =
    useFolderTree(props);

  const openMenu = useContextMenu();
  const { view, launch, selection } = useTreeView(folder, model, listing);

  const onTreeKey = useTreeKeys({
    model,
    onOpen,
    commands,
    marking,
    openFilter: () => model.openSearch(''),
  });

  return (
    <>
      {query !== undefined && (
        <TreeFilter model={model} query={query} holder={holder} onOpen={onOpen} />
      )}
      <div
        ref={holder}
        className="code-tree"
        data-context-menu
        onClickCapture={(event) => {
          note(event);

          if (!event.shiftKey && !event.ctrlKey && !event.metaKey) marking.stop();
        }}
        onKeyDownCapture={(event) => {
          note(event);
          onTreeKey(event);
        }}
        onContextMenu={(event) => openTreeMenu(event, model, commands, view, openMenu)}
      >
        <FileTree className="diff-file-tree" model={model} aria-label="Files" />
      </div>
      {editable && <TreeNotice actions={actions} />}
      {editable && <TreeDialogs folder={folder} paths={paths} actions={actions} />}
      <EditorLaunchError selection={selection} launch={launch} />
    </>
  );
};
