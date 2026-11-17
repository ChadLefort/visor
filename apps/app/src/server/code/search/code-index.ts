import {
  FileFinder,
  type Result,
  type WatchBatchCallback,
  type WatchEvent,
  type WatchUnsubscribe,
} from '@ff-labs/fff-bun';
import { getLogger } from '@logtape/logtape';
import { WorkflowControlError } from '@visor/shared/responses';

const logger = getLogger(['visor', 'code', 'watch']);

export const SCAN_TIMEOUT_MS = 15_000;
export const MAX_TREE_FILES = 100_000;
const WATCH_RETRY_MS = 200;
const WATCH_TRIES = 150;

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

export const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: string }) => {
  if (!result.ok) throw new WorkflowControlError('unavailable', result.error);

  return result.value;
};

export type WatchTiming = { retry: number; tries: number };

export const WATCH_TIMING: WatchTiming = { retry: WATCH_RETRY_MS, tries: WATCH_TRIES };

export const watchUnavailable = () =>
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

export const openFinder: OpenCodeIndex = (basePath) => unwrap(FileFinder.create({ basePath }));

// Every indexed file, so the finder's results past the tree's limit still open.
export const indexedFiles = (finder: CodeIndex) => {
  const first = unwrap(finder.glob('**/*', { pageSize: MAX_TREE_FILES }));

  if (first.totalMatched <= first.items.length) return first.items;

  return unwrap(finder.glob('**/*', { pageSize: first.totalMatched })).items;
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
export type Landed = { listed?: string[]; gone?: string[]; sized?: Record<string, number> };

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
export const waitUntilShown = async (
  entry: { finder: CodeIndex; closed: () => boolean; restart: (timeout: number) => Promise<void> },
  landed: Landed = {},
) => {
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
};
