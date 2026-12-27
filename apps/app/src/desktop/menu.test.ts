import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import {
  desktopMenu,
  menuAction,
  menuHelp,
  menuInstance,
  MenuKeysSchema,
  MenuViewsSchema,
} from './menu';

const INSTANCES = [
  { name: 'MacBook', url: 'https://mac.test' },
  { name: 'Tower', url: 'https://tower.test' },
];

const submenu = (label: string, instances = INSTANCES) =>
  desktopMenu(instances, {}, undefined, 'darwin').find(
    (item) => 'label' in item && item.label === label,
  );

const itemsIn = (entry: unknown): object[] => {
  if (Array.isArray(entry)) return entry.flatMap(itemsIn);

  if (!entry || typeof entry !== 'object') return [];

  return [entry, ...itemsIn('submenu' in entry ? entry.submenu : [])];
};

const labelled = (menu: unknown, label: string) =>
  itemsIn(menu).find((item) => 'label' in item && item.label === label);

test('pages leave ⌘1 to ⌘9 to the tabs, and instances get ⌥⌘, after Back and Forward', () => {
  const go = submenu('Go');
  const items = go && 'submenu' in go ? (go.submenu ?? []) : [];
  const labelled = items.filter((item) => 'label' in item);

  expect(labelled.map((item) => 'label' in item && item.label)).toEqual([
    'Back',
    'Forward',
    'Chat',
    'Work',
    'Todos',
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
  expect(labelled.at(2)).toEqual({ label: 'Chat', action: 'go:/chat' });
  expect(labelled.at(-1)).toMatchObject({ action: 'instance:1', accelerator: 'Option+Command+2' });
});

test('one instance lists no switcher, and the page’s own shortcuts stay with the page', () => {
  const view = JSON.stringify(submenu('View'));

  expect(JSON.stringify(submenu('Go', INSTANCES.slice(0, 1)))).not.toContain('instance:');
  expect(view).toContain('"action":"command:terminal"}');
  expect(view).not.toMatch(/command:[a-z]+","accelerator/);
});

test('only known pages, commands and instances come back from a click', () => {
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

test('Help opens the docs', () => {
  expect(labelled(submenu('Help'), 'Documentation')).toEqual({
    label: 'Documentation',
    action: 'help:docs',
  });
  expect(menuHelp('help:docs')).toBe('https://visor.chadlefort.com/docs/');
  expect(menuHelp('help:elsewhere')).toBeUndefined();
});

test('File has Close Window on ⌘W, which the host handles by hiding the window', () => {
  expect(labelled(submenu('File'), 'Close Window')).toEqual({
    label: 'Close Window',
    action: 'visor-close',
    accelerator: 'w',
  });
});

test('the app menu carries the name macOS shows, and Linux keeps Visor', () => {
  const [linux] = desktopMenu(INSTANCES, {}, undefined, 'linux');

  expect(labelled(submenu('Visor Web'), 'Quit Visor Web')).toBeDefined();
  expect(linux).toMatchObject({ label: 'Visor' });
  expect(labelled(linux, 'Quit Visor')).toBeDefined();
});

test('the app menu restarts or stops the shared backend, which the host confirms first', () => {
  const visor = submenu('Visor Web');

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
  const keys = { 'mac.new-chat': '', 'mac.go-chat': 'Mod+Shift+n' };
  const menu = desktopMenu(INSTANCES, keys);

  expect(z.validate(MenuKeysSchema, keys)).toBe(true);
  expect(labelled(menu, 'New Chat')).toEqual({ label: 'New Chat', action: 'go:/chat' });
  expect(labelled(menu, 'Chat')).toEqual({
    label: 'Chat',
    action: 'go:/chat',
    accelerator: 'Shift+Command+n',
  });
  expect(labelled(menu, 'Settings…')).toEqual({
    label: 'Settings…',
    action: 'go:/settings',
    accelerator: 'Command+,',
  });
  expect(z.validate(MenuKeysSchema, { 'mac.new-chat': 'n' })).toBe(false);
  expect(z.validate(MenuKeysSchema, { 'app.palette': 'Mod+p' })).toBe(false);
});

test('the Go menu lists only the views the page offers, with their keys', () => {
  const go = desktopMenu(INSTANCES, { 'mac.go-work': 'Mod+Alt+w' }, [
    'chat',
    'work',
    'calendar',
  ]).find((item) => 'label' in item && item.label === 'Go');

  const items = go && 'submenu' in go ? (go.submenu ?? []) : [];
  const pages = items.filter((item) => 'action' in item && item.action?.startsWith('go:'));

  expect(pages).toEqual([
    { label: 'Chat', action: 'go:/chat' },
    { label: 'Work', action: 'go:/work', accelerator: 'Option+Command+w' },
    { label: 'Calendar', action: 'go:/calendar' },
  ]);
  expect(z.validate(MenuViewsSchema, ['chat', 'calendar'])).toBe(true);
  expect(z.validate(MenuViewsSchema, ['chat', 'elsewhere'])).toBe(false);
});
