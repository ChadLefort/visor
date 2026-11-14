import { useMutation, type UseMutationOptions, useQueryClient } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { useEffect, useState } from 'react';

import { moveSnippetFiles } from '../comments/snippets';
import { discardDraft, draftKey, isDraftDirty } from '../file-editor/drafts';
import { type OtherFiles, readForEdits, saveFileEdits } from '../file-editor/file-edits';
import type { FileEdits } from '../file-editor/text-edits';
import { lspServerOf } from '../lsp/language';
import {
  codeFileOptions,
  codeTreeOptions,
  createCodeFile,
  createCodeFolder,
  duplicateCodeFile,
  moveCodeEntry,
  restoreCodeEntry,
  trashCodeEntry,
  trashEmptyCodeEntry,
} from '../queries';
import { closeTab, folderTabs, moveTabFiles } from '../tabs/code-tabs';
import { filesIn, movedPath } from './paths';

const NOTICE_MS = 6000;
// Long enough to notice the wrong thing went, and it's only ever the last thing done.
const UNDO_MS = 15_000;

type TreeDialog =
  | { kind: 'new'; path: string }
  | { kind: 'new-folder'; path: string }
  | { kind: 'move'; from: string; to: string }
  | { kind: 'trash'; paths: readonly string[] };

type Options = {
  folder: string;
  paths: readonly string[];
  /** The file showing now, which goes with a move and closes with a removal. */
  showing: () => string | undefined;
  onOpen: (path: string) => void;
  onClosed: (next: string | undefined) => void;
  /** A move the tree already drew didn't happen, so it has to go back. */
  onMoveFailed: () => void;
};

type Move = { from: string; to: string };

const firstUnsaved = (folder: string, paths: readonly string[]) =>
  paths.find((path) => isDraftDirty(draftKey(folder, path)));

// Only what TypeScript's server knows about, since starting it costs most of a gigabyte.
const importEdits = async (folder: string, moves: readonly Move[], listed: readonly string[]) => {
  const asked = moves.flatMap(({ from, to }) =>
    filesIn(listed, from)
      .filter((path) => lspServerOf(path) === 'typescript')
      .map((path) => ({ from: path, to: movedPath(path, from, to) })),
  );

  if (!asked.length) return { edits: [], problems: [] };

  const { fileMoveEdits } = await import('../lsp/refactor');

  return fileMoveEdits(folder, asked);
};

const moveSummary = (
  edits: readonly FileEdits[],
  failed: readonly string[],
  problems: readonly string[],
) => {
  const issues = [...(failed.length ? [`couldn’t update ${failed.join(', ')}`] : []), ...problems];

  if (issues.length) return `Moved, but ${issues.join('; ')}`;

  if (!edits.length) return 'Moved';

  return `Moved, and updated ${edits.length === 1 ? '1 file' : `${edits.length} files`}`;
};

const itemCount = (count: number) => (count === 1 ? '1 item' : `${count} items`);

const trashedNotice = (count: number, undo?: () => void) =>
  undo
    ? { text: `Moved ${itemCount(count)} to the Trash`, undo }
    : // The Mac's has no way back from here, which it's better to say than to leave to be found out.
      {
        text: `Moved ${itemCount(count)} to the Trash. Get ${count === 1 ? 'it' : 'them'} back from there.`,
      };

const backwards = (moves: readonly Move[]) =>
  moves.map(({ from, to }) => ({ from: to, to: from })).toReversed();

// All of them or none, since what's already moved wouldn't have its tabs and imports followed.
const moveAllOrNone = async (folder: string, moves: readonly Move[]) => {
  const done: Move[] = [];

  try {
    for (const move of moves) {
      // oxlint-disable-next-line react-doctor/async-await-in-loop -- The server changes a folder one thing at a time anyway.
      await moveCodeEntry(folder, move.from, move.to);
      done.push(move);
    }
  } catch (failure) {
    for (const { from, to } of backwards(done))
      // oxlint-disable-next-line react-doctor/async-await-in-loop -- Back in the reverse order they went.
      await moveCodeEntry(folder, from, to).catch(() => undefined);

    throw failure;
  }
};

type MoveContext = Pick<Options, 'folder' | 'paths' | 'showing'> & { others: OtherFiles };

const prepareMove = async (
  { folder, paths, others }: MoveContext,
  moves: readonly Move[],
  movedFiles: readonly string[],
) => {
  const unsavedHere = firstUnsaved(folder, movedFiles);

  if (unsavedHere) throw new Error(`Save ${unsavedHere} first`);

  const { edits, problems } = await importEdits(folder, moves, paths);
  const unsaved = edits.filter(({ path }) => isDraftDirty(draftKey(folder, path)));
  const writable = edits.filter(({ path }) => !isDraftDirty(draftKey(folder, path)));

  // Now, so anything that changes them during the move stops their edit rather than garbling it.
  const { ready, unreadable } = await readForEdits(others, writable);

  // The server may have taken a while, and typing could have started since.
  const typedSince = firstUnsaved(folder, movedFiles);

  if (typedSince) throw new Error(`Save ${typedSince} first`);

  return {
    edits,
    ready,
    unreadable: [...unreadable, ...unsaved.map(({ path }) => path)],
    problems,
  };
};

