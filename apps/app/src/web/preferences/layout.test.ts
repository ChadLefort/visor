import { expect, test } from 'bun:test';

import { reloadWith } from '@visor/testing/memory-storage.fixture';

import type * as Store from './layout';

const KEY = 'visor:layout:preferences';

const reload = (entries: Record<string, string>) =>
  reloadWith(entries, (query): Promise<typeof Store> => import(`./layout.ts${query}`));

test('keeps one change without touching the rest', async () => {
  const { saved, module } = await reload({});

  module.setFold('pinnedCollapsed', true);
  module.setProjectFolded('/repo', true);
  module.setProjectFolded('/other', true);
  module.setProjectFolded('/other', false);

  expect(JSON.parse(saved.get(KEY) ?? '').state).toMatchObject({
    pinnedCollapsed: true,
    chatsCollapsed: false,
    foldedProjects: { '/repo': true },
  });
});
