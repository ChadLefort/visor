import { join } from 'node:path';

import * as z from 'zod/mini';

import { writeFileAtomic } from '@/server/files/write-atomic';

// Beside the profile, as the window's look is, since the launcher reads it before any backend runs.
const FILE = 'desktop-environment.json';

const SettingSchema = z.object({ keep: z.boolean() });

/**
 * Whether the Mac app starts its backend with the environment from the last launch, kept in the
 * Keychain: on until the owner turns it off. A file that's there but can't be read counts as off,
 * since the owner only ever writes one to say.
 */
export const readKeepEnvironment = async (root: string) => {
  const file = Bun.file(join(root, FILE));

  if (!(await file.exists())) return true;

  const saved = SettingSchema.safeParse(await file.json().catch(() => undefined));

  return saved.success && saved.data.keep;
};

/** Saves the switch, through a temporary file so a crash never leaves half of one. */
export const writeKeepEnvironment = (root: string, keep: boolean) =>
  writeFileAtomic(join(root, FILE), `${JSON.stringify({ keep })}\n`);
