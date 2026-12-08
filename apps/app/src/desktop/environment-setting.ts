import { join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import * as z from 'zod/mini';

// Beside the profile, as the window's look is, since the launcher reads it before any backend runs.
const FILE = 'desktop-environment.json';

const SettingSchema = z.object({ keep: z.boolean() });

export const readKeepEnvironment = async (root: string) => {
  const file = Bun.file(join(root, FILE));

  if (!(await file.exists())) return true;

  const saved = SettingSchema.safeParse(await file.json().catch(() => undefined));

  return saved.success && saved.data.keep;
};

export const writeKeepEnvironment = (root: string, keep: boolean) =>
  writeFileAtomic(join(root, FILE), `${JSON.stringify({ keep })}\n`);
