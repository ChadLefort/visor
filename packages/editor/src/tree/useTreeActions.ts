import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UseMutationOptions } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { useEffect, useState } from 'react';

import { moveSnippetFiles } from '../comments/snippets';
import { discardDraft, draftKey, isDraftDirty } from '../file-editor/drafts';
import { readForEdits, saveFileEdits } from '../file-editor/file-edits';
import type { OtherFiles } from '../file-editor/file-edits';
import type { FileEdits } from '../file-editor/text-edits';
import { lspServerOf } from '../lsp/language';
import {
  codeFileOptions,
  codeTreeOptions,
  createCodeDirectory,
  createCodeFile,
  duplicateCodeFile,
  moveCodeEntry,
  restoreCodeEntry,
  trashCodeEntry,
  trashEmptyCodeEntry,
} from '../queries';
import { closeTab, directoryTabs, moveTabFiles } from '../tabs/code-tabs';
import { filesIn, movedPath } from './paths';

const NOTICE_MS = 6000;
const UNDO_MS = 15_000;

type TreeDialog =
  | { kind: 'new'; path: string }
  | { kind: 'new-folder'; path: string }
  | { kind: 'move'; from: string; to: string }
  | { kind: 'trash'; paths: readonly string[] };

type Options = {
  directory: string;
  paths: readonly string[];
  showing: () => string | undefined;
  onOpen: (path: string) => void;
  onClosed: (next: string | undefined) => void;
  onMoveFailed: () => void;
};

type Move = { from: string; to: string };

const firstUnsaved = (directory: string, paths: readonly string[]) =>
  paths.find((path) => isDraftDirty(draftKey(directory, path)));

// Only what TypeScript's server knows about, since starting it costs most of a gigabyte.
const importEdits = async (
  directory: string,
  moves: readonly Move[],
  listed: readonly string[],
) => {
  const asked = moves.flatMap(({ from, to }) =>
    filesIn(listed, from)
      .filter((path) => lspServerOf(path) === 'typescript')
      .map((path) => ({ from: path, to: movedPath(path, from, to) })),
  );

  if (!asked.length) {
    return { edits: [], problems: [] };
  }

  const { fileMoveEdits } = await import('../lsp/refactor');

  return fileMoveEdits(directory, asked);
};

type MoveOutcome = {
  edits: readonly FileEdits[];
  failed: readonly string[];
  problems: readonly string[];
};

