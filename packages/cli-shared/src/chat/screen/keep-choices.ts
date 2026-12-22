import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import * as z from 'zod/mini';

import type { ChatStore } from './store';

const FILE = 'chat-window.json';

const ChoicesSchema = z.object({
  alerts: z.catch(z.boolean(), false),
  foldedGroups: z.catch(z.array(z.string()), []),
});

export const readChoices = () => {
  try {
    return z.parse(ChoicesSchema, JSON.parse(readFileSync(sharedStatePath(FILE), 'utf8')));
  } catch {
    return {};
  }
};

export const keepChoices = (store: ChatStore, onTrouble: (error: unknown) => void) =>
  store.subscribe(({ alerts, foldedGroups }, before) => {
    if (alerts === before.alerts && foldedGroups === before.foldedGroups) return;

    const path = sharedStatePath(FILE);

    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, JSON.stringify({ alerts, foldedGroups }));
    } catch (error) {
      onTrouble(error);
    }
  });
