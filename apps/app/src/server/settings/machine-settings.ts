import { join } from 'node:path';

import * as z from 'zod/mini';

// Read by the Mac app too, whose bundle can't carry the backend's settings code or its packages.

export const CONFIG_FILE = 'config.json';
export const LOCAL_FILE = 'local.json';

const LocalSettingsSchema = z.catch(
  z.object({ settings: z.record(z.string(), z.unknown()) }),
  () => ({ settings: {} }),
);

const readJson = (path: string): Promise<unknown> =>
  Bun.file(path)
    .json()
    .catch(() => undefined);

export const readMachineSettings = async (root: string): Promise<Record<string, unknown>> =>
  z.parse(LocalSettingsSchema, await readJson(join(root, LOCAL_FILE))).settings;
