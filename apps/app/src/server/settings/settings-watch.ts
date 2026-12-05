import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'backend', 'settings']);

// oxlint-disable-next-line visor/comments
/**
 * Calls `changed` when config.json or local.json may have changed. It watches the profile directory
 * and the directory of the file config.json links to, since an editor or git usually replaces a file
 * rather than writing into it, and follows the link when it's pointed somewhere else. Returns what
 * stops watching.
 */
export const watchSettingsFiles = (
  root: string,
  names: { config: string; local: string },
  changed: () => Promise<void>,
) => {
  const watchers = new Map<string, FSWatcher>();
  let target = names.config;
  let stopped = false;

  const failed = (what: string) => (error: unknown) => {
    if (stopped) return;

    logger.error(`Settings files could not be ${what}: {error}`, {
      error: error instanceof Error ? error.message : String(error),
    });
  };

  const follow = async () => {
    const config = join(root, names.config);
    const real = await realpath(config).catch(() => config);
    const directories = new Set([root, dirname(real)]);

    if (stopped) return;

    target = basename(real);

    for (const [directory, watcher] of watchers) {
      if (!directories.has(directory)) {
        watcher.close();
        watchers.delete(directory);
      }
    }

    for (const directory of directories) watchDirectory(directory);
  };

  const watchDirectory = (directory: string) => {
    if (watchers.has(directory)) return;

    watchers.set(
      directory,
      watch(directory, { persistent: false }, (_event, name) => {
        if (name && name !== names.config && name !== names.local && name !== target) return;

        void changed().then(follow).catch(failed('read again'));
      }),
    );
  };

  watchDirectory(root);
  void follow().catch(failed('watched'));

  return () => {
    stopped = true;

    for (const watcher of watchers.values()) watcher.close();

    watchers.clear();
  };
};
