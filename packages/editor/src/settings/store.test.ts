import { expect, test } from 'bun:test';

import { reloadWith } from '@visor/testing/memory-storage.fixture';

import type * as Store from './store';

const KEY = 'visor:editor:settings';

const copilotWith = async (stored?: object) => {
  const { module } = await reloadWith(
    stored ? { [KEY]: JSON.stringify({ state: stored, version: 1 }) } : {},
    (query): Promise<typeof Store> => import(`./store.ts${query}`),
  );

  return module.editorSettings.getState().copilot;
};

test('Copilot suggestions start on, and a device keeps the choice it already made', async () => {
  expect(await copilotWith()).toBe(true);
  // Saved before the choice was offered in Settings, with other settings beside it.
  expect(await copilotWith({ wordWrap: true })).toBe(true);
  expect(await copilotWith({ copilot: true })).toBe(true);
  expect(await copilotWith({ copilot: false })).toBe(false);
});
