import { mkdirSync, readFileSync, renameSync, watch, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import * as z from 'zod/mini';

import type { ChatState, ChatStore } from './store';

const FILE = 'chat-window.json';

const ChoicesSchema = z.object({
  alerts: z.catch(z.boolean(), false),
  foldedGroups: z.catch(z.array(z.string()), []),
});

type Choices = Partial<Pick<ChatState, 'alerts' | 'foldedGroups'>>;

export const readChoices = (): Choices => {
  try {
    return z.parse(ChoicesSchema, JSON.parse(readFileSync(sharedStatePath(FILE), 'utf8')));
  } catch {
    return {};
  }
};

const saveChoices = (changed: Choices) => {
  const path = sharedStatePath(FILE);
  const written = `${path}.${process.pid}.new`;

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(written, JSON.stringify({ ...readChoices(), ...changed }));
  renameSync(written, path);
};

const followAlerts = (store: ChatStore) => {
  const folder = dirname(sharedStatePath(FILE));

  const follow = () => {
    const { alerts = store.getState().alerts } = readChoices();

    if (alerts !== store.getState().alerts) store.getState().setAlerts(alerts);
  };

  mkdirSync(folder, { recursive: true });

  const watcher = watch(folder, { persistent: false }, (_, name) => {
    if (!name || name === FILE) follow();
  });

  follow();

  return () => watcher.close();
};

export const keepChoices = (store: ChatStore, onTrouble: (error: unknown) => void) => {
  const attempt = <T>(work: () => T) => {
    try {
      return work();
    } catch (error) {
      onTrouble(error);
    }
  };

  const unfollow = attempt(() => followAlerts(store));

  const unsubscribe = store.subscribe(({ alerts, foldedGroups }, before) => {
    if (alerts !== before.alerts && alerts !== readChoices().alerts) {
      attempt(() => saveChoices({ alerts }));
    }

    if (foldedGroups !== before.foldedGroups) attempt(() => saveChoices({ foldedGroups }));
  });

  return () => {
    unsubscribe();
    unfollow?.();
  };
};
