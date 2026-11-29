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

  return isObject(local) && isObject(local.settings) ? local.settings : {};
};
