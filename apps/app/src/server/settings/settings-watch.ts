import { type FSWatcher, watch } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { getLogger } from '@logtape/logtape';

const logger = getLogger(['visor', 'backend', 'settings']);

const failed = (what: string) => (error: unknown) => {
  logger.error(`Settings files could not be ${what}: {error}`, {
    error: error instanceof Error ? error.message : String(error),
  });
};

/**
 * Calls `changed` when config.json or local.json may have changed. It watches the profile folder
 * and the folder of the file config.json links to, since an editor or git usually replaces a file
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

  const follow = async () => {
    const config = join(root, names.config);
    const real = await realpath(config).catch(() => config);
    const folders = new Set([root, dirname(real)]);

    if (stopped) return;

    target = basename(real);

    for (const [folder, watcher] of watchers)
      if (!folders.has(folder)) {
        watcher.close();
        watchers.delete(folder);
      }

    for (const folder of folders) watchFolder(folder);
  };

  const watchFolder = (folder: string) => {
    if (watchers.has(folder)) return;

    watchers.set(
      folder,
      watch(folder, { persistent: false }, (_event, name) => {
        if (name && name !== names.config && name !== names.local && name !== target) return;

        void changed().then(follow).catch(failed('read again'));
      }),
    );
  };

  // The profile folder at once, so nothing changed there from here on is missed.
  watchFolder(root);
  void follow().catch(failed('watched'));

  return () => {
    stopped = true;

    for (const watcher of watchers.values()) watcher.close();

    watchers.clear();
  };
};
