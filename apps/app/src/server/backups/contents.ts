import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { contains } from '@visor/shared/profile/paths.node';
import { checkInside } from '@visor/shared/profile/profile-files.node';
import { PI_AGENT, VISOR_PROFILE } from '@visor/shared/profile/profile-layout';

export type BackupSources = { home: string; agent: string };

export type BackupPart = {
  live: string;
  at: string;
  holds: (entry: string) => boolean;
  skipIn?: (entry: string) => ReadonlySet<string> | undefined;
};

const CHAT_SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set(['node_modules']);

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
  /\.lock(?:-journal)?$/.test(entry) ||
  entry === 'runtime';

export const piLeftOut = ({ home, agent }: BackupSources) =>
  agent === home || !contains(home, agent);

export const piLeftOutNote = ({ agent }: BackupSources) =>
  `Pi's directory, ${agent}, is outside your home, so it was left out.`;

export const backupParts = (sources: BackupSources): BackupPart[] => {
  const profile = join(sources.home, VISOR_PROFILE);

  checkInside(sources.home, profile);

  return [
    {
      live: profile,
      at: VISOR_PROFILE,
      holds: (entry) => !PROFILE_SKIPS(entry),
      skipIn: (entry) => (entry === 'chats' ? CHAT_SKIPPED_DIRECTORIES : undefined),
    },
    ...(piLeftOut(sources)
      ? []
      : [{ live: sources.agent, at: PI_AGENT, holds: (entry: string) => PI_ENTRIES.has(entry) }]),
  ];
};

export const entriesOf = async (directory: string, part: BackupPart) =>
  (await readdir(directory).catch((): string[] => [])).filter(part.holds).sort();

export const sizeOf = async (path: string, skip?: ReadonlySet<string>): Promise<number> => {
  const info = await lstat(path);

  if (!info.isDirectory()) return info.size;

  const entries = await readdir(path, { withFileTypes: true });

  const included = skip
    ? entries.filter((entry) => !(entry.isDirectory() && skip.has(entry.name)))
    : entries;

  const sizes = await Promise.all(included.map((entry) => sizeOf(join(path, entry.name), skip)));

  return info.size + sizes.reduce((total, next) => total + next, 0);
};

export const copySize = async (parts: BackupPart[], directoryOf: (part: BackupPart) => string) => {
  let total = 0;

  for (const part of parts) {
    for (const entry of await entriesOf(directoryOf(part), part)) {
      total += await sizeOf(join(directoryOf(part), entry), part.skipIn?.(entry));
    }
  }

  return total;
};
