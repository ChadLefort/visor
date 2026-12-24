import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { definition } from '@visor/shared/navigation/keybindings';
import { ApiError } from '@visor/ui/api';
import { useCommands } from '@visor/ui/commands/registry';
import type { Command } from '@visor/ui/commands/registry';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { IconButton } from '@visor/ui/controls/controls';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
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
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC } from 'react';

import { draftKey, isDraftDirty, isDraftReviewing, useDirtyDrafts } from '../file-editor/drafts';
import type { HeldEdits } from '../file-editor/hand-over';
import { useEditorHost } from '../host';
import type { NativeTabs } from '../host';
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
  closeTabs,
  directoryTabs,
  missingTabs,
  moveTab,
  otherTab,
  tabLabels,
  useDirectoryTabs,
} from './code-tabs';
import { EditorTab } from './EditorTab';
import { noteClosedTab } from './file-history';
import { tabMenu } from './tab-menu';
import { useTabFileCommands } from './useTabFileCommands';
import { isViewTab } from './view-tabs';

// Agents commit and move files without telling the view, so tabs look again this often.
const CHECK_MS = 15_000;
const SCANNING_CHECK_MS = 2000;

const importHandOver = () => import('../file-editor/hand-over');

type EditorTabsProps = {
  directory: string;
  file?: string;
  beside?: string;
  onOpen: (path: string, line?: number) => void;
  onClosed: (next: string | undefined) => void;
  onReveal: (path: string) => void;
};

// The server reads a file it hasn't listed yet once it's on disk, so a refusal means it's gone. A
// request that didn't get that far says nothing either way.
const goneFiles = async (client: QueryClient, directory: string, paths: string[]) => {
  const read = await Promise.all(
    paths.map((path) =>
      client.query({ ...codeFileOptions(directory, path), staleTime: 0 }).then(
        () => [],
        (error: unknown) =>
          error instanceof ApiError && error.status >= 400 && error.status < 500 ? [path] : [],
      ),
    ),
  );

  return read.flat();
};

const useTabsTree = (directory: string) => {
  const client = useQueryClient();
  const { watchDirectoryChanges } = useEditorHost();
  const { paths } = useDirectoryTabs(directory);

  const treeKey = codeTreeOptions(directory).queryKey;

  // The watch hears removals, but not a commit, which moves HEAD without touching a file; open
  // editors read HEAD moves from this list's Git status. A list taken mid-scan can't close
  // anything, and a scan ending sends no change, so it asks sooner then.
  const check = useQuery({
    ...codeTabsTreeOptions(directory),
    enabled: paths.length > 0,
    initialData: () => client.getQueryData(treeKey),
    initialDataUpdatedAt: () => client.getQueryState(treeKey)?.dataUpdatedAt,
    staleTime: CHECK_MS,
    refetchInterval: (query) => (query.state.data?.scanning ? SCANNING_CHECK_MS : CHECK_MS),
  });

  useEffect(
    () =>
      watchDirectoryChanges(directory, ({ removed, rescan }) => {
        if (rescan || removed.length) {
          void client.invalidateQueries({ queryKey: codeKeys.tabs(directory), exact: true });
        }
      }),
    [client, directory, watchDirectoryChanges],
  );

  return check.data;
};

const useRemovedFiles = ({ directory, file, onClosed }: EditorTabsProps) => {
  const client = useQueryClient();
  const tree = codeTreeOptions(directory).queryKey;
  const data = useTabsTree(directory);

  const close = useEffectEvent((gone: string[]) => {
    closeTabs(directory, gone, file, onClosed);
    void client.invalidateQueries({ queryKey: tree, exact: true });
  });

  useEffect(() => {
    // Files missing from a partial list may still be there.
    if (!data || data.truncated || data.scanning) return;

    const missing = missingTabs(
      directory,
      data.files,
      (path) =>
        isDraftDirty(draftKey(directory, path)) || isDraftReviewing(draftKey(directory, path)),
    );

    if (!missing.length) return;

    let current = true;

    void goneFiles(client, directory, missing).then((gone) => {
      if (current && gone.length) close(gone);
    });

    return () => {
      current = false;
    };
  }, [client, directory, data]);
};

