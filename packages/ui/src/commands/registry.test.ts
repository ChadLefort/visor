/** @vitest-environment happy-dom */
import { expect, mock, test } from 'bun:test';

import { renderHook } from '@testing-library/react';
import { PanelLeft } from 'lucide-react';

import { VIM_ATTRIBUTE } from '../vim/dom';
import { available, hasShortcut, runShortcut, useCommands } from './registry';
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

const paneCommands = (run: () => void): Command[] => [
  { ...command('split'), keys: 'panes.split-right', early: true, underDialogs: false, run },
  { ...command('close'), keys: 'panes.close', early: true, underDialogs: false, run },
  { ...command('files'), keys: 'app.replace-code', run },
];

test('off a Mac a shell keeps its Ctrl keys, and only a pane’s with Shift or Alt still work', () => {
  const { unmount } = renderHook(() => useCommands(paneCommands(() => {})));

  const ctrl = (key: string, held = {}) =>
    new KeyboardEvent('keydown', { key, ctrlKey: true, ...held });

  expect(hasShortcut(ctrl('\\'))).toBe(true);
  expect(hasShortcut(ctrl('\\'), true)).toBe(false);
  expect(hasShortcut(ctrl('D', { shiftKey: true }), true)).toBe(true);
  expect(hasShortcut(ctrl('H', { shiftKey: true }))).toBe(true);
  expect(hasShortcut(ctrl('H', { shiftKey: true }), true)).toBe(false);
  unmount();
});

test('a pane’s keys do nothing in a dialog, also one that leaves the page usable', () => {
  const run = mock(() => {});
  const { unmount } = renderHook(() => useCommands(paneCommands(run)));
  const dialog = document.createElement('div');
  const page = document.createElement('div');

  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute(VIM_ATTRIBUTE.window, '');
  document.body.append(dialog, page);

  for (const target of [dialog, page]) {
    target.addEventListener('keydown', (event) => runShortcut(event));
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'D', ctrlKey: true, shiftKey: true }));
    expect(run).toHaveBeenCalledTimes(target === dialog ? 0 : 1);
  }

  dialog.remove();
  page.remove();
  unmount();
});

test('everything stays when nothing replaces it', () => {
  expect(availableWith([command('sidebar'), command('terminal')])).toEqual(['sidebar', 'terminal']);
});
