import { expect, test } from 'bun:test';

import { reloadWith } from '@visor/testing/memory-storage.fixture';

import type * as Store from './store';

const KEY = 'visor:preferences:app';

const reload = (entries: Record<string, string>) =>
  reloadWith(entries, (query): Promise<typeof Store> => import(`./store.ts${query}`));

test('keeps each conversation’s voice apart and leaves the other preferences alone', async () => {
  const { saved, module } = await reload({});

  module.choose('voices', 'CHAT-1', true);
  module.choose('voices', 'CHAT-2', false);
  module.choose('progress', 'todos', true);
  module.choose('closed', 'agents', true);

  expect(JSON.parse(saved.get(KEY) ?? '').state).toEqual({
    vim: false,
    notifications: false,
    voices: { 'CHAT-1': true, 'CHAT-2': false },
    progress: { todos: true },
    closed: { agents: true },
    pets: true,
  });
});