// As one, so files that import each other end up with the right paths to where they all went.
const moveEntries = async (context: MoveContext, moves: readonly Move[]) => {
  const { folder, paths, showing, others } = context;
  const movedFiles = moves.flatMap(({ from }) => filesIn(paths, from));

  const moved = (path: string) =>
    moves.reduce((current, { from, to }) => movedPath(current, from, to), path);

  const { edits, ready, unreadable, problems } = await prepareMove(context, moves, movedFiles);

  await moveAllOrNone(folder, moves);

  for (const path of movedFiles) discardDraft(draftKey(folder, path));

  moveTabFiles(folder, moved);
  moveSnippetFiles(folder, moved);

  const failed = [...unreadable, ...(await saveFileEdits(folder, others, ready, moved))];
  const file = showing();

  return {
    summary: moveSummary(edits, failed, problems),
    followTo: file && movedFiles.includes(file) ? moved(file) : undefined,
  };
};

type TrashContext = Pick<Options, 'folder' | 'paths' | 'showing' | 'onClosed'>;

const trashEntry = async (
  { folder, paths, showing, onClosed }: TrashContext,
  path: string,
  send = trashCodeEntry,
) => {
  const files = filesIn(paths, path);
  const { restore } = await send(folder, path);

  const open = new Set(folderTabs(folder).paths);

  for (const gone of files) {
    if (open.has(gone)) closeTab(folder, gone);

    discardDraft(draftKey(folder, gone));
  }

  const file = showing();

  // After all of them, so the next tab isn't one that's going too.
  if (file && files.includes(file)) onClosed(folderTabs(folder).active);

  return restore ? { path, restore } : undefined;
};

// In turn, and it's only worth offering to undo if all of them can be.
const trashEntries = async (context: TrashContext, paths: readonly string[]) => {
  const ways = [];

  for (const path of paths)
    // oxlint-disable-next-line react-doctor/async-await-in-loop -- The server changes a folder one thing at a time anyway.
    ways.push(await trashEntry(context, path));

  return ways.flatMap((way) => (way ? [way] : []));
};

const restoreAll = async (folder: string, ways: readonly { path: string; restore: string }[]) => {
  for (const { path, restore } of ways)
    // oxlint-disable-next-line react-doctor/async-await-in-loop -- The server changes a folder one thing at a time anyway.
    await restoreCodeEntry(folder, path, restore);
};

// Something just made goes back only if it's still as it was made.
const takeBackMade = (context: TrashContext, path: string) => {
  if (isDraftDirty(draftKey(context.folder, path)))
    throw new Error(`${path} has unsaved changes, so it stays`);

  return trashEntry(context, path, trashEmptyCodeEntry);
};

// What a move changed is worth a look, but not something to clear away. What went wrong stays.
const useTreeNotice = () => {
  const [notice, setNotice] = useState<{ text: string; stays?: boolean; undo?: () => void }>();

  useEffect(() => {
    if (!notice || notice.stays) return;

    const timer = setTimeout(() => setNotice(undefined), notice.undo ? UNDO_MS : NOTICE_MS);

    return () => clearTimeout(timer);
  }, [notice]);

  return [notice, setNotice] as const;
};

// Whatever the tree changes, it shows the server's version before anything follows on, even when
// one of several went wrong.
const useTreeMutation = <TData, TVariables>(
  folder: string,
  {
    mutationFn,
    ...options
  }: Omit<UseMutationOptions<TData, Error, TVariables>, 'mutationFn'> & {
    mutationFn: (variables: TVariables) => Promise<TData>;
  },
) => {
  const client = useQueryClient();

  return useMutation({
    ...options,
    mutationFn: (variables: TVariables) =>
      mutationFn(variables).finally(() =>
        client.invalidateQueries({ queryKey: codeTreeOptions(folder).queryKey }),
      ),
  });
};

type TreeMutationContext = {
  options: Options;
  setDialog: (dialog: TreeDialog | undefined) => void;
  setNotice: ReturnType<typeof useTreeNotice>[1];
};

