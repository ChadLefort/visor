import { expect, test } from 'bun:test';

import { PanelLeft } from 'lucide-react';

import { withoutReplaced } from './registry';
import type { Command } from './registry';

const command = (id: string, replaces?: string): Command => ({
  id,
  label: id,
  icon: PanelLeft,
  keys: 'app.sidebar',
  replaces,
  run: () => {},
});

const ids = (commands: Command[]) => commands.map(({ id }) => id);

test('a command stands in for the one it replaces, whichever mounted first', () => {
  const sidebar = command('sidebar');
  const tree = command('file-tree', 'sidebar');

  expect(ids(withoutReplaced([sidebar, tree]))).toEqual(['file-tree']);
  expect(ids(withoutReplaced([tree, sidebar]))).toEqual(['file-tree']);
});

test('everything stays when nothing replaces it', () => {
  expect(ids(withoutReplaced([command('sidebar'), command('terminal')]))).toEqual([
    'sidebar',
    'terminal',
  ]);
});
