import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@visor/ui/api';
import { type Command, useCommands } from '@visor/ui/commands/registry';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { IconButton } from '@visor/ui/controls';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Files,
  ListX,
  MoveLeft,
  MoveRight,
  X,
} from 'lucide-react';
import { type FC, useEffect, useEffectEvent, useRef, useState } from 'react';

import {
  discardDraft,
  draftKey,
  isDraftDirty,
  isDraftReviewing,
  useDirtyDrafts,
} from '../file-editor/drafts';
import { type NativeTabs, useEditorHost } from '../host';
import { codeFileOptions, codeKeys, codeTabsTreeOptions, codeTreeOptions } from '../queries';
import { LocationPicker } from '../symbols/LocationPicker';
import {
  CLOSE_LEFT_TABS,
  CLOSE_OTHER_TABS,
  CLOSE_RIGHT_TABS,
  CLOSE_TAB,
  LIST_TABS,
  MOVE_TAB_LEFT,
  MOVE_TAB_RIGHT,
  NEXT_TAB,
  OTHER_TAB,
  PREVIOUS_TAB,
} from '../tab-commands';
import {
  closeTab,
  folderTabs,
  missingTabs,
  moveTab,
  otherTab,
  tabLabels,
  useFolderTabs,
} from './code-tabs';
import { EditorTab } from './EditorTab';
import { noteClosedTab } from './file-history';
import { tabMenu } from './tab-menu';
import { useTabFileCommands } from './useTabFileCommands';
import { isViewTab } from './view-tabs';

// Agents commit and move files without telling the view, so tabs look again this often.
const CHECK_MS = 15_000;
const SCANNING_CHECK_MS = 2_000;

type EditorTabsProps = {
  folder: string;
  /** The file showing, which is a tab's unless it's only the README shown by default. */
  file?: string;
  /** What the other pane is showing, with a split. */
  beside?: string;
  onOpen: (path: string) => void;
  /** After closing the one showing: the tab to show next, if there's one. */
  onClosed: (next: string | undefined) => void;
  onReveal: (path: string) => void;
};

// The server reads a file it hasn't listed yet once it's on disk, so a refusal means it's gone. A
// request that didn't get that far says nothing either way.
const goneFiles = async (client: QueryClient, folder: string, paths: string[]) => {
  const read = await Promise.all(
    paths.map((path) =>
      client.fetchQuery({ ...codeFileOptions(folder, path), staleTime: 0 }).then(
        () => [],
        (error: unknown) =>
          error instanceof ApiError && error.status >= 400 && error.status < 500 ? [path] : [],
      ),
    ),
  );

  return read.flat();
};

// The tabs look at the list again whenever the folder's watch hears a removal or a rescan, whether
// or not a file is showing.
const useTabsTree = (folder: string) => {
  const client = useQueryClient();
  const { watchFolderChanges } = useEditorHost();
  const { paths } = useFolderTabs(folder);

  // The watch hears removals, but not a commit, which moves HEAD without touching a file; open
  // editors read HEAD moves from this list's Git status. A list taken mid-scan can't close
  // anything, and a scan ending sends no change, so it asks sooner then.
  const check = useQuery({
    ...codeTabsTreeOptions(folder),
    enabled: paths.length > 0,
    refetchInterval: (query) => (query.state.data?.scanning ? SCANNING_CHECK_MS : CHECK_MS),
  });

  useEffect(
    () =>
      watchFolderChanges(folder, ({ removed, rescan }) => {
        if (rescan || removed.length)
          void client.invalidateQueries({ queryKey: codeKeys.tabs(folder), exact: true });
      }),
    [client, folder, watchFolderChanges],
  );

  return check.data;
};

