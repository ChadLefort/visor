import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { writeJsonFile } from '@visor/cli-shared/json-file';
import * as z from 'zod/mini';

const FILE = 'pages.json';

const PagesSchema = z.object({ listHidden: z.boolean() });

export const readListHidden = () => {
  try {
    return z.parse(PagesSchema, JSON.parse(readFileSync(sharedStatePath(FILE), 'utf8'))).listHidden;
  } catch {
    return false;
  }
};

export const keepListHidden = (listHidden: boolean) => {
  const path = sharedStatePath(FILE);

  mkdirSync(dirname(path), { recursive: true });
  writeJsonFile(path, { listHidden });
};
