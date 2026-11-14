import { expect, test } from 'bun:test';

import {
  bindingProblem,
  clashes,
  definition,
  formatSequence,
  keyActions,
  keyLabelOf,
  keysOf,
  menuAccelerator,
  parseKeybindings,
  parseSequence,
} from './keybindings';

test('keys read back as written, and malformed ones are refused', () => {
  for (const key of [
    'Mod+p',
    'Ctrl+`',
    'G',
    'g g',
    'Space g h p',
    'Mod+Shift+n',
    'Alt+Enter',
    'Space',
    'Mod+Plus',
  ])
    expect(formatSequence(parseSequence(key) ?? [])).toBe(key);

  // A held letter is lowercase with Shift spelled out; a plain one carries Shift in itself.
  expect(parseSequence('Mod+P')).toBeUndefined();
  expect(parseSequence('Shift+g')).toBeUndefined();
  expect(parseSequence('Hyper+p')).toBeUndefined();
  expect(parseSequence('Mod+Mod+p')).toBeUndefined();
  expect(parseSequence('g g g g g')).toBeUndefined();
  expect(parseSequence('Mod+Nope')).toBeUndefined();
});

test('labels read as macOS and other systems write them', () => {
  expect(keyLabelOf('Mod+p', true)).toBe('⌘P');
  expect(keyLabelOf('Ctrl+Shift+n', true)).toBe('⌃⇧N');
  expect(keyLabelOf('Mod+Enter', true)).toBe('⌘↵');
  expect(keyLabelOf('Mod+p', false)).toBe('Ctrl+P');
  expect(keyLabelOf('g g', false)).toBe('g g');
  expect(keyLabelOf('] ]', true)).toBe('] ]');
});

test('each group takes only keys that work where it does', () => {
  // Typing keys need a held key or a named one, and no sequences.
  expect(bindingProblem('app.palette', 'p')).toContain('hold');
  expect(bindingProblem('app.palette', 'Mod+p Mod+p')).toContain('one key');
  expect(bindingProblem('edit.send', 'Enter')).toBeUndefined();
  expect(bindingProblem('edit.stop-command', 'Ctrl+c')).toBeUndefined();
  expect(bindingProblem('edit.stop-command', 'Ctrl+v')).toContain('keep their keys');
  expect(bindingProblem('editor.accept-suggestion', 'Tab')).toBeUndefined();
  expect(bindingProblem('editor.accept-suggestion', 'Enter')).toContain('stay as they are');
  expect(bindingProblem('edit.send', 'Tab')).toContain('stay as they are');
  // Menus need ⌘ or Ctrl with one character.
  expect(bindingProblem('mac.new-chat', 'Alt+n')).toContain('Menu keys');
  expect(bindingProblem('mac.new-chat', 'Mod+Enter')).toContain('Menu keys');
  // Plain keys and sequences are fine for motions, but numbers count them.
  expect(bindingProblem('nav.down', 'n')).toBeUndefined();
  expect(bindingProblem('nav.first', 'g t')).toBeUndefined();
  expect(bindingProblem('nav.down', '5')).toContain('Numbers');
  // Keys that confirm, cancel, move focus or edit stay put.
  expect(bindingProblem('app.palette', 'Tab')).toContain('stay as they are');
  expect(bindingProblem('nav.down', 'Enter')).toContain('stay as they are');
  expect(bindingProblem('edit.send', 'Escape')).toContain('stay as they are');
  expect(bindingProblem('edit.send', 'Shift+Enter')).toBeUndefined();
  expect(bindingProblem('app.palette', 'Mod+c')).toContain('keep their keys');
  expect(bindingProblem('app.palette', 'Mod+Shift+c')).toBeUndefined();
  // Off macOS Ctrl edits, so app and editor keys leave Ctrl+C and the rest alone too; a picker
  // still closes on Ctrl+C.
  expect(bindingProblem('app.terminal', 'Ctrl+v')).toContain('keep their keys');
  expect(bindingProblem('edit.bold', 'Ctrl+a')).toContain('keep their keys');
  expect(bindingProblem('picker.close', 'Ctrl+c')).toBeUndefined();
  expect(bindingProblem('app.palette', 'F5')).toBeUndefined();
  expect(bindingProblem('picker.next', 'ArrowDown')).toContain('hold');
});

test('saved keys keep only changes and refuse anything an action can’t take', () => {
  expect(parseKeybindings({ 'app.palette': ['Mod+p'], 'nav.down': ['n', 'j'] })).toEqual({
    'nav.down': ['n', 'j'],
  });
  expect(parseKeybindings({ 'app.terminal': [] })).toEqual({ 'app.terminal': [] });
  expect(parseKeybindings({ 'app.palette': ['p'] })).toBeUndefined();
  expect(parseKeybindings({ 'app.nothing': ['Mod+p'] })).toBeUndefined();
  expect(parseKeybindings({ 'nav.down': ['n', 'n'] })).toBeUndefined();
  expect(parseKeybindings({ 'nav.down': ['a', 'b', 'c', 'd', 'e'] })).toBeUndefined();
  expect(parseKeybindings(['nav.down'])).toBeUndefined();
});

test('the defaults clash nowhere, and a clash is only within a group and its pages', () => {
  for (const action of keyActions())
    for (const key of keysOf({}, action))
      expect([action, clashes({}, action, key)]).toEqual([action, []]);

  // Filter works on lists and Focus on runs, so the same key is fine; the palette works anywhere.
  expect(clashes({}, 'app.filter', 'Mod+f')).toEqual([]);
  expect(clashes({}, 'app.palette', 'Mod+f')).toEqual(['app.filter', 'app.focus']);
  // A key that starts another's sequence clashes with it.
  expect(clashes({}, 'nav.down', 'g')).toEqual(['nav.first']);
  expect(clashes({ 'nav.up': ['j'] }, 'nav.down', 'j')).toEqual(['nav.up']);
});

test('menu keys become native accelerators', () => {
  expect(menuAccelerator('Mod+1')).toBe('Command+1');
  expect(menuAccelerator('Mod+Shift+n')).toBe('Shift+Command+n');
  expect(menuAccelerator('Ctrl+Alt+,')).toBe('Option+Control+,');
});

test('LazyVim’s leader keys each run a real app shortcut, and every default is a key it can take', () => {
  const leader = keyActions().filter((action) => definition(action).group === 'leader');

  for (const action of leader) {
    const { runs } = definition(action);

    if (runs) expect(keyActions()).toContain(runs as never);

    for (const key of definition(action).keys)
      expect([action, bindingProblem(action, key)]).toEqual([action, undefined]);
  }

  expect(bindingProblem('insert.leave', 'j j')).toBeUndefined();
});