type TabCommandOptions = {
  folder: string;
  paths: string[];
  file: string | undefined;
  onOpen: (path: string, line?: number) => void;
  close: (path: string) => void;
  closeSaved: (paths: string[]) => void;
  list: () => void;
};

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
  directory: string,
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
    const next = otherTab(directoryTabs(directory), file);

    if (next) onOpen(next);
  };

  return [
    {
      id: NEXT_TAB,
      leader: 'leader.next-tab' as const,
      label: definition('leader.next-tab').label,
      icon: ChevronRight,
      run: () => step(1),
    },
    {
      id: PREVIOUS_TAB,
      leader: 'leader.previous-tab' as const,
      label: definition('leader.previous-tab').label,
      icon: ChevronLeft,
      run: () => step(-1),
    },
    {
      id: OTHER_TAB,
      leader: 'leader.other-tab' as const,
      label: definition('leader.other-tab').label,
      icon: ArrowLeftRight,
      run: other,
    },
  ];
};

const activeTabCommands = (
  directory: string,
  paths: string[],
  file: string | undefined,
  close: (path: string) => void,
): Command[] => {
  if (!file || !paths.includes(file)) return [];

  return [
    {
      id: CLOSE_TAB,
      leader: 'leader.close-tab' as const,
      label: definition('leader.close-tab').label,
      icon: X,
      run: () => close(file),
    },
    {
      id: MOVE_TAB_LEFT,
      label: 'Move tab left',
      icon: MoveLeft,
      run: () => moveTab(directory, file, -1),
    },
    {
      id: MOVE_TAB_RIGHT,
      label: 'Move tab right',
      icon: MoveRight,
      run: () => moveTab(directory, file, 1),
    },
  ];
};

const useTabCommands = ({
  folder: directory,
  paths,
  file,
  onOpen,
  close,
  closeSaved,
  list,
}: TabCommandOptions) => {
  useCommands([
    ...navigationCommands(directory, paths, file, onOpen),
    ...(paths.length
      ? [
          {
            id: LIST_TABS,
            leader: 'leader.list-tabs' as const,
            label: definition('leader.list-tabs').label,
            icon: Files,
            run: list,
          },
        ]
      : []),
    ...activeTabCommands(directory, paths, file, close),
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

const useTabClosing = ({ directory, file, onClosed }: EditorTabsProps) => {
  const dirty = useDirtyDrafts();
  // The tabs with unsaved changes still to ask about, the first one showing.
  const [asking, setAsking] = useState<string[]>([]);
  const isSaved = (path: string) => !isDraftDirty(draftKey(directory, path));

  const forget = (closing: string[]) => {
    for (const path of closing) noteClosedTab(directory, path);

    closeTabs(directory, closing, file, onClosed);
  };

  const closeSaved = (several: string[]) => forget(several.filter(isSaved));

  const closeAll = () => {
    const { paths } = directoryTabs(directory);

    closeSaved(paths);
    setAsking(paths.filter((path) => !isSaved(path)));
  };

  const closeNow = (path: string) => forget([path]);

  const close = (path: string) => (isSaved(path) ? closeNow(path) : setAsking([path]));

  return { dirty, asking, setAsking, closeSaved, closeAll, closeNow, close };
};

type TabProblemProps = { text?: string; onDismiss: () => void };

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
  directory: string;
  paths: string[];
  onOpen: (path: string, line?: number) => void;
  onClose: () => void;
};

const TabPicker: FC<TabPickerProps> = ({ directory, paths, onOpen, onClose }) => (
  <LocationPicker
    directory={directory}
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

type TabRowProps = Pick<
  EditorTabsProps,
  'directory' | 'file' | 'beside' | 'onOpen' | 'onReveal'
> & {
  paths: string[];
  closing: ReturnType<typeof useTabClosing>;
};

const TabRow: FC<TabRowProps> = ({ directory, file, beside, onOpen, onReveal, paths, closing }) => {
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
          dirty={dirty.has(draftKey(directory, path))}
          onOpen={() => onOpen(path)}
          onClose={() => close(path)}
          onMenu={(event) =>
            openMenu?.(event, tabMenu(paths, path, { close, closeSaved, onReveal }))
          }
          onDrop={(dragged) =>
            moveTab(directory, dragged, paths.indexOf(path) - paths.indexOf(dragged))
          }
        />
      ))}
    </ul>
  );
};

