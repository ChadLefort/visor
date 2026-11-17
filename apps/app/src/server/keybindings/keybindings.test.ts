import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { defineDoc, MemoryStorage } from '@earendil-works/pi-durable';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import {
  knownKeybindings,
  parseKeybindingsInput,
  saveKeybindings,
} from '@/server/keybindings/keybindings';
import { createFixtureModels, openFixtureApplication } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-keys-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return app;
};

test('changed keys reach every device through the dashboard, defaults left out', async () => {
  const app = await openApp();

  expect((await app.dashboard()).keybindings).toEqual({});
  expect(
    await saveKeybindings(app.context, {
      bindings: { 'nav.down': ['n'], 'app.palette': ['Mod+p'], 'app.terminal': [] },
    }),
  ).toEqual({ 'nav.down': ['n'], 'app.terminal': [] });
  expect((await app.dashboard()).keybindings).toEqual({ 'nav.down': ['n'], 'app.terminal': [] });

  // Saving replaces the changes, so resetting one leaves the rest.
  await saveKeybindings(app.context, { bindings: { 'app.terminal': [] } });
  expect((await app.dashboard()).keybindings).toEqual({ 'app.terminal': [] });
});

test('keys an action can’t take are refused, and nothing changes', async () => {
  const app = await openApp();

  await saveKeybindings(app.context, { bindings: { 'nav.down': ['n'] } });
  expect(() => parseKeybindingsInput({ bindings: { 'app.palette': ['p'] } })).toThrow(
    'Provide keys',
  );
  expect(() => parseKeybindingsInput({ bindings: { 'app.gone': ['Mod+p'] } })).toThrow(
    'Provide keys',
  );
  expect(() => parseKeybindingsInput({})).toThrow('Provide keys');
  expect((await app.dashboard()).keybindings).toEqual({ 'nav.down': ['n'] });
});

test('Vim mappings save with the keys, and resetting one leaves the other', async () => {
  const app = await openApp();
  const vimMappings = [{ mode: 'insert' as const, from: 'jk', to: '<Esc>' }];

  await saveKeybindings(app.context, { bindings: { 'nav.down': ['n'], vimMappings } });
  expect((await app.dashboard()).keybindings).toEqual({ 'nav.down': ['n'], vimMappings });

  await saveKeybindings(app.context, { bindings: { vimMappings } });
  expect((await app.dashboard()).keybindings).toEqual({ vimMappings });

  expect(() => parseKeybindingsInput({ bindings: { vimMappings: 'jk' } })).toThrow();
  expect((await app.dashboard()).keybindings).toEqual({ vimMappings });
});

// The keys document as a build with the Board saved it, with Go to Board's keys among the rest.
const SavedKeysDoc = defineDoc<{ bindings: Record<string, string[]> }>({
  kind: 'durable.keybindings',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ bindings: {} }),
});

test('keys saved for the removed Board, here or by a linked instance, leave the rest working', async () => {
  const app = await openApp();
  const saved = { 'mac.go-board': ['Mod+Shift+4'], 'nav.down': ['n'] };

  await app.root.commit(async (tx) => {
    (await tx.doc(SavedKeysDoc, app.root.id)).bindings = saved;
  }, BACKGROUND_CONTEXT);
  expect((await app.dashboard()).keybindings).toEqual({ 'nav.down': ['n'] });

  // A linked instance still on a build with the Board sends its keys as they were.
  expect(() => parseKeybindingsInput({ bindings: saved })).toThrow('Provide keys');
  await saveKeybindings(
    app.context,
    parseKeybindingsInput({ bindings: knownKeybindings({ ...saved, 'nav.up': ['e'] }) }),
  );
  expect((await app.dashboard()).keybindings).toEqual({ 'nav.down': ['n'], 'nav.up': ['e'] });
});
