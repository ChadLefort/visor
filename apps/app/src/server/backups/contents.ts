import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { contains } from '@visor/shared/paths.node';
import { checkInside } from '@visor/shared/profile-files.node';
import { PI_AGENT, VISOR_PROFILE } from '@visor/shared/profile-layout';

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

/** Pi's folder lives outside home, where nothing here may reach, so backups leave it out. */
export const piLeftOut = ({ home, agent }: BackupSources) =>
  agent === home || !contains(home, agent);

export const piLeftOutNote = ({ agent }: BackupSources) =>
  `Pi's folder, ${agent}, is outside your home, so it was left out.`;

export const backupParts = (sources: BackupSources): BackupPart[] => {
  const profile = join(sources.home, VISOR_PROFILE);

  checkInside(sources.home, profile);

  return [
    { live: profile, at: VISOR_PROFILE, holds: (entry) => !PROFILE_SKIPS(entry) },
    ...(piLeftOut(sources)
      ? []
      : [{ live: sources.agent, at: PI_AGENT, holds: (entry: string) => PI_ENTRIES.has(entry) }]),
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

/** The bytes a copy of each part's entries from `folderOf(part)` would take. */
export const copySize = async (parts: BackupPart[], folderOf: (part: BackupPart) => string) => {
  let total = 0;

  for (const part of parts)
    for (const entry of await entriesOf(folderOf(part), part))
      total += await sizeOf(join(folderOf(part), entry));

  return total;
};
