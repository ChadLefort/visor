import { afterEach, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { CLOSE_OTHER_TABS, CLOSE_TAB } from '@visor/editor/testing/tab-commands.ts';
import { definition, keyActions } from '@visor/shared/navigation/keybindings';
import type { Command } from '@visor/ui/commands/registry';
import { setKeybindings } from '@visor/ui/keys/keymap';
import type { KeyPress } from '@visor/ui/keys/keymap';
import { TextCursorInput } from 'lucide-react';

import { FOCUS_COMPOSER, SHOW_KEYS } from './command-ids';
import { leaderEntries } from './leader-entries';

afterEach(() => setKeybindings({}));

const press = (key: string): KeyPress => ({
  key,
  code: '',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  timeStamp: 0,
});

const command = (id: string, keys?: Command['keys'], leader?: Command['leader']): Command => ({
  id,
  label: id,
  leader,
  icon: TextCursorInput,
  ...(keys ? { keys } : {}),
  run: () => {},
});

test('which-key lists what can follow Space, only for shortcuts on offer right now', () => {
  const commands = [command('palette', 'app.palette'), command('sidebar', 'app.sidebar')];

  const keys = leaderEntries([press(' ')], commands, true).map(
    ({ key, label }) => `${key} ${label}`,
  );

  expect(keys).toEqual([
    ': Command palette, to switch chats',
    'o Command palette, to switch chats',
    'e Toggle sidebar',
  ]);
  expect(leaderEntries([press('x')], commands, true)).toEqual([]);
});

test('which-key follows changed keys, and i needs a message box', () => {
  setKeybindings({ 'leader.sidebar': ['Space b'] });

  const commands = [
    command('sidebar', 'app.sidebar'),
    command(FOCUS_COMPOSER, undefined, 'leader.composer'),
  ];

  expect(leaderEntries([press(' ')], commands, true).map(({ key }) => key)).toEqual(['b']);
  expect(leaderEntries([press('f')], commands, true)).toEqual([]);
});

test('Space ? offers the guide to every key once it is mounted', () => {
  const labels = (commands: Command[]) =>
    leaderEntries([press(' ')], commands, true).map(({ key, label }) => `${key} ${label}`);

  expect(labels([])).toEqual([]);
  expect(labels([command(SHOW_KEYS, undefined, 'leader.keys')])).toEqual(['? All keys']);
});

test('keys that share a start are one line, then each shows once that start is pressed', () => {
  const commands = [
    command(CLOSE_TAB, undefined, 'leader.close-tab'),
    command(CLOSE_OTHER_TABS, undefined, 'leader.close-other-tabs'),
  ];

  const after = (...keys: string[]) =>
    leaderEntries(keys.map(press), commands, true).map(({ key, label }) => `${key} ${label}`);

  expect(after(' ')).toEqual(['b Buffers']);
  expect(after(' ', 'b')).toEqual(['d Close tab', 'o Close other tabs']);
  expect(after(' ', 'b', 'd')).toEqual([]);
});

test('editor leaders stay unavailable without their command and keep their groups', () => {
  const commands = [
    command(CLOSE_TAB, undefined, 'leader.close-tab'),
    command(CLOSE_OTHER_TABS, undefined, 'leader.close-other-tabs'),
  ];

  expect(leaderEntries([press(' '), press('b')], [], true)).toEqual([]);
  expect(
    leaderEntries([press(' '), press('b')], commands, true).map(({ action }) => action),
  ).toEqual(['leader.close-tab', 'leader.close-other-tabs']);
});

test('every direct leader has a command registration', async () => {
  const registered = new Set<string>();

  for (const root of [
    fileURLToPath(new URL('..', import.meta.url)),
    fileURLToPath(new URL('../../../../../packages/editor/src', import.meta.url)),
  ]) {
    for await (const file of new Bun.Glob('**/*.{ts,tsx}').scan(root)) {
      if (/\.(test|fixture)\./.test(file)) continue;

      const source = await Bun.file(`${root}/${file}`).text();

      for (const match of source.matchAll(/leader: '(leader\.[^']+)'/g)) registered.add(match[1]);
    }
  }

  const direct = keyActions().filter(
    (action) =>
      definition(action).group === 'leader' &&
      !definition(action).runs &&
      action !== 'leader.back' &&
      action !== 'leader.forward',
  );

  expect(direct.filter((action) => !registered.has(action))).toEqual([]);
  expect([...registered].filter((action) => !direct.includes(action as never))).toEqual([]);
});
