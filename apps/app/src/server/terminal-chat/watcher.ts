import { type FSWatcher, watch } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';

export type WatchTranscriptOptions = {
  dir: string;
  filePath?: string;
  onChange: () => void;
  debounceMs?: number;
  pollMs?: number;
};

const safeWatch = (target: string, listener: () => void): FSWatcher | undefined => {
  try {
    const watcher = watch(target, listener);

    watcher.on('error', () => {
      watcher.close();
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

/**
 * Watches a bound transcript file and its parent directory with `fs.watch` plus a stat-polling
 * fallback so newly created transcripts attach automatically and appended lines stream smoothly.
 */
export const watchTranscript = ({
  dir,
  filePath,
  onChange,
  debounceMs = 100,
  pollMs = 1000,
}: WatchTranscriptOptions) => {
  let closed = false;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let dirWatcher: FSWatcher | undefined;
  let fileWatcher: FSWatcher | undefined;
  let lastFileStamp = '';
  let lastDirStamp = '';

  const trigger = () => {
    if (closed) return;

    if (debounce) clearTimeout(debounce);

    debounce = setTimeout(() => {
      debounce = undefined;

      if (!closed) onChange();
    }, debounceMs);
  };

  const attachWatchers = () => {
    if (!dirWatcher) dirWatcher = safeWatch(dir, trigger);

    if (filePath && !fileWatcher) fileWatcher = safeWatch(filePath, trigger);
  };

  attachWatchers();

  void Promise.all([fileStamp(filePath), dirStamp(dir)]).then(([file, folder]) => {
    lastFileStamp = file;
    lastDirStamp = folder;
  });

  const poll = setInterval(async () => {
    if (closed) return;

    attachWatchers();

    // While waiting for a new transcript, poll every tick because adapters write inside nested subdirs.
    if (!filePath) {
      trigger();

      return;
    }

    const [file, folder] = await Promise.all([fileStamp(filePath), dirStamp(dir)]);

    if (file !== lastFileStamp || folder !== lastDirStamp) {
      lastFileStamp = file;
      lastDirStamp = folder;
      trigger();
    }
  }, pollMs);

  return {
    close: () => {
      closed = true;

      if (debounce) clearTimeout(debounce);

      clearInterval(poll);
      dirWatcher?.close();
      fileWatcher?.close();
    },
  };
};
