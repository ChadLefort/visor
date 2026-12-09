import { realpathSync } from 'node:fs';

import { FileFinder } from '@ff-labs/fff-bun';
import type { WatchBatchCallback, WatchEvent } from '@ff-labs/fff-bun';

import { waitUntilShown } from './code-index';
import type { CodeIndex, OpenCodeIndex } from './code-index';

type FakeIndex = {
  root: string;
  index: CodeIndex;
  up: boolean;
  refused: number;
  listeners: Set<WatchBatchCallback>;
  send: (events: WatchEvent[]) => Promise<void>;
};

/**
 * Real FFF indexes with FFF's own watching off, so no test holds a native watcher, and a stand-in
 * watcher for each. New indexes' watchers start `up` or down; `letUp` brings every one up.
 */
export const fakeCodeIndexes = ({ up = true } = {}) => {
  const opened: FakeIndex[] = [];
  let comesUp = up;

  const open: OpenCodeIndex = (basePath) => {
    const created = FileFinder.create({ basePath, disableWatch: true });

    if (!created.ok) throw new Error(created.error);

    const finder = created.value;
    const listeners = new Set<WatchBatchCallback>();

    const index: CodeIndex = {
      getScanProgress: () => {
        const progress = finder.getScanProgress();

        return progress.ok
          ? { ok: true, value: { ...progress.value, isWatcherReady: fake.up } }
          : progress;
      },
      // Starting over stops FFF's watcher, and with it every subscription.
      reindex: (path) => {
        listeners.clear();

        return finder.reindex(path);
      },
      waitForScan: (timeout) => finder.waitForScan(timeout),
      scanFiles: () => finder.scanFiles(),
      isScanning: () => finder.isScanning(),
      glob: (pattern, options) => finder.glob(pattern, options),
      fileSearch: (query, options) => finder.fileSearch(query, options),
      grep: (query, options) => finder.grep(query, options),
      refreshGitStatus: () => finder.refreshGitStatus(),
      destroy: () => {
        listeners.clear();
        finder.destroy();
      },
      get isDestroyed() {
        return finder.isDestroyed;
      },
      watch: (callback) => {
        if (!fake.up) {
          fake.refused += 1;

          return { ok: false, error: 'Failed to subscribe: File system watcher is not ready' };
        }

        listeners.add(callback);

        return { ok: true, value: () => listeners.delete(callback) };
      },
    };

    const fake: FakeIndex = {
      root: basePath,
      index,
      up: comesUp,
      refused: 0,
      listeners,
      send: async (events) => {
        await waitUntilShown({ finder: index, closed: () => false, restart: async () => {} });

        for (const listener of listeners) listener(events);
      },
    };

    opened.push(fake);

    return index;
  };

  return {
    open,
    opened,
    of: (directory: string) => {
      const root = realpathSync(directory);
      const found = opened.findLast((fake) => fake.root === root);

      if (!found) throw new Error(`No index was opened for ${directory}.`);

      return found;
    },
    letUp: () => {
      comesUp = true;

      for (const fake of opened) fake.up = true;
    },
  };
};
