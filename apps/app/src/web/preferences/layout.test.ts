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

test('remembers whether each orchestrator shows its runs, and reads an older layout without them', async () => {
  const older = { state: { pinnedCollapsed: true }, version: 1 };
  const { saved, module } = await reload({ [KEY]: JSON.stringify(older) });

  module.setRunsOpen('TEST-460', false);
  module.setRunsOpen('chat-1', true);

  expect(JSON.parse(saved.get(KEY) ?? '').state).toMatchObject({
    pinnedCollapsed: true,
    openRuns: { 'TEST-460': false, 'chat-1': true },
  });
});
