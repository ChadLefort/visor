import { afterEach, expect, test } from 'bun:test';

import { parseKeybindingsInput, saveKeybindings } from '~/server/keybindings/keybindings';
import { openTemporaryApplication } from '~/server/runtime/temporary-application.fixture';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const { app, close } = await openTemporaryApplication();

  cleanup.push(close);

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
