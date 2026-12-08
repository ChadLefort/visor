import { join } from 'node:path';

import * as z from 'zod/mini';

// Read by the Mac app too, whose bundle can't carry the backend's settings code or its packages.

export const CONFIG_FILE = 'config.json';
export const LOCAL_FILE = 'local.json';

export const LocalFileSchema = z.object({
  version: z.literal(1),
  settings: z.record(z.string(), z.unknown()),
});

const readJson = (path: string): Promise<unknown> =>
  Bun.file(path)
    .json()
    .catch(() => undefined);

export const readMachineSettings = async (root: string): Promise<Record<string, unknown>> =>
  z.safeParse(LocalFileSchema, await readJson(join(root, LOCAL_FILE))).data?.settings ?? {};