type TabDialogsProps = {
  directory: string;
  paths: string[];
  onOpen: (path: string, line?: number) => void;
  closing: ReturnType<typeof useTabClosing>;
  listing: boolean;
  onListed: () => void;
};

const TabDialogs: FC<TabDialogsProps> = ({
  directory,
  paths,
  onOpen,
  closing,
  listing,
  onListed,
}) => {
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
      {listing && (
        <TabPicker directory={directory} paths={paths} onOpen={onOpen} onClose={onListed} />
      )}
    </>
  );
};

type NativeTabOptions = {
  native: NativeTabs | undefined;
  folder: string;
  paths: string[];
  file: string | undefined;
  onOpen: (path: string, line?: number) => void;
  close: (path: string) => void;
  closeSaved: (paths: string[]) => void;
};

const useNativeTabs = ({
  native,
  folder: directory,
  paths,
  file,
  onOpen,
  close,
  closeSaved,
}: NativeTabOptions) => {
  const client = useQueryClient();

  const leave = useEffectEvent(async (path: string, text: string) => {
    const { dropEdits } = await importHandOver();
    const disk = client.getQueryData(codeFileOptions(directory, path).queryKey);
    const saved = disk && 'text' in disk ? disk : undefined;

    if (!dropEdits(draftKey(directory, path), text, saved) || path !== file) return;

    const next = otherTab(directoryTabs(directory), path);

    if (next) onOpen(next);
  });

  const read = useEffectEvent(async (path: string) => {
    const { readEdits } = await importHandOver();

    return readEdits(draftKey(directory, path));
  });

  const take = useEffectEvent(async (path: string, edits: HeldEdits) => {
    const { takeEdits } = await importHandOver();

    return takeEdits(draftKey(directory, path), edits);
  });

  const act = useEffectEvent(
    (action: 'open' | 'close' | 'closeOthers', path: string, line?: number) => {
      if (action === 'open') onOpen(path, line);
      else if (action === 'close') close(path);
      else closeSaved(paths.filter((other) => other !== path));
    },
  );

  useEffect(() => {
    // The app's list has files only; Git's views stay on the web.
    const files = paths.filter((path) => !isViewTab(path));
    const labels = tabLabels(files);

    native?.show(
      directory,
      files.map((path) => ({ path, name: path, ...labels.get(path) })),
      file,
    );
  }, [native, directory, paths, file]);

  useEffect(
    () =>
      native?.handle({
        open: (path, line) => act('open', path, line),
        close: (path) => act('close', path),
        closeOthers: (path) => act('closeOthers', path),
        read: (path) => read(path),
        take: (path, edits) => take(path, edits),
        leave: (path, text) => leave(path, text),
      }),
    [native],
  );
};

export const EditorTabs: FC<EditorTabsProps> = (props) => {
  const { directory, file, onOpen } = props;
  const { paths } = useDirectoryTabs(directory);
  const nativeTabs = useEditorHost().surface?.tabs;
  const closing = useTabClosing(props);
  const { close, closeSaved, closeAll } = closing;
  const [listing, setListing] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const list = () => setListing(true);

  useRemovedFiles(props);
  useTabCommands({ folder: directory, paths, file, onOpen, close, closeSaved, list });
  useNativeTabs({ native: nativeTabs, folder: directory, paths, file, onOpen, close, closeSaved });

  const { problem, clearProblem } = useTabFileCommands({
    folder: directory,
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
      directory={directory}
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