// A file that's gone closes its tab, and the tree catches up then too.
const useRemovedFiles = ({ folder, file, onClosed }: EditorTabsProps) => {
  const client = useQueryClient();
  const tree = codeTreeOptions(folder).queryKey;
  const data = useTabsTree(folder);

  const close = useEffectEvent((gone: string[]) => {
    for (const path of gone) {
      closeTab(folder, path);
      discardDraft(draftKey(folder, path));
    }

    // After all of them, so the next tab isn't one that's going too.
    if (file && gone.includes(file)) onClosed(folderTabs(folder).active);

    void client.invalidateQueries({ queryKey: tree, exact: true });
  });

  useEffect(() => {
    // Files missing from a partial list may still be there.
    if (!data || data.truncated || data.scanning) return;

    const missing = missingTabs(
      folder,
      data.files,
      (path) => isDraftDirty(draftKey(folder, path)) || isDraftReviewing(draftKey(folder, path)),
    );

    if (!missing.length) return;

    let current = true;

    void goneFiles(client, folder, missing).then((gone) => {
      if (current && gone.length) close(gone);
    });

    return () => {
      current = false;
    };
  }, [client, folder, data]);
};

type TabCommandOptions = {
  folder: string;
  paths: string[];
  file: string | undefined;
  onOpen: (path: string) => void;
  close: (path: string) => void;
  closeSaved: (paths: string[]) => void;
  list: () => void;
};

// Only what would close something, since Space lists these.
const closingCommands = (
  paths: string[],
  file: string | undefined,
  closeSaved: (paths: string[]) => void,
): Command[] => {
  const at = file ? paths.indexOf(file) : -1;

  if (at < 0) return [];

  const left = paths.slice(0, at);
  const right = paths.slice(at + 1);

  const closing = (command: Pick<Command, 'id' | 'label' | 'leader'>, gone: string[]): Command[] =>
    gone.length ? [{ ...command, icon: ListX, run: () => closeSaved(gone) }] : [];

  return [
    ...closing(
      { id: CLOSE_OTHER_TABS, label: 'Close other tabs', leader: 'leader.close-other-tabs' },
      [...left, ...right],
    ),
    ...closing(
      { id: CLOSE_LEFT_TABS, label: 'Close tabs to the left', leader: 'leader.close-left-tabs' },
      left,
    ),
    ...closing(
      { id: CLOSE_RIGHT_TABS, label: 'Close tabs to the right', leader: 'leader.close-right-tabs' },
      right,
    ),
  ];
};

const navigationCommands = (
  folder: string,
  paths: string[],
  file: string | undefined,
  onOpen: (path: string) => void,
): Command[] => {
  if (paths.length <= 1) return [];

  const at = file ? paths.indexOf(file) : -1;

  const step = (by: number) => {
    const next = paths[(at + by + paths.length) % paths.length];

    if (next) onOpen(next);
  };

  const other = () => {
    const next = otherTab(folderTabs(folder), file);

    if (next) onOpen(next);
  };

  return [
    {
      id: NEXT_TAB,
      leader: 'leader.next-tab' as const,
      label: 'Next tab',
      icon: ChevronRight,
      run: () => step(1),
    },
    {
      id: PREVIOUS_TAB,
      leader: 'leader.previous-tab' as const,
      label: 'Previous tab',
      icon: ChevronLeft,
      run: () => step(-1),
    },
    {
      id: OTHER_TAB,
      leader: 'leader.other-tab' as const,
      label: 'Other tab',
      icon: ArrowLeftRight,
      run: other,
    },
  ];
};

const activeTabCommands = (
  folder: string,
  paths: string[],
  file: string | undefined,
  close: (path: string) => void,
): Command[] => {
  if (!file || !paths.includes(file)) return [];

  return [
    {
      id: CLOSE_TAB,
      leader: 'leader.close-tab' as const,
      label: 'Close tab',
      icon: X,
      run: () => close(file),
    },
    {
      id: MOVE_TAB_LEFT,
      label: 'Move tab left',
      icon: MoveLeft,
      run: () => moveTab(folder, file, -1),
    },
    {
      id: MOVE_TAB_RIGHT,
      label: 'Move tab right',
      icon: MoveRight,
      run: () => moveTab(folder, file, 1),
    },
  ];
};

