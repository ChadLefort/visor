import { join } from 'node:path';

// Read by the Mac app too, whose bundle can't carry the backend's settings code or its packages.

export const CONFIG_FILE = 'config.json';
export const LOCAL_FILE = 'local.json';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readJson = (path: string): Promise<unknown> =>
  Bun.file(path)
    .json()
    .catch(() => undefined);

export const readMachineSettings = async (root: string): Promise<Record<string, unknown>> => {
  const local = await readJson(join(root, LOCAL_FILE));

  if (isObject(local)) return isObject(local.settings) ? local.settings : {};

  // Before the backend splits a v1 profile, machine settings still live in config.json.
  const old = await readJson(join(root, CONFIG_FILE));

  return isObject(old) && old.version === 1 && isObject(old.settings) ? old.settings : {};
};
