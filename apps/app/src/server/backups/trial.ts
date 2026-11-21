import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { stamp } from '../files/entries';

/** Where a fresh-user trial sets things aside, and keeps what it made. */
export const freshFolder = (home: string) => join(home, '.visor-fresh-user');

const STASH = 'stash-';

export const stashName = (date: Date) => `${STASH}${stamp(date)}`;

/** The fresh-user trial set aside now, if there is one. */
export const currentStash = async (home: string) => {
  const names = await readdir(freshFolder(home)).catch((): string[] => []);
  const name = names.filter((entry) => entry.startsWith(STASH)).sort()[0];

  return name ? join(freshFolder(home), name) : undefined;
};