const useTabCommands = ({
  folder,
  paths,
  file,
  onOpen,
  close,
  closeSaved,
  list,
}: TabCommandOptions) => {
  // Only what can act, since Space lists these.
  useCommands([
    ...navigationCommands(folder, paths, file, onOpen),
    ...(paths.length
      ? [
          {
            id: LIST_TABS,
            leader: 'leader.list-tabs' as const,
            label: 'Open tabs',
            icon: Files,
            run: list,
          },
        ]
      : []),
    ...activeTabCommands(folder, paths, file, close),
    ...closingCommands(paths, file, closeSaved),
  ]);
};

type DiscardProps = { path?: string; onCancel: () => void; onDiscard: (path: string) => void };

const DiscardChanges: FC<DiscardProps> = ({ path, onCancel, onDiscard }) => (
  <ConfirmDialog
    isOpen={path !== undefined}
    onOpenChange={(open) => {
      if (!open) onCancel();
    }}
    title="Close without saving?"
    confirmLabel="Discard changes"
    pendingLabel="Closing…"
    pending={false}
    onConfirm={() => {
      if (path) onDiscard(path);
    }}
  >
    <p>{path} has changes you haven't saved.</p>
  </ConfirmDialog>
);

// Closing a file for good, which can be undone from the closed tabs' list.
const forgetTab = (folder: string, path: string) => {
  noteClosedTab(folder, path);

  const next = closeTab(folder, path);

  discardDraft(draftKey(folder, path));

  return next;
};

// A tab with unsaved changes asks first, or when several are closing just stays with its dot.
const useTabClosing = ({ folder, file, onClosed }: EditorTabsProps) => {
  const dirty = useDirtyDrafts();
  // The tabs with unsaved changes still to ask about, the first one showing.
  const [asking, setAsking] = useState<string[]>([]);
  const isSaved = (path: string) => !isDraftDirty(draftKey(folder, path));

  const closeSaved = (several: string[]) => {
    const closing = several.filter(isSaved);

    for (const path of closing) forgetTab(folder, path);

    // After all of them, so the next tab isn't one that's going too.
    if (file && closing.includes(file)) onClosed(folderTabs(folder).active);
  };

  const closeAll = () => {
    const { paths } = folderTabs(folder);

    closeSaved(paths);
    setAsking(paths.filter((path) => !isSaved(path)));
  };

  const closeNow = (path: string) => {
    const next = forgetTab(folder, path);

    if (path === file) onClosed(next);
  };

  const close = (path: string) => (isSaved(path) ? closeNow(path) : setAsking([path]));

  return { dirty, asking, setAsking, closeSaved, closeAll, closeNow, close };
};

type TabProblemProps = { text?: string; onDismiss: () => void };

// What didn't save stays until it's dealt with, whatever's showing.
const TabProblem: FC<TabProblemProps> = ({ text, onDismiss }) =>
  text ? (
    <div className="code-tree-notice" role="status">
      <span>{text}</span>
      <IconButton label="Dismiss" onPress={onDismiss}>
        <X size={14} aria-hidden="true" />
      </IconButton>
    </div>
  ) : null;

type TabPickerProps = {
  folder: string;
  paths: string[];
  onOpen: (path: string) => void;
  onClose: () => void;
};

const TabPicker: FC<TabPickerProps> = ({ folder, paths, onOpen, onClose }) => (
  <LocationPicker
    folder={folder}
    label="Open tabs"
    placeholder="Filter open tabs"
    rows={paths.map((path) => ({ id: path, path }))}
    onOpen={(row) => {
      onClose();
      onOpen(row.path);
    }}
    onClose={onClose}
  />
);

type TabRowProps = Pick<EditorTabsProps, 'folder' | 'file' | 'beside' | 'onOpen' | 'onReveal'> & {
  paths: string[];
  closing: ReturnType<typeof useTabClosing>;
};

const TabRow: FC<TabRowProps> = ({ folder, file, beside, onOpen, onReveal, paths, closing }) => {
  const { dirty, close, closeSaved } = closing;
  const labels = tabLabels(paths.filter((path) => !isViewTab(path)));
  const openMenu = useContextMenu();
  const { git } = useEditorHost();

  return (
    <ul>
      {paths.map((path) => (
        <EditorTab
          key={path}
          path={path}
          {...(isViewTab(path) && git ? git.label(path) : labels.get(path))}
          active={path === file}
          beside={path === beside}
          dirty={dirty.has(draftKey(folder, path))}
          onOpen={() => onOpen(path)}
          onClose={() => close(path)}
          onMenu={(event) =>
            openMenu?.(event, tabMenu(paths, path, { close, closeSaved, onReveal }))
          }
          onDrop={(dragged) =>
            moveTab(folder, dragged, paths.indexOf(path) - paths.indexOf(dragged))
          }
        />
      ))}
    </ul>
  );
};

