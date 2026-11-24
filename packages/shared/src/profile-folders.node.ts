import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { BACKUPS_FOLDER, FRESH_FOLDER, stamp, STASH, TRIAL } from './profile-layout';

export const backupsFolder = (home: string) => join(home, BACKUPS_FOLDER);

export const freshFolder = (home: string) => join(home, FRESH_FOLDER);

export const stashFolder = (home: string, date: Date) =>
  join(freshFolder(home), `${STASH}${stamp(date)}`);

export const trialFolder = (home: string, date: Date) =>
  join(freshFolder(home), `${TRIAL}${stamp(date)}`);

export const keptTrials = async (home: string) =>
  (await readdir(freshFolder(home)).catch((): string[] => []))
    .filter((name) => name.startsWith(TRIAL))
    .sort();

export const currentStash = async (home: string) => {
  const names = await readdir(freshFolder(home)).catch((): string[] => []);
  const name = names.filter((entry) => entry.startsWith(STASH)).sort()[0];

  return name ? join(freshFolder(home), name) : undefined;
};
