import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { BACKUPS_DIRECTORY, FRESH_DIRECTORY, stamp, STASH, TRIAL } from './profile-layout';

export const backupsDirectory = (home: string) => join(home, BACKUPS_DIRECTORY);

export const freshDirectory = (home: string) => join(home, FRESH_DIRECTORY);

export const stashDirectory = (home: string, date: Date) =>
  join(freshDirectory(home), `${STASH}${stamp(date)}`);

export const trialDirectory = (home: string, date: Date) =>
  join(freshDirectory(home), `${TRIAL}${stamp(date)}`);

export const keptTrials = async (home: string) =>
  (await readdir(freshDirectory(home)).catch((): string[] => []))
    .filter((name) => name.startsWith(TRIAL))
    .sort();

export const currentStash = async (home: string) => {
  const names = await readdir(freshDirectory(home)).catch((): string[] => []);
  const name = names.filter((entry) => entry.startsWith(STASH)).sort()[0];

  return name ? join(freshDirectory(home), name) : undefined;
};