type TabDialogsProps = {
  folder: string;
  paths: string[];
  onOpen: (path: string) => void;
  closing: ReturnType<typeof useTabClosing>;
  listing: boolean;
  onListed: () => void;
};

// Asking before unsaved changes go, and the list of open tabs, with or without the row.
const TabDialogs: FC<TabDialogsProps> = ({ folder, paths, onOpen, closing, listing, onListed }) => {
  const { asking, setAsking, closeNow } = closing;

  return (
    <>
      <DiscardChanges
        path={asking[0]}
        onCancel={() => setAsking([])}
        onDiscard={(path) => {
          closeNow(path);
          setAsking(asking.slice(1));
        }}
      />
      {listing && <TabPicker folder={folder} paths={paths} onOpen={onOpen} onClose={onListed} />}
    </>
  );
};

type NativeTabOptions = {
  native: NativeTabs | undefined;
  folder: string;
  paths: string[];
  file: string | undefined;
  onOpen: (path: string) => void;
  close: (path: string) => void;
  closeSaved: (paths: string[]) => void;
};

const useNativeTabs = ({
  native,
  folder,
  paths,
  file,
  onOpen,
  close,
  closeSaved,
}: NativeTabOptions) => {
  const act = useEffectEvent((action: 'open' | 'close' | 'closeOthers', path: string) => {
    if (action === 'open') onOpen(path);
    else if (action === 'close') close(path);
    else closeSaved(paths.filter((other) => other !== path));
  });

  useEffect(() => {
    // The app's list has files only; Git's views stay on the web.
    const files = paths.filter((path) => !isViewTab(path));
    const labels = tabLabels(files);

    native?.show(
      folder,
      files.map((path) => ({ path, name: path, ...labels.get(path) })),
      file,
    );
  }, [native, folder, paths, file]);

  useEffect(
    () =>
      native?.handle({
        open: (path) => act('open', path),
        close: (path) => act('close', path),
        closeOthers: (path) => act('closeOthers', path),
      }),
    [native],
  );
};

/**
 * The files open in this project, which stay open whichever project you're in. An app that lists
 * them itself (its `surface`) gets them in place of the row.
 */
export const EditorTabs: FC<EditorTabsProps> = (props) => {
  const { folder, file, onOpen } = props;
  const { paths } = useFolderTabs(folder);
  const nativeTabs = useEditorHost().surface?.tabs;
  const closing = useTabClosing(props);
  const { close, closeSaved, closeAll } = closing;
  const [listing, setListing] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const list = () => setListing(true);

  useRemovedFiles(props);
  useTabCommands({ folder, paths, file, onOpen, close, closeSaved, list });
  useNativeTabs({ native: nativeTabs, folder, paths, file, onOpen, close, closeSaved });

  const { problem, clearProblem } = useTabFileCommands({
    folder,
    file,
    hasTabs: paths.length > 0,
    onOpen,
    closeSaved,
    closeAll,
  });

  // A hidden scrollbar means nothing else shows where the open file is.
  useEffect(() => {
    bar.current
      ?.querySelector('[data-active]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [file]);

  if (!paths.length) return null;

  const dialogs = (
    <TabDialogs
      folder={folder}
      paths={paths}
      onOpen={onOpen}
      closing={closing}
      listing={listing}
      onListed={() => setListing(false)}
    />
  );

  return (
    <>
      {nativeTabs ? (
        dialogs
      ) : (
        <nav ref={bar} className="code-tabs" aria-label="Open files">
          <TabRow {...props} paths={paths} closing={closing} />
          {dialogs}
        </nav>
      )}
      <TabProblem text={problem} onDismiss={clearProblem} />
    </>
  );
};
