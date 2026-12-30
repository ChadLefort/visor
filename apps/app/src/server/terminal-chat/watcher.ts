import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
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

const fileStamp = async (filePath: string) => {
  const info = await stat(filePath).catch(() => undefined);

  return info ? `${info.size}:${info.mtimeMs}` : 'missing';
};

const dirStamp = async (dir: string) => {
  const entries = await readdir(dir).catch(() => undefined);

  if (!entries) return 'missing';

  const info = await stat(dir).catch(() => undefined);

  return `${entries.length}:${info?.mtimeMs ?? 0}`;
};

const createWatcherPool = (paths: readonly string[], trigger: () => void) => {
  const watchers = new Map<string, FSWatcher>();

  const attach = () => {
    for (const path of paths) {
      if (watchers.has(path)) continue;

      const watcher = safeWatch(path, trigger, () => {
        if (watchers.get(path) === watcher) watchers.delete(path);
      });

      if (watcher) watchers.set(path, watcher);
    }
  };

  const close = () => {
    for (const watcher of watchers.values()) watcher.close();

    watchers.clear();
  };

  return { attach, close };
};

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
  let lastStamp = '';
  const files = [...(filePath ? [filePath] : []), ...extraPaths];

  const readStamp = async () =>
    (await Promise.all([dirStamp(dir), ...files.map(fileStamp)])).join('\0');

  const trigger = () => {
    if (closed) return;

    if (debounce) clearTimeout(debounce);

    debounce = setTimeout(() => {
      debounce = undefined;

      if (!closed) onChange();
    }, debounceMs);
  };

  const watchers = createWatcherPool([dir, ...files], trigger);

  watchers.attach();

  void readStamp().then((stamp) => {
    lastStamp = stamp;
  });

  const tick = async () => {
    if (closed) return;

    watchers.attach();

    // While waiting for a new transcript, poll every tick because adapters write inside nested subdirs.
    if (!filePath) {
      trigger();

      return;
    }

    const stamp = await readStamp();

    if (stamp !== lastStamp) {
      lastStamp = stamp;
      trigger();
    }
  };

  const poll = setInterval(() => {
    void tick();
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