const useMoves = ({ options, setDialog, setNotice }: TreeMutationContext) => {
  const { folder, onOpen, onMoveFailed } = options;
  const client = useQueryClient();

  const others: OtherFiles = {
    read: (path) => client.fetchQuery({ ...codeFileOptions(folder, path), staleTime: 0 }),
    saved: (saved) => client.setQueryData(codeFileOptions(folder, saved.path).queryKey, saved),
  };

  const land = (followTo: string | undefined) => {
    if (followTo) onOpen(followTo);
  };

  const moveFailed = (failure: Error) => {
    onMoveFailed();
    setNotice({ text: errorText(failure), stays: true });
  };

  // Going back is a move like any other, through the same checks and with the same import edits.
  const undo = useTreeMutation(folder, {
    mutationFn: (moves: readonly Move[]) => moveEntries({ ...options, others }, backwards(moves)),
    onSuccess: ({ summary, followTo }) => {
      setNotice({ text: summary.replace('Moved', 'Moved back') });
      land(followTo);
    },
    onError: moveFailed,
  });

  const afterMove = (
    { summary, followTo }: Awaited<ReturnType<typeof moveEntries>>,
    moves: readonly Move[],
  ) => {
    setNotice({ text: summary, undo: () => undo.mutate(moves) });
    land(followTo);
  };

  // From the Move dialog, which shows what goes wrong itself.
  const move = useTreeMutation(folder, {
    mutationFn: (entry: Move) => moveEntries({ ...options, others }, [entry]),
    onSuccess: (moved, entry) => {
      setDialog(undefined);
      afterMove(moved, [entry]);
    },
  });

  // From the tree, whose rows moved before the server had said yes. It doesn't touch a dialog
  // that's been opened while it worked.
  const treeMove = useTreeMutation(folder, {
    mutationFn: (moves: readonly Move[]) => moveEntries({ ...options, others }, moves),
    onSuccess: afterMove,
    onError: moveFailed,
  });

  return { move, treeMove, moving: treeMove.isPending || undo.isPending };
};

const useTrash = ({ options, setDialog, setNotice }: TreeMutationContext) => {
  const { folder } = options;

  const restore = useTreeMutation(folder, {
    mutationFn: (ways: readonly { path: string; restore: string }[]) => restoreAll(folder, ways),
    onSuccess: () => setNotice({ text: 'Put back' }),
    onError: (failure) => setNotice({ text: errorText(failure), stays: true }),
  });

  return useTreeMutation(folder, {
    mutationFn: (paths: readonly string[]) => trashEntries(options, paths),
    onSuccess: (ways, paths) => {
      setDialog(undefined);
      setNotice(
        trashedNotice(
          paths.length,
          ways.length === paths.length ? () => restore.mutate(ways) : undefined,
        ),
      );
    },
  });
};

// What the tree makes, which can go straight back while it's still empty.
const useMade = ({ options, setDialog, setNotice }: TreeMutationContext) => {
  const { folder, onOpen } = options;

  const takeBack = useTreeMutation(folder, {
    mutationFn: async (path: string) => takeBackMade(options, path),
    onSuccess: () => setNotice({ text: 'Moved to the Trash' }),
    onError: (failure) => setNotice({ text: errorText(failure), stays: true }),
  });

  const offer = (path: string) =>
    setNotice({ text: `Made ${path}`, undo: () => takeBack.mutate(path) });

  const create = useCreateFile(folder, onOpen, (path) => {
    setDialog(undefined);
    offer(path);
  });

  const createFolder = useTreeMutation(folder, {
    mutationFn: async (path: string) => {
      await createCodeFolder(folder, path);

      return path;
    },
    onSuccess: (path) => {
      setDialog(undefined);
      offer(path);
    },
  });

  return { create, createFolder };
};

/** A new empty file, which opens once the tree knows about it. */
export const useCreateFile = (
  folder: string,
  onOpen: (path: string) => void,
  onMade: (path: string) => void,
) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (path: string) => createCodeFile(folder, path),
    onSuccess: async (made) => {
      onMade(made.path);
      client.setQueryData(codeFileOptions(folder, made.path).queryKey, made);
      await client.invalidateQueries({ queryKey: codeTreeOptions(folder).queryKey });
      onOpen(made.path);
    },
  });
};

/** Adding, moving and removing files, with everything else that has to follow them. */
export const useTreeActions = (options: Options) => {
  const { folder, onOpen } = options;
  const [dialog, setDialog] = useState<TreeDialog>();
  const [notice, setNotice] = useTreeNotice();
  const context = { options, setDialog, setNotice };
  const { move, treeMove, moving } = useMoves(context);
  const { create, createFolder } = useMade(context);
  const trash = useTrash(context);

  const duplicate = useTreeMutation(folder, {
    mutationFn: (path: string) => duplicateCodeFile(folder, path),
    onSuccess: (copy) => onOpen(copy.path),
    onError: (failure) => setNotice({ text: errorText(failure), stays: true }),
  });

  return {
    dialog,
    setDialog,
    closeDialog: () => {
      create.reset();
      createFolder.reset();
      move.reset();
      trash.reset();
      setDialog(undefined);
    },
    create,
    createFolder,
    duplicate,
    move,
    trash,
    treeMove,
    notice: notice?.text,
    /** Takes back what the notice is about, while it's offered. */
    undo: notice?.undo,
    moving,
    /** A move the tree itself refused, like onto a name that's taken. */
    moveRefused: (text: string) => setNotice({ text, stays: true }),
    clearNotice: () => setNotice(undefined),
  };
};

export type TreeActions = ReturnType<typeof useTreeActions>;
