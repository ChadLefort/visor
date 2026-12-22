import { mkdirSync, readFileSync, renameSync, watch, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import * as z from 'zod/mini';

import { sidebarFits } from './layout';
import type { ChatState, ChatStore } from './store';

const FILE = 'chat-window.json';

const ChoicesSchema = z.object({
  alerts: z.catch(z.boolean(), false),
  foldedGroups: z.catch(z.array(z.string()), []),
  sidebar: z.catch(z.optional(z.literal(false)), undefined),
});

type Choices = Partial<z.infer<typeof ChoicesSchema>>;

export const readChoices = (): Choices => {
  try {
    return z.parse(ChoicesSchema, JSON.parse(readFileSync(sharedStatePath(FILE), 'utf8')));
  } catch {
    return {};
  }
};

type Folded = ChatState['foldedGroups'];

const withFolds = (saved: Folded, before: Folded, now: Folded) => [
  ...saved.filter((id) => now.includes(id) || !before.includes(id)),
  ...now.filter((id) => !before.includes(id) && !saved.includes(id)),
];

const saveChoices = (change: (saved: Choices) => Choices) => {
  const path = sharedStatePath(FILE);
  const written = `${path}.${process.pid}.new`;
  const saved = readChoices();

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(written, JSON.stringify({ ...saved, ...change(saved) }));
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

  const unsubscribe = store.subscribe(({ alerts, foldedGroups, sidebar, size }, before) => {
    if (alerts !== before.alerts && alerts !== readChoices().alerts) {
      attempt(() => saveChoices(() => ({ alerts })));
    }

    if (foldedGroups !== before.foldedGroups) {
      attempt(() =>
        saveChoices(({ foldedGroups: saved = [] }) => ({
          foldedGroups: withFolds(saved, before.foldedGroups, foldedGroups),
        })),
      );
    }

    if (sidebar !== before.sidebar && sidebarFits(size)) {
      attempt(() => saveChoices(() => ({ sidebar: sidebar === false ? false : undefined })));
    }
  });

  return () => {
    unsubscribe();
    unfollow?.();
  };
};
