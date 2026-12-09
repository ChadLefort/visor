/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { renderHook } from '@testing-library/react';
import { PanelLeft } from 'lucide-react';

import { available, useCommands } from './registry';
import type { Command } from './registry';

const command = (id: string, replaces?: string): Command => ({
  id,
  label: id,
  icon: PanelLeft,
  keys: 'app.sidebar',
  replaces,
  run: () => {},
});

const availableWith = (...lists: Command[][]) => {
  const mounted = lists.map((list) => renderHook(() => useCommands(list)));
  const ids = available().map(({ id }) => id);

  for (const hook of mounted) hook.unmount();

  return ids;
};

test('a command stands in for the one it replaces, whichever mounted first', () => {
  const sidebar = command('sidebar');
  const tree = command('file-tree', 'sidebar');

  expect(availableWith([sidebar], [tree])).toEqual(['file-tree']);
  expect(availableWith([tree], [sidebar])).toEqual(['file-tree']);
});

test('everything stays when nothing replaces it', () => {
  expect(availableWith([command('sidebar'), command('terminal')])).toEqual(['sidebar', 'terminal']);
});