const moveNotice = (done: string, { edits, failed, problems }: MoveOutcome) => {
  const issues = [...(failed.length ? [`couldn’t update ${failed.join(', ')}`] : []), ...problems];

  if (issues.length) {
    return `${done}, but ${issues.join('; ')}`;
  }

  if (!edits.length) {
    return done;
  }

  return `${done}, and updated ${edits.length === 1 ? '1 file' : `${edits.length} files`}`;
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

const moveAllOrNone = async (directory: string, moves: readonly Move[]) => {
  const done: Move[] = [];

  try {
    for (const move of moves) {
      // oxlint-disable-next-line react-doctor/async-await-in-loop -- The server changes a directory one thing at a time anyway.
      await moveCodeEntry(directory, move.from, move.to);
      done.push(move);
    }
  } catch (error) {
    for (const { from, to } of backwards(done)) {
      // oxlint-disable-next-line react-doctor/async-await-in-loop -- Back in the reverse order they went.
      await moveCodeEntry(directory, from, to).catch(() => undefined);
    }

    throw error;
  }
};

type MoveContext = Pick<Options, 'directory' | 'paths' | 'showing'> & { others: OtherFiles };

const prepareMove = async (
  { directory, paths, others }: MoveContext,
  moves: readonly Move[],
  movedFiles: readonly string[],
) => {
  const unsavedHere = firstUnsaved(directory, movedFiles);

  if (unsavedHere) {
    throw new Error(`Save ${unsavedHere} first`);
  }

  const { edits, problems } = await importEdits(directory, moves, paths);
  const unsaved = edits.filter(({ path }) => isDraftDirty(draftKey(directory, path)));
  const writable = edits.filter(({ path }) => !isDraftDirty(draftKey(directory, path)));

  // Now, so anything that changes them during the move stops their edit rather than garbling it.
  const { ready, unreadable } = await readForEdits(others, writable);

  // The server may have taken a while, and typing could have started since.
  const typedSince = firstUnsaved(directory, movedFiles);

  if (typedSince) {
    throw new Error(`Save ${typedSince} first`);
  }

  return {
    edits,
    ready,
    unreadable: [...unreadable, ...unsaved.map(({ path }) => path)],
    problems,
  };
};

// As one, so files that import each other end up with the right paths to where they all went.
const moveEntries = async (context: MoveContext, moves: readonly Move[]) => {
  const { directory, paths, showing, others } = context;
  const movedFiles = moves.flatMap(({ from }) => filesIn(paths, from));

  const moved = (path: string) =>
    moves.reduce((current, { from, to }) => movedPath(current, from, to), path);

  const { edits, ready, unreadable, problems } = await prepareMove(context, moves, movedFiles);

  await moveAllOrNone(directory, moves);

  for (const path of movedFiles) {
    discardDraft(draftKey(directory, path));
  }

  moveTabFiles(directory, moved);
  moveSnippetFiles(directory, moved);

  const failed = [...unreadable, ...(await saveFileEdits(directory, others, ready, moved))];
  const file = showing();

  return {
    outcome: { edits, failed, problems },
    followTo: file && movedFiles.includes(file) ? moved(file) : undefined,
  };
};

type TrashContext = Pick<Options, 'directory' | 'paths' | 'showing' | 'onClosed'>;

const trashEntry = async (
  { directory, paths, showing, onClosed }: TrashContext,
  path: string,
  send = trashCodeEntry,
) => {
  const files = filesIn(paths, path);
  const { restore } = await send(directory, path);

  const open = new Set(directoryTabs(directory).paths);

  for (const gone of files) {
    if (open.has(gone)) {
      closeTab(directory, gone);
    }

    discardDraft(draftKey(directory, gone));
  }

  const file = showing();

  // After all of them, so the next tab isn't one that's going too.
  if (file && files.includes(file)) {
    onClosed(directoryTabs(directory).active);
  }

  return restore ? { path, restore } : undefined;
};

const trashEntries = async (context: TrashContext, paths: readonly string[]) => {
  const ways = [];

  for (const path of paths) {
    // oxlint-disable-next-line react-doctor/async-await-in-loop -- The server changes a directory one thing at a time anyway.
    ways.push(await trashEntry(context, path));
  }

  return ways.flatMap((way) => (way ? [way] : []));
};

const restoreAll = async (
  directory: string,
  ways: readonly { path: string; restore: string }[],
) => {
  for (const { path, restore } of ways) {
    // oxlint-disable-next-line react-doctor/async-await-in-loop -- The server changes a directory one thing at a time anyway.
    await restoreCodeEntry(directory, path, restore);
  }
};

const takeBackMade = (context: TrashContext, path: string) => {
  if (isDraftDirty(draftKey(context.directory, path))) {
    throw new Error(`${path} has unsaved changes, so it stays`);
  }

  return trashEntry(context, path, trashEmptyCodeEntry);
};

const useTreeNotice = () => {
  const [notice, setNotice] = useState<{ text: string; stays?: boolean; undo?: () => void }>();

  useEffect(() => {
    if (!notice || notice.stays) {
      return;
    }

    const timer = setTimeout(() => setNotice(undefined), notice.undo ? UNDO_MS : NOTICE_MS);

    return () => clearTimeout(timer);
  }, [notice]);

  return [notice, setNotice] as const;
};

// Whatever the tree changes, it shows the server's version before anything follows on, even when
// one of several went wrong.
const useTreeMutation = <TData, TVariables>(
  directory: string,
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
        client.invalidateQueries({ queryKey: codeTreeOptions(directory).queryKey }),
      ),
  });
};

type TreeMutationContext = {
  options: Options;
  setDialog: (dialog: TreeDialog | undefined) => void;
  setNotice: ReturnType<typeof useTreeNotice>[1];
};

