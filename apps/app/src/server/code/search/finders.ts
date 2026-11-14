import { realpath } from 'node:fs/promises';

import {
  FileFinder,
  type FileItem,
  type GrepMatch,
  type GrepMode,
  type Location,
  type Result,
  type WatchBatchCallback,
  type WatchEvent,
  type WatchUnsubscribe,
} from '@ff-labs/fff-bun';
import { getLogger } from '@logtape/logtape';
import type {
  CodeGrepOptions,
  CodeLineMatch,
  CodeReplaceFile,
  CodeStatus,
  CodeTree,
  CodeTreeFile,
} from '@visor/shared/code/code';
import { WorkflowControlError } from '@visor/shared/responses';
import { LRUCache } from 'lru-cache';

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
import { lintCodeText } from '../lint-and-format/lint';
import { grepRequest } from './grep-query';
import { replaceCodeFiles } from './replace';

const logger = getLogger(['visor', 'code', 'watch']);

const OPEN_LIMIT = 6;
const SCAN_TIMEOUT_MS = 15_000;
const MAX_TREE_FILES = 100_000;
const STATUS_REFRESH_MS = 3000;
const EMPTY_REFRESH_MS = 15_000;
const WATCH_RETRY_MS = 200;
const WATCH_TRIES = 150;

const STATUS: Record<string, CodeStatus> = {
  modified: 'modified',
  staged_modified: 'modified',
  untracked: 'untracked',
  staged_new: 'added',
  deleted: 'deleted',
  staged_deleted: 'deleted',
  renamed: 'renamed',
};

/** What Visor asks of an FFF index, so tests can stand in a watcher they control. */
export type CodeIndex = Pick<
  FileFinder,
  | 'getScanProgress'
  | 'reindex'
  | 'waitForScan'
  | 'scanFiles'
  | 'isScanning'
  | 'glob'
  | 'fileSearch'
  | 'grep'
  | 'refreshGitStatus'
  | 'destroy'
  | 'isDestroyed'
> & { watch: (callback: WatchBatchCallback) => Result<WatchUnsubscribe> };

/** Opens a folder's index, which `createCodeFinders` closes with `destroy`. */
export type OpenCodeIndex = (basePath: string) => CodeIndex;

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

