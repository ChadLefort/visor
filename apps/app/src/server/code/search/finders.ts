import { realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { FileItem, GrepMatch, GrepMode, Location, WatchEvent } from '@ff-labs/fff-bun';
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

import { directoryIdentity } from '../directories';
import { createChangeHub } from '../directory-changes';
import { isCodePath, refuseIgnored } from '../files/code-access';
import { findEmptyDirectories } from '../files/empty-directories';
import {
  createCodeDirectory,
  createCodeFile,
  duplicateCodeFile,
  moveCodeEntry,
  restoreCodeEntry,
  trashCodeEntry,
  trashEmptyEntry,
} from '../files/file-ops';
import { readCodeFile, readCodeImage, readLargeCodeFile, writeCodeFile } from '../files/files';
import type { CodeFileSave } from '../files/files';
import { blameHeadLine, readHeadText } from '../git';
import { formatCodeText } from '../lint-and-format/format';
import { lintCodeText } from '../lint-and-format/lint';
import {
  indexedFiles,
  MAX_TREE_FILES,
  openFinder,
  restartable,
  SCAN_TIMEOUT_MS,
  unwrap,
  waitUntilShown,
  WATCH_TIMING,
  watchIndex,
  WatchStopped,
  watchUnavailable,
} from './code-index';
import type { CodeIndex, Landed, OpenCodeIndex, WatchTiming } from './code-index';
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
  root: string;
  // oxlint-disable-next-line visor/comments
  /** What `root` was when it was indexed, so a directory replaced since isn't answered for. */
  identity: string | undefined;
  finder: CodeIndex;
  files?: CodeTreeFile[];
  /** The listing's paths, for checking one on every read and language server message. */
  paths?: { files: CodeTreeFile[]; set: Set<string> };
  statusAt?: number;
  // oxlint-disable-next-line visor/comments
  /** The empty directories last found, and when, since the watcher only reports files. */
  empties?: { at: number; folders: string[] };
  walking?: Promise<string[]>;
  changes: ReturnType<typeof createChangeHub>;
  watching: () => Promise<void>;
  /** Starts the index over, for when FFF won't scan the one it has. */
  restart: (timeout: number) => Promise<void>;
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

// oxlint-disable-next-line visor/comments
// Git reports real paths, so a directory behind a symlink is indexed where it really is.
const openIndex = async (
  directory: string,
  { timing, open }: IndexOptions,
  gaveUp: () => void,
): Promise<Indexed> => {
  const basePath = await realpath(directory).catch(() => {
    throw new WorkflowControlError('unavailable', `${directory} no longer exists.`);
  });

  const identity = await directoryIdentity(basePath);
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

  const heard = (events: WatchEvent[]) => {
    entry.files = undefined;
    // oxlint-disable-next-line visor/comments
    // A change to .gitignore, or a file in a directory that was empty, changes those too.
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

const isListed = (entry: Indexed, path: string) => {
  const files = listing(entry);

  if (entry.paths?.files !== files) {
    entry.paths = { files, set: new Set(files.map((file) => file.path)) };
  }

  return entry.paths.set.has(path);
};

type OpenIndexes = LRUCache<string, Promise<Indexed>>;

const closeIndex = (indexed: Promise<Indexed>) =>
  void indexed.then(
    (entry) => entry.close(),
    () => {},
  );

const indexDirectory = (indexes: OpenIndexes, directory: string, options: IndexOptions) => {
  const existing = indexes.get(directory);

  if (existing) return existing;

  const started: Promise<Indexed> = openIndex(directory, options, () => {
    if (indexes.peek(directory) === started) indexes.delete(directory);
  });

  indexes.set(directory, started);
  started.catch(() => {
    if (indexes.peek(directory) === started) indexes.delete(directory);
  });

  return started;
};

// A walk starts when the last one's old, and only the first has to be waited for: a look at a large
// repository shouldn't hold up every listing that comes after it.
const emptyDirectories = (entry: Indexed, fresh = false): Promise<string[]> => {
  const { empties } = entry;

  if (!fresh && empties && Date.now() - empties.at < EMPTY_REFRESH_MS) {
    return Promise.resolve(empties.folders);
  }

  const walking =
    (!fresh && entry.walking) ||
    findEmptyDirectories(
      entry.root,
      listing(entry).map(({ path }) => path),
    ).then((directories) => {
      // A change since it started has dropped it, and it's already out of date.
      if (entry.walking === walking) {
        entry.empties = { at: Date.now(), folders: directories };
        entry.walking = undefined;
      }

      return directories;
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

  if (files.length > MAX_TREE_FILES) {
    return { files: files.slice(0, MAX_TREE_FILES), truncated: true };
  }

  // A slow first scan answers with what it has so far, which isn't everything that's there.
  return {
    files,
    folders: await emptyDirectories(entry),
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

const onDisk = async (directory: string, path: string) => {
  if (!isCodePath(path)) return false;

  const root = await realpath(directory);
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
const requireListed = async (entry: Indexed, directory: string, path: string) => {
  if (isListed(entry, path)) return;

  if (await onDisk(directory, path)) {
    await reindexed(entry, { listed: [path] });

    if (isListed(entry, path)) return;
  }

  throw new WorkflowControlError(
    'invalid-request',
    'That file is not in this directory, or Git ignores it.',
  );
};

const readListed = async (entry: Indexed, directory: string, path: string) => {
  await requireListed(entry, directory, path);

  return readCodeFile(directory, path);
};

const imageListed = async (entry: Indexed, directory: string, path: string) => {
  await requireListed(entry, directory, path);

  return readCodeImage(directory, path);
};

const headOfListed = async (entry: Indexed, directory: string, path: string) => {
  await requireListed(entry, directory, path);

  return readHeadText(directory, path);
};

const blameListed = async (entry: Indexed, directory: string, path: string, line: number) => {
  await requireListed(entry, directory, path);

  return blameHeadLine(directory, path, line);
};

const largeListed = async (entry: Indexed, directory: string, path: string) => {
  await requireListed(entry, directory, path);

  return readLargeCodeFile(directory, path);
};

type ProjectTools = { lint: typeof lintCodeText; format: typeof formatCodeText };

const lintListed = async (
  entry: Indexed,
  directory: string,
  { path, text }: { path: string; text: string },
  lint: ProjectTools['lint'],
) => {
  await requireListed(entry, directory, path);

  return lint(directory, path, text);
};

const saveListed = async (
  entry: Indexed,
  directory: string,
  save: CodeFileSave,
  format: ProjectTools['format'],
) => {
  await requireListed(entry, directory, save.path);

  return writeCodeFile(directory, save, format);
};

const isOrHolds = (entry: string, path: string) => entry === path || entry.startsWith(`${path}/`);

const holdsListed = (entry: Indexed, path: string) =>
  listing(entry).some((file) => isOrHolds(file.path, path));

// oxlint-disable-next-line visor/comments
// A file, or a directory holding one or an empty directory, so nothing here reaches what Git ignores.
const requireEntry = async (entry: Indexed, path: string) => {
  if (listing(entry).some((file) => isOrHolds(file.path, path))) return;

  // Looked at again now rather than trusted from earlier, since what it says lets a move go ahead.
  if ((await emptyDirectories(entry, true)).some((directory) => isOrHolds(directory, path))) return;

  throw new WorkflowControlError(
    'invalid-request',
    'That is not in this directory, or Git ignores it.',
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
  directory: string,
  files: readonly CodeReplaceFile[],
  format: ProjectTools['format'],
) => {
  const results = await replaceCodeFiles(files, {
    read: (path) => readListed(entry, directory, path),
    save: (save) => saveListed(entry, directory, save, format),
  });

  // FFF reads a file up to the size it last knew, and the search that follows would miss what's now
  // past that if it asked before the watcher had said.
  const sized = Object.fromEntries(
    results.flatMap((item) => (item.ok ? [[item.path, item.size]] : [])),
  );

  if (results.some(({ ok }) => ok)) {
    await reindexed(entry, { sized }).catch(() => {
      // Successful writes stay successful even if refreshing the index fails.
    });
  }

  return results;
};

// oxlint-disable-next-line visor/comments
// Still the directory it indexed, rather than something renamed into its place since.
const sameDirectory = async (entry: Indexed, directory: string) =>
  (await realpath(directory).catch(
    () =>
      // oxlint-disable-next-line visor/comments
      /* A directory that no longer resolves cannot reuse the old index. */ undefined,
  )) === entry.root && (await directoryIdentity(entry.root)) === entry.identity;

export type CodeFinderOptions = {
  limit?: number;
  timing?: WatchTiming;
  open?: OpenCodeIndex;
  now?: () => number;
  tools?: ProjectTools;
  trashHome?: string;
};

// oxlint-disable-next-line visor/comments
/** One FFF index per directory, shared by the Code view and the agent. The least recently used close first. */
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

  // oxlint-disable-next-line visor/comments
  // Reads and writes go through the directory the index is of, so one replaced by a symlink or another
  // directory since gets an index of its own before anything in it is listed, read or written.
  const index = async (directory: string) => {
    const indexing = indexDirectory(indexes, directory, options);
    const entry = await indexing;

    if (await sameDirectory(entry, directory)) return entry;

    if (indexes.peek(directory) === indexing) indexes.delete(directory);

    return indexDirectory(indexes, directory, options);
  };

  const finders = {
    finder: async (directory: string) => (await index(directory)).finder,
    tree: async (directory: string): Promise<CodeTree> => codeTree(await index(directory), now),
    files: async (directory: string, query: string, pageSize: number) =>
      findFiles(await index(directory), query, pageSize),
    grep: async (
      directory: string,
      query: string,
      mode: GrepMode,
      pageSize: number,
      options: CodeGrepOptions = {},
    ) => grepLines(await index(directory), query, mode, pageSize, options),
    read: async (directory: string, path: string) =>
      readListed(await index(directory), directory, path),
    image: async (directory: string, path: string) =>
      imageListed(await index(directory), directory, path),
    large: async (directory: string, path: string) =>
      largeListed(await index(directory), directory, path),
    head: async (directory: string, path: string) =>
      headOfListed(await index(directory), directory, path),
    blame: async (directory: string, path: string, line: number) =>
      blameListed(await index(directory), directory, path, line),
    listed: async (directory: string, path: string) => isListed(await index(directory), path),
    lint: async (directory: string, path: string, text: string) =>
      lintListed(await index(directory), directory, { path, text }, tools.lint),
    save: async (directory: string, save: CodeFileSave) =>
      saveListed(await index(directory), directory, save, tools.format),
    replace: async (directory: string, files: readonly CodeReplaceFile[]) =>
      replaceListed(await index(directory), directory, files, tools.format),
    create: async (directory: string, path: string) => {
      const [entry, file] = await Promise.all([index(directory), createCodeFile(directory, path)]);

      await reindexed(entry, { listed: [path] });

      return file;
    },
    createDirectory: async (directory: string, path: string) => {
      const entry = await index(directory);

      await createCodeDirectory(directory, path);
      await reindexed(entry);
    },
    duplicate: async (directory: string, path: string) => {
      const entry = await index(directory);

      await requireListed(entry, directory, path);

      const copy = await duplicateCodeFile(directory, path);

      await reindexed(entry, { listed: [copy] });

      return copy;
    },
    move: async (directory: string, from: string, to: string) => {
      const entry = await index(directory);

      await requireEntry(entry, from);

      // oxlint-disable-next-line visor/comments
      // Only files are listed, so an empty directory's move has nothing to show.
      const files = holdsListed(entry, from);

      await moveCodeEntry(directory, from, to);
      await reindexed(entry, files ? { gone: [from], listed: [to] } : {});
    },
    trash: async (directory: string, path: string) => {
      const entry = await index(directory);

      await requireEntry(entry, path);

      const files = holdsListed(entry, path);
      const done = await trashCodeEntry(directory, path, trashHome);

      await reindexed(entry, files ? { gone: [path] } : {});

      return done;
    },
    trashEmpty: async (directory: string, path: string) => {
      const entry = await index(directory);

      await requireEntry(entry, path);

      const done = await trashEmptyEntry(directory, path, trashHome);

      await reindexed(entry);

      return done;
    },
    restore: async (directory: string, path: string, name: string) => {
      const entry = await index(directory);

      await restoreCodeEntry(directory, path, name, trashHome);
      await reindexed(entry);
    },
    // oxlint-disable-next-line visor/comments
    /**
     * What listens for changes in this directory, for as long as its index stays open, once its watcher
     * is up, so nothing that changes after this answers goes unheard.
     */
    changes: async (directory: string): Promise<Indexed['changes']['watch']> => {
      const entry = await index(directory);

      try {
        await entry.watching();

        return entry.changes.watch;
      } catch (error) {
        // An index closed while this waited, as one pushed out of the cache is, has been replaced.
        if (!(error instanceof WatchStopped) || closed) throw error;

        return finders.changes(directory);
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
