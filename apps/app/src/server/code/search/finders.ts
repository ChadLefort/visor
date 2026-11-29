import { realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';

import {
  type FileItem,
  type GrepMatch,
  type GrepMode,
  type Location,
  type WatchEvent,
} from '@ff-labs/fff-bun';
import type {
  CodeGrepOptions,
  CodeLineMatch,
  CodeReplaceFile,
  CodeStatus,
  CodeTree,
  CodeTreeFile,
} from '@visor/shared/code/code';
import { isMissing } from '@visor/shared/fs-errors';
import { WorkflowControlError } from '@visor/shared/responses';
import { LRUCache } from 'lru-cache';

import { isCodePath, refuseIgnored } from '../files/code-access';
import { findEmptyFolders } from '../files/empty-folders';
import {
  createCodeFile,
  createCodeFolder,
  duplicateCodeFile,
  moveCodeEntry,
  restoreCodeEntry,
  trashCodeEntry,
  trashEmptyEntry,
} from '../files/file-ops';
import {
  type CodeFileSave,
  readCodeFile,
  readCodeImage,
  readLargeCodeFile,
  writeCodeFile,
} from '../files/files';
import { createChangeHub } from '../folder-changes';
import { folderIdentity } from '../folders';
import { blameHeadLine, readHeadText } from '../git';
import { formatCodeText } from '../lint-and-format/format';
import { lintCodeText } from '../lint-and-format/lint';
import {
  type CodeIndex,
  indexedFiles,
  type Landed,
  MAX_TREE_FILES,
  type OpenCodeIndex,
  openFinder,
  restartable,
  SCAN_TIMEOUT_MS,
  unwrap,
  waitUntilShown,
  WATCH_TIMING,
  watchIndex,
  WatchStopped,
  type WatchTiming,
  watchUnavailable,
} from './code-index';
import { grepRequest } from './grep-query';
import { replaceCodeFiles } from './replace';

const OPEN_LIMIT = 6;
const STATUS_REFRESH_MS = 3000;
const EMPTY_REFRESH_MS = 15_000;

const STATUS: Record<string, CodeStatus> = {
  modified: 'modified',
  staged_modified: 'modified',
  untracked: 'untracked',
  staged_new: 'added',
  deleted: 'deleted',
  staged_deleted: 'deleted',
  renamed: 'renamed',
};

type Indexed = {
  /** The folder's real path, which is what the index is of. */
  root: string;
  /** What `root` was when it was indexed, so a folder replaced since isn't answered for. */
  identity: string | undefined;
  finder: CodeIndex;
  files?: CodeTreeFile[];
  /** The listing's paths, for checking one on every read and language server message. */
  paths?: { files: CodeTreeFile[]; set: Set<string> };
  statusAt?: number;
  /** The empty folders last found, and when, since the watcher only reports files. */
  empties?: { at: number; folders: string[] };
  /** Looking for them now, if something is. */
  walking?: Promise<string[]>;
  changes: ReturnType<typeof createChangeHub>;
  /** Settles once its watcher listens, or fails once it has given up on one. */
  watching: () => Promise<void>;
  /** Starts the index over, for when FFF won't scan the one it has. */
  restart: (timeout: number) => Promise<void>;
  /** Whether it has closed, as it can while a change waits for it to show one. */
  closed: () => boolean;
  close: () => void;
};

// A worktree's or submodule's .git is a pointer file, not code.
const isCode = (item: FileItem) =>
  item.relativePath !== '.git' && !item.relativePath.endsWith('/.git');

const treeFile = (path: string, gitStatus: string): CodeTreeFile => {
  const status = STATUS[gitStatus];

  return status ? { path, status } : { path };
};

// FFF counts byte offsets; the browser highlights by character.
const characterRanges = (text: string, ranges: [number, number][]) => {
  const bytes = Buffer.from(text);
  const at = (offset: number) => bytes.subarray(0, offset).toString().length;

  return ranges.map(([start, end]): [number, number] => [at(start), at(end)]);
};

const locationLine = (location?: Location) => {
  if (!location) return undefined;

  return location.type === 'range' ? location.start.line : location.line;
};

const lineMatch = (match: GrepMatch): CodeLineMatch => ({
  path: match.relativePath,
  line: match.lineNumber,
  text: match.lineContent,
  ranges: characterRanges(match.lineContent, match.matchRanges),
});

type IndexOptions = { timing: WatchTiming; open: OpenCodeIndex };

// Git reports real paths, so a folder behind a symlink is indexed where it really is.
const openIndex = async (
  folder: string,
  { timing, open }: IndexOptions,
  gaveUp: () => void,
): Promise<Indexed> => {
  const basePath = await realpath(folder).catch(() => {
    throw new WorkflowControlError('unavailable', `${folder} no longer exists.`);
  });

  const identity = await folderIdentity(basePath);
  const finder = open(basePath);

  // A slow first scan still answers from what it has found so far.
  await finder.waitForScan(SCAN_TIMEOUT_MS);

  let ready = Promise.resolve();

  // The current watcher's readiness. A restart stops it and starts another, so a stop mid-restart
  // waits for the next one; a closed index, or a restart that never got one, says so.
  const watchingNow = async (): Promise<void> => {
    const current = ready;

    try {
      return await current;
    } catch (error) {
      const restart = watching.restarting();

      if (!(error instanceof WatchStopped) || entry.closed() || !restart) throw error;

      await restart.catch(() => {});

      if (ready === current) throw watchUnavailable();

      return watchingNow();
    }
  };

  const entry: Indexed = {
    root: basePath,
    identity,
    finder,
    changes: createChangeHub(basePath, () => listing(entry).map((file) => file.path)),
    watching: watchingNow,
    restart: (timeout) => watching.restart(timeout),
    closed: () => watching.closed(),
    close: () => {
      watching.close();
      entry.changes.end();
      finder.destroy();
    },
  };

  // Any change drops the listing, and the next tree or read builds it again.
  const heard = (events: WatchEvent[]) => {
    entry.files = undefined;
    // A change to .gitignore, or a file in a folder that was empty, changes those too.
    entry.empties = undefined;
    entry.walking = undefined;
    entry.changes.note(events);
  };

  const watching = restartable(finder, basePath, () => {
    const started = watchIndex(finder, basePath, heard, timing);

    ready = started.ready;
    // Pages listening would otherwise wait for changes that never come. The index goes, so the
    // next ask starts afresh rather than hearing the same refusal.
    started.ready.catch((error: unknown) => {
      if (error instanceof WatchStopped) return;

      entry.changes.end();
      gaveUp();
    });

    return started.stop;
  });

  return entry;
};

const listing = (entry: Indexed) => {
  entry.files ??= indexedFiles(entry.finder).flatMap((item) =>
    isCode(item) ? [treeFile(item.relativePath, item.gitStatus)] : [],
  );

  return entry.files;
};

// Built again whenever the listing is, which every change drops.
const isListed = (entry: Indexed, path: string) => {
  const files = listing(entry);

  if (entry.paths?.files !== files)
    entry.paths = { files, set: new Set(files.map((file) => file.path)) };

  return entry.paths.set.has(path);
};

type OpenIndexes = LRUCache<string, Promise<Indexed>>;

const closeIndex = (indexed: Promise<Indexed>) =>
  void indexed.then(
    (entry) => entry.close(),
    () => {},
  );

const indexFolder = (indexes: OpenIndexes, folder: string, options: IndexOptions) => {
  const existing = indexes.get(folder);

  if (existing) return existing;

  const started: Promise<Indexed> = openIndex(folder, options, () => {
    if (indexes.peek(folder) === started) indexes.delete(folder);
  });

  indexes.set(folder, started);
  started.catch(() => {
    if (indexes.peek(folder) === started) indexes.delete(folder);
  });

  return started;
};

// A walk starts when the last one's old, and only the first has to be waited for: a look at a large
// repository shouldn't hold up every listing that comes after it.
const emptyFolders = (entry: Indexed, fresh = false): Promise<string[]> => {
  const { empties } = entry;

  if (!fresh && empties && Date.now() - empties.at < EMPTY_REFRESH_MS)
    return Promise.resolve(empties.folders);

  const walking =
    (!fresh && entry.walking) ||
    findEmptyFolders(
      entry.root,
      listing(entry).map(({ path }) => path),
    ).then((folders) => {
      // A change since it started has dropped it, and it's already out of date.
      if (entry.walking === walking) {
        entry.empties = { at: Date.now(), folders };
        entry.walking = undefined;
      }

      return folders;
    });

  entry.walking = walking;

  return empties ? Promise.resolve(empties.folders) : walking;
};

const codeTree = async (entry: Indexed, now: () => number): Promise<CodeTree> => {
  // Commits and staging change Git status without a file change the watcher sees, so the tree
  // refreshes it, at most every few seconds since a refresh blocks while it walks the repository.
  if (now() - (entry.statusAt ?? 0) >= STATUS_REFRESH_MS) {
    entry.finder.refreshGitStatus();
    entry.statusAt = now();
    entry.files = undefined;
  }

  const files = listing(entry);

  if (files.length > MAX_TREE_FILES)
    return { files: files.slice(0, MAX_TREE_FILES), truncated: true };

  // A slow first scan answers with what it has so far, which isn't everything that's there.
  return {
    files,
    folders: await emptyFolders(entry),
    truncated: false,
    ...(entry.finder.isScanning() ? { scanning: true } : {}),
  };
};

const findFiles = (entry: Indexed, query: string, pageSize: number) => {
  const found = unwrap(entry.finder.fileSearch(query, { pageSize }));
  const files = found.items.filter(isCode);

  return {
    files: files.map((item) => treeFile(item.relativePath, item.gitStatus)),
    total: found.totalMatched - (found.items.length - files.length),
    line: locationLine(found.location),
  };
};

// FFF stops at the page size or its time budget and hands back a cursor for the rest.
const grepLines = (
  entry: Indexed,
  query: string,
  mode: GrepMode,
  pageSize: number,
  options: CodeGrepOptions,
) => {
  const { pattern, ...search } = grepRequest(query, mode, options);

  const found = unwrap(
    entry.finder.grep(pattern, {
      ...search,
      pageSize,
      timeBudgetMs: 2000,
      enforceTimeBudget: true,
    }),
  );

  return {
    lines: found.items.slice(0, pageSize).map(lineMatch),
    error: found.regexFallbackError,
    // One file can go past the page without there being a next one.
    stoppedEarly: Boolean(found.nextCursor) || found.items.length > pageSize,
  };
};

const onDisk = async (folder: string, path: string) => {
  if (!isCodePath(path)) return false;

  const root = await realpath(folder);
  const absolute = join(root, path);

  const found = await stat(absolute).catch((error: unknown) => {
    if (isMissing(error)) return undefined;

    throw error;
  });

  return (
    Boolean(found?.isFile()) &&
    (await realpath(absolute)) === absolute &&
    !(await refuseIgnored(root, [path])).length
  );
};

// Only files FFF indexed, so ignored files like .env stay out of reach. A file written a moment ago,
// like one an agent links to, can be on disk before the watcher tells the index, so that one waits.
const requireListed = async (entry: Indexed, folder: string, path: string) => {
  if (isListed(entry, path)) return;

  if (await onDisk(folder, path)) {
    await reindexed(entry, { listed: [path] });

    if (isListed(entry, path)) return;
  }

  throw new WorkflowControlError(
    'invalid-request',
    'That file is not in this folder, or Git ignores it.',
  );
};

const readListed = async (entry: Indexed, folder: string, path: string) => {
  await requireListed(entry, folder, path);

  return readCodeFile(folder, path);
};

const imageListed = async (entry: Indexed, folder: string, path: string) => {
  await requireListed(entry, folder, path);

  return readCodeImage(folder, path);
};

const headOfListed = async (entry: Indexed, folder: string, path: string) => {
  await requireListed(entry, folder, path);

  return readHeadText(folder, path);
};

const blameListed = async (entry: Indexed, folder: string, path: string, line: number) => {
  await requireListed(entry, folder, path);

  return blameHeadLine(folder, path, line);
};

const largeListed = async (entry: Indexed, folder: string, path: string) => {
  await requireListed(entry, folder, path);

  return readLargeCodeFile(folder, path);
};

/** A project's own linter and formatter, which run its config as code. */
type ProjectTools = { lint: typeof lintCodeText; format: typeof formatCodeText };

const lintListed = async (
  entry: Indexed,
  folder: string,
  { path, text }: { path: string; text: string },
  lint: ProjectTools['lint'],
) => {
  await requireListed(entry, folder, path);

  return lint(folder, path, text);
};

const saveListed = async (
  entry: Indexed,
  folder: string,
  save: CodeFileSave,
  format: ProjectTools['format'],
) => {
  await requireListed(entry, folder, save.path);

  return writeCodeFile(folder, save, format);
};

const isOrHolds = (entry: string, path: string) => entry === path || entry.startsWith(`${path}/`);

const holdsListed = (entry: Indexed, path: string) =>
  listing(entry).some((file) => isOrHolds(file.path, path));

// A file, or a folder holding one or an empty folder, so nothing here reaches what Git ignores.
const requireEntry = async (entry: Indexed, path: string) => {
  if (listing(entry).some((file) => isOrHolds(file.path, path))) return;

  // Looked at again now rather than trusted from earlier, since what it says lets a move go ahead.
  if ((await emptyFolders(entry, true)).some((folder) => isOrHolds(folder, path))) return;

  throw new WorkflowControlError(
    'invalid-request',
    'That is not in this folder, or Git ignores it.',
  );
};

const reindexed = async (entry: Indexed, landed?: Landed) => {
  await waitUntilShown(entry, landed);

  entry.files = undefined;
  entry.statusAt = undefined;
  entry.empties = undefined;
  entry.walking = undefined;
};

const replaceListed = async (
  entry: Indexed,
  folder: string,
  files: readonly CodeReplaceFile[],
  format: ProjectTools['format'],
) => {
  const results = await replaceCodeFiles(files, {
    read: (path) => readListed(entry, folder, path),
    save: (save) => saveListed(entry, folder, save, format),
  });

  // FFF reads a file up to the size it last knew, and the search that follows would miss what's now
  // past that if it asked before the watcher had said.
  // What was written stays written, so a refresh that fails can't lose saying so.
  const sized = Object.fromEntries(
    results.flatMap((item) => (item.ok ? [[item.path, item.size]] : [])),
  );

  if (results.some(({ ok }) => ok))
    await reindexed(entry, { sized }).catch(() => {
      // Successful writes stay successful even if refreshing the index fails.
    });

  return results;
};

// Still the folder it indexed, rather than something renamed into its place since.
const sameFolder = async (entry: Indexed, folder: string) =>
  (await realpath(folder).catch(
    () => /* A folder that no longer resolves cannot reuse the old index. */ undefined,
  )) === entry.root && (await folderIdentity(entry.root)) === entry.identity;

export type CodeFinderOptions = {
  /** How many indexes stay open. */
  limit?: number;
  timing?: WatchTiming;
  /** FFF's own index unless a test stands one in. */
  open?: OpenCodeIndex;
  /** The clock a tree's Git status refresh goes by. */
  now?: () => number;
  /** The project's own linter and formatter unless stood in for. */
  tools?: ProjectTools;
  /** Where trashed files go, in its `Trash` folder; without it, the system's Trash. */
  trashHome?: string;
};

/** One FFF index per folder, shared by the Code view and the agent. The least recently used close first. */
export const createCodeFinders = ({
  limit = OPEN_LIMIT,
  timing = WATCH_TIMING,
  open = openFinder,
  now = Date.now,
  tools = { lint: lintCodeText, format: formatCodeText },
  trashHome,
}: CodeFinderOptions = {}) => {
  const options: IndexOptions = { timing, open };
  const indexes: OpenIndexes = new LRUCache({ max: limit, dispose: closeIndex });
  let closed = false;

  // Reads and writes go through the folder the index is of, so one replaced by a symlink or another
  // folder since gets an index of its own before anything in it is listed, read or written.
  const index = async (folder: string) => {
    const indexing = indexFolder(indexes, folder, options);
    const entry = await indexing;

    if (await sameFolder(entry, folder)) return entry;

    if (indexes.peek(folder) === indexing) indexes.delete(folder);

    return indexFolder(indexes, folder, options);
  };

  const finders = {
    finder: async (folder: string) => (await index(folder)).finder,
    tree: async (folder: string): Promise<CodeTree> => codeTree(await index(folder), now),
    files: async (folder: string, query: string, pageSize: number) =>
      findFiles(await index(folder), query, pageSize),
    grep: async (
      folder: string,
      query: string,
      mode: GrepMode,
      pageSize: number,
      options: CodeGrepOptions = {},
    ) => grepLines(await index(folder), query, mode, pageSize, options),
    read: async (folder: string, path: string) => readListed(await index(folder), folder, path),
    image: async (folder: string, path: string) => imageListed(await index(folder), folder, path),
    large: async (folder: string, path: string) => largeListed(await index(folder), folder, path),
    head: async (folder: string, path: string) => headOfListed(await index(folder), folder, path),
    blame: async (folder: string, path: string, line: number) =>
      blameListed(await index(folder), folder, path, line),
    listed: async (folder: string, path: string) => isListed(await index(folder), path),
    lint: async (folder: string, path: string, text: string) =>
      lintListed(await index(folder), folder, { path, text }, tools.lint),
    save: async (folder: string, save: CodeFileSave) =>
      saveListed(await index(folder), folder, save, tools.format),
    replace: async (folder: string, files: readonly CodeReplaceFile[]) =>
      replaceListed(await index(folder), folder, files, tools.format),
    create: async (folder: string, path: string) => {
      const [entry, file] = await Promise.all([index(folder), createCodeFile(folder, path)]);

      await reindexed(entry, { listed: [path] });

      return file;
    },
    createFolder: async (folder: string, path: string) => {
      const entry = await index(folder);

      await createCodeFolder(folder, path);
      await reindexed(entry);
    },
    duplicate: async (folder: string, path: string) => {
      const entry = await index(folder);

      await requireListed(entry, folder, path);

      const copy = await duplicateCodeFile(folder, path);

      await reindexed(entry, { listed: [copy] });

      return copy;
    },
    move: async (folder: string, from: string, to: string) => {
      const entry = await index(folder);

      await requireEntry(entry, from);

      // Only files are listed, so an empty folder's move has nothing to show.
      const files = holdsListed(entry, from);

      await moveCodeEntry(folder, from, to);
      await reindexed(entry, files ? { gone: [from], listed: [to] } : {});
    },
    trash: async (folder: string, path: string) => {
      const entry = await index(folder);

      await requireEntry(entry, path);

      const files = holdsListed(entry, path);
      const done = await trashCodeEntry(folder, path, trashHome);

      await reindexed(entry, files ? { gone: [path] } : {});

      return done;
    },
    trashEmpty: async (folder: string, path: string) => {
      const entry = await index(folder);

      await requireEntry(entry, path);

      const done = await trashEmptyEntry(folder, path, trashHome);

      await reindexed(entry);

      return done;
    },
    restore: async (folder: string, path: string, name: string) => {
      const entry = await index(folder);

      await restoreCodeEntry(folder, path, name, trashHome);
      await reindexed(entry);
    },
    /**
     * What listens for changes in this folder, for as long as its index stays open, once its watcher
     * is up, so nothing that changes after this answers goes unheard.
     */
    changes: async (folder: string): Promise<Indexed['changes']['watch']> => {
      const entry = await index(folder);

      try {
        await entry.watching();

        return entry.changes.watch;
      } catch (error) {
        // An index closed while this waited, as one pushed out of the cache is, has been replaced.
        if (!(error instanceof WatchStopped) || closed) throw error;

        return finders.changes(folder);
      }
    },
    close: () => {
      closed = true;
      indexes.clear();
    },
  };

  return finders;
};

export type CodeFinders = ReturnType<typeof createCodeFinders>;