const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: string }) => {
  if (!result.ok) throw new WorkflowControlError('unavailable', result.error);

  return result.value;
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

export type WatchTiming = { retry: number; tries: number };

const WATCH_TIMING: WatchTiming = { retry: WATCH_RETRY_MS, tries: WATCH_TRIES };

const watchUnavailable = () =>
  new WorkflowControlError('unavailable', 'Visor could not watch this folder for changes.');

/** A watcher stopped before it came up, as a restart or close stops it; asking again may get one. */
export class WatchStopped extends Error {
  constructor() {
    super('The watcher stopped before it came up.');
  }
}

/**
 * Listens to an index's watcher. It comes up once the scan has finished, and asking before then
 * fails, so this keeps asking. Only tries after the scan count toward giving up, so a long scan is
 * never refused. `ready` settles once it listens, fails with the reason once it gives up, and fails
 * with `WatchStopped` if it's stopped first.
 */
export const watchIndex = (
  finder: Pick<CodeIndex, 'watch' | 'getScanProgress'>,
  basePath: string,
  heard: (events: WatchEvent[]) => void,
  { retry, tries: allowed }: WatchTiming = WATCH_TIMING,
) => {
  const ready = Promise.withResolvers<void>();
  let stop = () => {};
  let tries = 0;
  let settled = false;

  const settle = (error?: Error) => {
    settled = true;

    if (error) ready.reject(error);
    else ready.resolve();
  };

  const scanning = () => {
    const progress = finder.getScanProgress();

    return progress.ok && progress.value.isScanning;
  };

  const start = () => {
    const watching = finder.watch(heard);

    if (watching.ok) {
      stop = watching.value;

      // Whatever happened while it wasn't up went unheard.
      if (tries) heard([{ kind: 'rescan', path: basePath }]);

      settle();
    } else if (scanning() || (tries += 1) < allowed) {
      const timer = setTimeout(start, retry);

      stop = () => clearTimeout(timer);
    } else {
      logger.error('Gave up watching {folder} for changes after {tries} tries: {error}', {
        folder: basePath,
        tries,
        error: watching.error,
      });
      settle(watchUnavailable());
    }
  };

  // Whoever asks hears the failure; nobody asking isn't an unhandled one.
  ready.promise.catch(() => {});
  start();

  return {
    ready: ready.promise,
    stop: () => {
      stop();

      if (!settled) settle(new WatchStopped());
    },
  };
};

/**
 * One watcher on an index, through its restarts, until it closes. A restart asked for while one runs
 * waits for that one rather than starting another, and a close mid-restart leaves nothing listening.
 */
export const restartable = (
  finder: Pick<CodeIndex, 'reindex' | 'waitForScan'>,
  basePath: string,
  watch: () => () => void,
) => {
  let closed = false;
  let stop = watch();
  let restarting: Promise<void> | undefined;

  const restart = async (timeout: number) => {
    // Starting over stops FFF's watcher, so this listens again once it's back.
    stop();
    stop = () => {};
    unwrap(finder.reindex(basePath));
    await finder.waitForScan(timeout);

    if (!closed) stop = watch();
  };

  return {
    restart: (timeout: number) => {
      if (closed) return Promise.resolve();

      restarting ??= restart(timeout).finally(() => {
        restarting = undefined;
      });

      return restarting;
    },
    /** The restart in progress, if one is. */
    restarting: () => restarting,
    closed: () => closed,
    close: () => {
      closed = true;
      stop();
    },
  };
};

const openFinder: OpenCodeIndex = (basePath) => unwrap(FileFinder.create({ basePath }));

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

// Every indexed file, so the finder's results past the tree's limit still open.
const indexedFiles = (finder: CodeIndex) => {
  const first = unwrap(finder.glob('**/*', { pageSize: MAX_TREE_FILES }));

  if (first.totalMatched <= first.items.length) return first.items;

  return unwrap(finder.glob('**/*', { pageSize: first.totalMatched })).items;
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

// Only files FFF indexed, so ignored files like .env stay out of reach.
const requireListed = (entry: Indexed, path: string) => {
  if (!isListed(entry, path))
    throw new WorkflowControlError(
      'invalid-request',
      'That file is not in this folder, or Git ignores it.',
    );
};

const readListed = (entry: Indexed, folder: string, path: string) => {
  requireListed(entry, path);

  return readCodeFile(folder, path);
};

const imageListed = (entry: Indexed, folder: string, path: string) => {
  requireListed(entry, path);

  return readCodeImage(folder, path);
};

const headOfListed = (entry: Indexed, folder: string, path: string) => {
  requireListed(entry, path);

  return readHeadText(folder, path);
};

const blameListed = (entry: Indexed, folder: string, path: string, line: number) => {
  requireListed(entry, path);

  return blameHeadLine(folder, path, line);
};

const largeListed = (entry: Indexed, folder: string, path: string) => {
  requireListed(entry, path);

  return readLargeCodeFile(folder, path);
};

const lintListed = (entry: Indexed, folder: string, path: string, text: string) => {
  requireListed(entry, path);

  return lintCodeText(folder, path, text);
};

const saveListed = (entry: Indexed, folder: string, save: CodeFileSave) => {
  requireListed(entry, save.path);

  return writeCodeFile(folder, save);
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

const SCAN_START_MS = 2000;

type Scanner = Pick<CodeIndex, 'scanFiles' | 'isScanning' | 'waitForScan'>;

/** FFF quietly skips a scan while its other finders are busy, so this asks until one has started. */
export const rescan = async (finder: Scanner) => {
  const deadline = Date.now() + SCAN_START_MS;

  unwrap(finder.scanFiles());

  while (!finder.isScanning() && Date.now() < deadline) {
    await Bun.sleep(5);
    unwrap(finder.scanFiles());
  }

  await finder.waitForScan(SCAN_TIMEOUT_MS);
};

/** What the index has to show once a change has landed: files listed, gone, or at a new size. */
type Landed = { listed?: string[]; gone?: string[]; sized?: Record<string, number> };

const holds = (paths: Set<string>, path: string) =>
  paths.has(path) || [...paths].some((item) => item.startsWith(`${path}/`));

const shows = (finder: CodeIndex, { listed = [], gone = [], sized = {} }: Landed) => {
  const items = indexedFiles(finder);
  const paths = new Set(items.map((item) => item.relativePath));
  const sizes = new Map(items.map((item) => [item.relativePath, item.size]));

  return (
    listed.every((path) => holds(paths, path)) &&
    gone.every((path) => !holds(paths, path)) &&
    Object.entries(sized).every(([path, size]) => sizes.get(path) === size)
  );
};

const SHOWN_POLL_MS = 25;

// What was just changed has to be listed now, since it opens next, not whenever the watcher says.
// One scan isn't proof: FFF can skip it while another finder is busy, or still be reading. So this
// scans until the index shows the change itself, within the scan timeout.
const reindexed = async (entry: Indexed, landed: Landed = {}) => {
  const deadline = Date.now() + SCAN_TIMEOUT_MS;

  await rescan(entry.finder);

  // An index closed meanwhile has nothing left to show, and the next one opened lists it all anew.
  while (!entry.closed() && !shows(entry.finder, landed) && Date.now() < deadline) {
    // FFF ignores a scan until its own watcher is up, which on a busy machine can take longer than
    // anyone waits, so then the index starts over, which scans at once.
    if (unwrap(entry.finder.getScanProgress()).isWatcherReady) {
      await Bun.sleep(SHOWN_POLL_MS);
      await rescan(entry.finder);
    } else {
      await entry.restart(deadline - Date.now());
    }
  }

  entry.files = undefined;
  entry.statusAt = undefined;
  entry.empties = undefined;
  entry.walking = undefined;
};

const replaceListed = async (entry: Indexed, folder: string, files: readonly CodeReplaceFile[]) => {
  const results = await replaceCodeFiles(files, {
    read: (path) => readListed(entry, folder, path),
    save: (save) => saveListed(entry, folder, save),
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
};

/** One FFF index per folder, shared by the Code view and the agent. The least recently used close first. */
export const createCodeFinders = ({
  limit = OPEN_LIMIT,
  timing = WATCH_TIMING,
  open = openFinder,
  now = Date.now,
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
      lintListed(await index(folder), folder, path, text),
    save: async (folder: string, save: CodeFileSave) =>
      saveListed(await index(folder), folder, save),
    replace: async (folder: string, files: readonly CodeReplaceFile[]) =>
      replaceListed(await index(folder), folder, files),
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

      requireListed(entry, path);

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
      const done = await trashCodeEntry(folder, path);

      await reindexed(entry, files ? { gone: [path] } : {});

      return done;
    },
    trashEmpty: async (folder: string, path: string) => {
      const entry = await index(folder);

      await requireEntry(entry, path);

      const done = await trashEmptyEntry(folder, path);

      await reindexed(entry);

      return done;
    },
    restore: async (folder: string, path: string, name: string) => {
      const entry = await index(folder);

      await restoreCodeEntry(folder, path, name);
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
