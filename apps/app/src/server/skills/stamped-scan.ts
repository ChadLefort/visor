import { stat } from 'node:fs/promises';
import { dirname } from 'node:path';

import { LRUCache } from 'lru-cache';

const stampedPaths = (root: string, files: readonly string[]) => {
  const paths = new Set([root]);

  for (const file of files) {
    paths.add(file);

    for (let folder = dirname(file); folder.startsWith(root); folder = dirname(folder)) {
      paths.add(folder);

      if (folder === root || dirname(folder) === folder) break;
    }
  }

  return [...paths];
};

const stampOf = async (paths: readonly string[]) =>
  (
    await Promise.all(
      paths.map((path) =>
        stat(path).then(
          ({ mtimeMs, size }) => `${mtimeMs}:${size}`,
          () => '-',
        ),
      ),
    )
  ).join('|');

// oxlint-disable-next-line visor/comments -- a stamp misses a file added under a folder with none
/**
 * How long one scan serves while nothing it found has changed on disk. A file in a new folder
 * below one that holds nothing yet changes nothing stamped, so this is how late it may show.
 */
const SCAN_REUSE_MS = 30_000;

type StampedScan<Value> = { paths: string[]; stamp: string; value: Value };

type StampedScanOptions = {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
};

export const createStampedScanCache = <Value>({
  ttlMs = SCAN_REUSE_MS,
  maxEntries = 128,
  now = Date.now,
}: StampedScanOptions = {}) => {
  const entries = new LRUCache<string, StampedScan<Value>>({
    max: maxEntries,
    ttl: ttlMs,
    ttlResolution: 0,
    perf: { now },
  });

  return {
    read: async (
      key: string,
      root: string,
      scan: () => Promise<{ value: Value; files: readonly string[] }>,
    ) => {
      const held = entries.get(key);

      if (held && (await stampOf(held.paths)) === held.stamp) return held;

      const { value, files } = await scan();
      const paths = stampedPaths(root, files);
      const next: StampedScan<Value> = { paths, stamp: await stampOf(paths), value };

      entries.set(key, next);

      return next;
    },
  };
};
