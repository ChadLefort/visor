import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { checkInside, PI_AGENT, VISOR_PROFILE } from './folders';

/** Where a backup's two parts live now: Visor's profile, and Pi's agent folder. */
export type BackupSources = { home: string; agent: string };

/** One part of a backup: where it lives, where a backup keeps it, and which entries it holds. */
export type BackupPart = { live: string; at: string; holds: (entry: string) => boolean };

/** From Pi's folder only what Visor reads; its sessions, packages and caches stay out. */
const PI_ENTRIES = new Set([
  'auth.json',
  'models.json',
  'models-store.json',
  'settings.json',
  'mcp.json',
  'agents',
  'prompts',
]);

// The log, locks and sockets belong to the running backend, not to what it knows.
const PROFILE_SKIPS = (entry: string) =>
  entry === 'backend.log' ||
  entry.startsWith('backend.log.') ||
  entry.endsWith('.lock') ||
  entry === 'runtime';

/** Both parts, refusing a Pi folder outside home. */
export const backupParts = ({ home, agent }: BackupSources): BackupPart[] => {
  checkInside(home, agent);

  return [
    { live: join(home, VISOR_PROFILE), at: VISOR_PROFILE, holds: (entry) => !PROFILE_SKIPS(entry) },
    { live: agent, at: PI_AGENT, holds: (entry) => PI_ENTRIES.has(entry) },
  ];
};

/** The entries of `folder` a part holds, by name; none when it isn't there. */
export const entriesOf = async (folder: string, part: BackupPart) =>
  (await readdir(folder).catch((): string[] => [])).filter(part.holds).sort();

/** Bytes under `path`, links counted as themselves. */
export const sizeOf = async (path: string): Promise<number> => {
  const info = await lstat(path);

  if (!info.isDirectory()) return info.size;

  const sizes = await Promise.all((await readdir(path)).map((entry) => sizeOf(join(path, entry))));

  return info.size + sizes.reduce((total, next) => total + next, 0);
};

/** About how many bytes a backup made now would copy. */
export const backupEstimate = async (sources: BackupSources) => {
  let total = 0;

  for (const part of backupParts(sources))
    for (const entry of await entriesOf(part.live, part))
      total += await sizeOf(join(part.live, entry));

  return total;
};
