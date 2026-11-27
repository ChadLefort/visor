import { type FSWatcher, watch } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';

export type WatchTranscriptOptions = {
  dir: string;
  filePath?: string;
  extraPaths?: readonly string[];
  onChange: () => void;
  debounceMs?: number;
  pollMs?: number;
};

const safeWatch = (
  target: string,
  listener: () => void,
  onError: () => void,
): FSWatcher | undefined => {
  try {
    const watcher = watch(target, listener);

    watcher.on('error', () => {
      watcher.close();
      onError();
    });

    return watcher;
  } catch {
    return undefined;
  }
};

const fileStamp = async (filePath: string | undefined) => {
  if (!filePath) return '';

  const info = await stat(filePath).catch(() => undefined);

  return info ? `${info.size}:${info.mtimeMs}` : 'missing';
};

const dirStamp = async (dir: string) => {
  const entries = await readdir(dir).catch(() => undefined);

  if (!entries) return 'missing';

  const info = await stat(dir).catch(() => undefined);

  return `${entries.length}:${info?.mtimeMs ?? 0}`;
};

const extraStamp = async (paths: readonly string[]) =>
  paths.length > 0 ? (await Promise.all(paths.map(fileStamp))).join('\0') : '';

const createWatcherPool = (
  dir: string,
  filePath: string | undefined,
  extraPaths: readonly string[],
  trigger: () => void,
) => {
  let dirWatcher: FSWatcher | undefined;
  let fileWatcher: FSWatcher | undefined;
  const extraWatchers = new Map<string, FSWatcher>();

  const attach = () => {
    if (!dirWatcher) {
      const watcher = safeWatch(dir, trigger, () => {
        if (dirWatcher === watcher) dirWatcher = undefined;
      });

      dirWatcher = watcher;
    }

    if (filePath && !fileWatcher) {
      const watcher = safeWatch(filePath, trigger, () => {
        if (fileWatcher === watcher) fileWatcher = undefined;
      });

      fileWatcher = watcher;
    }

    for (const extraPath of extraPaths) {
      if (extraWatchers.has(extraPath)) continue;

      const watcher = safeWatch(extraPath, trigger, () => {
        if (extraWatchers.get(extraPath) === watcher) extraWatchers.delete(extraPath);
      });

      if (watcher) extraWatchers.set(extraPath, watcher);
    }
  };

  const close = () => {
    dirWatcher?.close();
    fileWatcher?.close();

    for (const watcher of extraWatchers.values()) watcher.close();

    extraWatchers.clear();
  };

  return { attach, close };
};

/**
 * Watches a bound transcript file and its parent directory with `fs.watch` plus a stat-polling
 * fallback so newly created transcripts attach automatically and appended lines stream smoothly.
 */
export const watchTranscript = ({
  dir,
  filePath,
  extraPaths = [],
  onChange,
  debounceMs = 100,
  pollMs = 1000,
}: WatchTranscriptOptions) => {
  let closed = false;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let lastFileStamp = '';
  let lastDirStamp = '';
  let lastExtraStamp = '';

  const trigger = () => {
    if (closed) return;

    if (debounce) clearTimeout(debounce);

    debounce = setTimeout(() => {
      debounce = undefined;

      if (!closed) onChange();
    }, debounceMs);
  };

  const watchers = createWatcherPool(dir, filePath, extraPaths, trigger);

  watchers.attach();

  void Promise.all([fileStamp(filePath), dirStamp(dir), extraStamp(extraPaths)]).then(
    ([file, folder, extra]) => {
      lastFileStamp = file;
      lastDirStamp = folder;
      lastExtraStamp = extra;
    },
  );

  const poll = setInterval(async () => {
    if (closed) return;

    watchers.attach();

    // While waiting for a new transcript, poll every tick because adapters write inside nested subdirs.
    if (!filePath) {
      trigger();

      return;
    }

    const [file, folder, extra] = await Promise.all([
      fileStamp(filePath),
      dirStamp(dir),
      extraStamp(extraPaths),
    ]);

    if (file !== lastFileStamp || folder !== lastDirStamp || extra !== lastExtraStamp) {
      lastFileStamp = file;
      lastDirStamp = folder;
      lastExtraStamp = extra;
      trigger();
    }
  }, pollMs);

  return {
    close: () => {
      closed = true;

      if (debounce) clearTimeout(debounce);

      clearInterval(poll);
      watchers.close();
    },
  };
};
