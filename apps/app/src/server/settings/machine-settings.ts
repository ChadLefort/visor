import { join } from 'node:path';

// Read by the Mac app too, whose bundle can't carry the backend's settings code or its packages.

export const LOCAL_FILE = 'local.json';

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readJson = (path: string): Promise<unknown> =>
  Bun.file(path)
    .json()
    .catch(() => undefined);

/**
 * This machine's settings for a reader that can't wait for the backend, like the Mac app as its
 * window opens. Before the backend first splits a profile's settings, they're still in the old
 * config.json. Whatever doesn't read is none, and each field is the caller's to check.
 */
export const readMachineSettings = async (root: string): Promise<Record<string, unknown>> => {
  const local = await readJson(join(root, LOCAL_FILE));

  if (isObject(local)) return isObject(local.settings) ? local.settings : {};

  const old = await readJson(join(root, 'config.json'));

  return isObject(old) && old.version === 1 && isObject(old.settings) ? old.settings : {};
};
