import { expect, test } from 'bun:test';

import {
  bindingProblem,
  clashes,
  definition,
  formatSequence,
  hostedEditorOwner,
  keyActions,
  keyLabelOf,
  keysOf,
  menuAccelerator,
  parseKeybindings,
  parseSequence,
} from './keybindings';
import cases from './keybindings.fixtures.json';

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
  ]) {
    expect(formatSequence(parseSequence(key) ?? [])).toBe(key);
  }

  expect(parseSequence('Mod+P')).toBeUndefined();
  expect(parseSequence('Shift+g')).toBeUndefined();
  expect(parseSequence('Hyper+p')).toBeUndefined();
  expect(parseSequence('Mod+Mod+p')).toBeUndefined();
  expect(parseSequence('g g g g g')).toBeUndefined();
  expect(parseSequence('Mod+Nope')).toBeUndefined();
});

test('inside the hosted editor the app keeps its own keys and the editor keeps typing and Vim', () => {
  for (const action of [
    'app.palette',
    'app.find-files',
    'app.search-code',
    'app.sidebar',
    'panes.split-right',
    'panes.new-tab',
    'panes.tab-1',
    'nav.pane-left',
    'nav.pane-right',
    'leader.back',
    'leader.forward',
    'leader.find-files',
    'leader.palette',
  ] as const) {
    expect(hostedEditorOwner(action)).toBe('app');
  }

  for (const action of [
    'editor.save',
    'app.filter',
    'app.reopen-tab',
    'nav.down',
    'nav.half-down',
    'leader.composer',
    'leader.save',
    'leader.terminal',
  ] as const) {
    expect(hostedEditorOwner(action)).toBe('editor');
  }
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
  expect(bindingProblem('app.palette', 'p')).toContain('hold');
  expect(bindingProblem('app.palette', 'Mod+p Mod+p')).toContain('one key');
  expect(bindingProblem('edit.send', 'Enter')).toBeUndefined();
  expect(bindingProblem('edit.stop-command', 'Ctrl+c')).toBeUndefined();
  expect(bindingProblem('edit.stop-command', 'Ctrl+v')).toContain('keep their keys');
  expect(bindingProblem('editor.accept-suggestion', 'Tab')).toBeUndefined();
  expect(bindingProblem('editor.accept-suggestion', 'Enter')).toContain('stay as they are');
  expect(bindingProblem('edit.send', 'Tab')).toContain('stay as they are');
  expect(bindingProblem('mac.new-chat', 'Alt+n')).toContain('Menu keys');
  expect(bindingProblem('mac.new-chat', 'Mod+Enter')).toBeUndefined();
  expect(bindingProblem('panes.focus-left', 'Mod+Home')).toContain('Menu keys');
  expect(bindingProblem('nav.down', 'n')).toBeUndefined();
  expect(bindingProblem('nav.first', 'g t')).toBeUndefined();
  expect(bindingProblem('nav.down', '5')).toContain('Numbers');
  expect(bindingProblem('app.palette', 'Tab')).toContain('stay as they are');
  expect(bindingProblem('nav.down', 'Enter')).toContain('stay as they are');
  expect(bindingProblem('edit.send', 'Escape')).toContain('stay as they are');
  expect(bindingProblem('edit.send', 'Shift+Enter')).toBeUndefined();
  expect(bindingProblem('app.palette', 'Mod+c')).toContain('keep their keys');
  expect(bindingProblem('app.palette', 'Mod+Shift+c')).toBeUndefined();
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
  expect(parseKeybindings({ 'panes.previous': [] })).toEqual({ 'panes.previous': [] });
  expect(parseKeybindings({ 'panes.split-right': ['Mod+\\'] })).toEqual({
    'panes.split-right': ['Mod+\\'],
  });
  expect(parseKeybindings({ 'app.palette': ['p'] })).toBeUndefined();
  expect(parseKeybindings({ 'app.nothing': ['Mod+p'] })).toBeUndefined();
  expect(parseKeybindings({ 'nav.down': ['n', 'n'] })).toBeUndefined();
  expect(parseKeybindings({ 'nav.down': ['a', 'b', 'c', 'd', 'e'] })).toBeUndefined();
  expect(parseKeybindings(['nav.down'])).toBeUndefined();
});

test('the defaults clash nowhere, and a clash is only within a group and its pages', () => {
  for (const action of keyActions()) {
    for (const key of keysOf({}, action)) {
      expect([action, clashes({}, action, key)]).toEqual([action, []]);
    }
  }

  for (const action of keyActions()) {
    for (const key of definition(action).macKeys ?? []) {
      expect([action, key, bindingProblem(action, key)]).toEqual([action, key, undefined]);
    }
  }

  expect(clashes({}, 'app.filter', 'Mod+f')).toEqual([]);
  expect(clashes({}, 'app.palette', 'Mod+f')).toEqual(['app.filter', 'app.focus']);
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

    for (const key of definition(action).keys) {
      expect([action, bindingProblem(action, key)]).toEqual([action, undefined]);
    }
  }

  expect(bindingProblem('insert.leave', 'j j')).toBeUndefined();
});

const keyAction = (id: string) => {
  const action = keyActions().find((each) => each === id);

  if (!action) throw new Error(`${id} is no key action`);

  return action;
};

test.each(cases.problems)('$action takes $key or says why not', ({ action, key, problem }) => {
  expect(bindingProblem(keyAction(action), key) ?? null).toBe(problem);
});

test.each(cases.clashes)('$key for $action clashes as the editor shows', (each) => {
  expect(clashes(parseKeybindings(each.bindings) ?? {}, keyAction(each.action), each.key)).toEqual(
    each.clashes.map(keyAction),
  );
});
