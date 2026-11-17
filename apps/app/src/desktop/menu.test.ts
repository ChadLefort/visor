import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { desktopMenu, menuAction, menuInstance, MenuKeysSchema, MenuViewsSchema } from './menu';

const INSTANCES = [
  { name: 'MacBook', url: 'https://mac.test' },
  { name: 'Tower', url: 'https://tower.test' },
];

const submenu = (label: string, instances = INSTANCES) =>
  desktopMenu(instances).find((item) => 'label' in item && item.label === label);

// Every item in a menu and the menus under it.
const itemsIn = (entry: unknown): object[] => {
  if (Array.isArray(entry)) return entry.flatMap(itemsIn);

  if (!entry || typeof entry !== 'object') return [];

  return [entry, ...itemsIn('submenu' in entry ? entry.submenu : [])];
};

const labelled = (menu: unknown, label: string) =>
  itemsIn(menu).find((item) => 'label' in item && item.label === label);

test('pages get ⌘1 to ⌘9 and instances ⌥⌘, after Back and Forward, without the retired Board', () => {
  const go = submenu('Go');
  const items = go && 'submenu' in go ? (go.submenu ?? []) : [];
  const labelled = items.filter((item) => 'label' in item);

  expect(labelled.map((item) => 'label' in item && item.label)).toEqual([
    'Back',
    'Forward',
    'Chat',
    'Projects',
    'Development',
    'To-dos',
    'Calendar',
    'Code',
    'GitHub',
    'Jira',
    'Bot',
    'Servers',
    'Usage',
    'MacBook',
    'Tower',
  ]);
  expect(labelled.at(2)).toMatchObject({ action: 'go:/chat', accelerator: 'Command+1' });
  expect(labelled.at(-1)).toMatchObject({ action: 'instance:1', accelerator: 'Option+Command+2' });
});

test('one instance lists no switcher, and the page’s own shortcuts stay with the page', () => {
  const view = JSON.stringify(submenu('View'));

  expect(JSON.stringify(submenu('Go', INSTANCES.slice(0, 1)))).not.toContain('instance:');
  expect(view).toContain('"action":"command:terminal"}');
  expect(view).not.toMatch(/command:[a-z]+","accelerator/);
});

test('only known pages, commands and instances come back from a click', () => {
  expect(menuAction('go:/board')).toEqual({ go: '/board' });
  expect(menuAction('go:/todos')).toEqual({ go: '/todos' });
  expect(menuAction('go:/calendar')).toEqual({ go: '/calendar' });
  expect(menuAction('go:/settings')).toEqual({ go: '/settings' });
  expect(menuAction('command:terminal')).toEqual({ command: 'terminal' });
  expect(menuAction('go:https://elsewhere.test')).toBeUndefined();
  expect(menuAction('command:anything')).toBeUndefined();
  expect(menuAction('visor-quit')).toBeUndefined();
  expect(menuAction('visor-close')).toBeUndefined();
  expect(menuInstance('instance:1', INSTANCES)?.name).toBe('Tower');
  expect(menuInstance('instance:7', INSTANCES)).toBeUndefined();
});

test('File has Close Window on ⌘W, which the host handles by hiding the window', () => {
  expect(labelled(submenu('File'), 'Close Window')).toEqual({
    label: 'Close Window',
    action: 'visor-close',
    accelerator: 'w',
  });
});

test('the Visor menu restarts or stops the shared backend, which the host confirms first', () => {
  const visor = submenu('Visor');

  expect(labelled(visor, 'Restart Backend…')).toEqual({
    label: 'Restart Backend…',
    action: 'visor-restart-backend',
  });
  expect(labelled(visor, 'Stop Backend…')).toEqual({
    label: 'Stop Backend…',
    action: 'visor-stop-backend',
  });
  expect(menuAction('visor-restart-backend')).toBeUndefined();
});

test("the owner's keys replace the menus' shortcuts, and an empty one turns a shortcut off", () => {
  const keys = { 'mac.new-chat': 'Mod+Shift+n', 'mac.go-chat': '' };
  const menu = desktopMenu(INSTANCES, keys);

  expect(z.validate(MenuKeysSchema, keys)).toBe(true);
  expect(labelled(menu, 'New Chat')).toEqual({
    label: 'New Chat',
    action: 'go:/chat',
    accelerator: 'Shift+Command+n',
  });
  // Turned off, so it has no shortcut at all.
  expect(labelled(menu, 'Chat')).toEqual({ label: 'Chat', action: 'go:/chat' });
  expect(labelled(menu, 'Settings…')).toEqual({
    label: 'Settings…',
    action: 'go:/settings',
    accelerator: 'Command+,',
  });
  // Menus take a held key, and only the items the keymap covers.
  expect(z.validate(MenuKeysSchema, { 'mac.new-chat': 'n' })).toBe(false);
  expect(z.validate(MenuKeysSchema, { 'app.palette': 'Mod+p' })).toBe(false);
});

test('the Go menu lists only the views the page offers, with their keys', () => {
  const go = desktopMenu(INSTANCES, {}, ['chat', 'conversation', 'calendar']).find(
    (item) => 'label' in item && item.label === 'Go',
  );

  const items = go && 'submenu' in go ? (go.submenu ?? []) : [];
  const pages = items.filter((item) => 'action' in item && item.action?.startsWith('go:'));

  expect(pages).toEqual([
    { label: 'Chat', action: 'go:/chat', accelerator: 'Command+1' },
    { label: 'Development', action: 'go:/development', accelerator: 'Command+3' },
    { label: 'Calendar', action: 'go:/calendar' },
  ]);
  expect(z.validate(MenuViewsSchema, ['chat', 'calendar'])).toBe(true);
  expect(z.validate(MenuViewsSchema, ['chat', 'elsewhere'])).toBe(false);
});