const useMoves = ({ options, setDialog, setNotice }: TreeMutationContext) => {
  const { directory, onOpen, onMoveFailed } = options;
  const client = useQueryClient();

  const others: OtherFiles = {
    read: (path) => client.query({ ...codeFileOptions(directory, path), staleTime: 0 }),
    saved: (saved) => client.setQueryData(codeFileOptions(directory, saved.path).queryKey, saved),
  };

  const land = (followTo: string | undefined) => {
    if (followTo) {
      onOpen(followTo);
    }
  };

  const moveFailed = (failure: Error) => {
    onMoveFailed();
    setNotice({ text: errorText(failure), stays: true });
  };

  const undo = useTreeMutation(directory, {
    mutationFn: (moves: readonly Move[]) => moveEntries({ ...options, others }, backwards(moves)),
    onSuccess: ({ outcome, followTo }) => {
      setNotice({ text: moveNotice('Moved back', outcome) });
      land(followTo);
    },
    onError: moveFailed,
  });

  const afterMove = (
    { outcome, followTo }: Awaited<ReturnType<typeof moveEntries>>,
    moves: readonly Move[],
  ) => {
    setNotice({ text: moveNotice('Moved', outcome), undo: () => undo.mutate(moves) });
    land(followTo);
  };

  const move = useTreeMutation(directory, {
    mutationFn: (entry: Move) => moveEntries({ ...options, others }, [entry]),
    onSuccess: (moved, entry) => {
      setDialog(undefined);
      afterMove(moved, [entry]);
    },
  });

  // From the tree, whose rows moved before the server had said yes. It doesn't touch a dialog
  // that's been opened while it worked.
  const treeMove = useTreeMutation(directory, {
    mutationFn: (moves: readonly Move[]) => moveEntries({ ...options, others }, moves),
    onSuccess: afterMove,
    onError: moveFailed,
  });

  return { move, treeMove, moving: treeMove.isPending || undo.isPending };
};

const useTrash = ({ options, setDialog, setNotice }: TreeMutationContext) => {
  const { directory } = options;

  const restore = useTreeMutation(directory, {
    mutationFn: (ways: readonly { path: string; restore: string }[]) => restoreAll(directory, ways),
    onSuccess: () => setNotice({ text: 'Put back' }),
    onError: (failure) => setNotice({ text: errorText(failure), stays: true }),
  });

  return useTreeMutation(directory, {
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

const useMade = ({ options, setDialog, setNotice }: TreeMutationContext) => {
  const { directory, onOpen } = options;

  const takeBack = useTreeMutation(directory, {
    mutationFn: async (path: string) => takeBackMade(options, path),
    onSuccess: () => setNotice({ text: 'Moved to the Trash' }),
    onError: (failure) => setNotice({ text: errorText(failure), stays: true }),
  });

  const offer = (path: string) =>
    setNotice({ text: `Made ${path}`, undo: () => takeBack.mutate(path) });

  const create = useCreateFile(directory, onOpen, (path) => {
    setDialog(undefined);
    offer(path);
  });

  const createDirectory = useTreeMutation(directory, {
    mutationFn: async (path: string) => {
      await createCodeDirectory(directory, path);

      return path;
    },
    onSuccess: (path) => {
      setDialog(undefined);
      offer(path);
    },
  });

  return { create, createDirectory };
};

export const useCreateFile = (
  directory: string,
  onOpen: (path: string) => void,
  onMade: (path: string) => void,
) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (path: string) => createCodeFile(directory, path),
    onSuccess: async (made) => {
      onMade(made.path);
      client.setQueryData(codeFileOptions(directory, made.path).queryKey, made);
      await client.invalidateQueries({ queryKey: codeTreeOptions(directory).queryKey });
      onOpen(made.path);
    },
  });
};

export const useTreeActions = (options: Options) => {
  const { directory, onOpen } = options;
  const [dialog, setDialog] = useState<TreeDialog>();
  const [notice, setNotice] = useTreeNotice();
  const context = { options, setDialog, setNotice };
  const { move, treeMove, moving } = useMoves(context);
  const { create, createDirectory } = useMade(context);
  const trash = useTrash(context);

  const duplicate = useTreeMutation(directory, {
    mutationFn: (path: string) => duplicateCodeFile(directory, path),
    onSuccess: (copy) => onOpen(copy.path),
    onError: (failure) => setNotice({ text: errorText(failure), stays: true }),
  });

  return {
    dialog,
    setDialog,
    closeDialog: () => {
      create.reset();
      createDirectory.reset();
      move.reset();
      trash.reset();
      setDialog(undefined);
    },
    create,
    createDirectory,
    duplicate,
    move,
    trash,
    treeMove,
    notice: notice?.text,
    undo: notice?.undo,
    moving,
    moveRefused: (text: string) => setNotice({ text, stays: true }),
    clearNotice: () => setNotice(undefined),
  };
};

export type TreeActions = ReturnType<typeof useTreeActions>;
