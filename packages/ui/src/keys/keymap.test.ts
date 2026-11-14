import { afterEach, expect, test } from 'bun:test';

import { parseChord } from '@visor/shared/keybindings';

import { createMotionReader } from '../vim/motions';
import {
  chordMatches,
  createKeyReader,
  isModifierOnly,
  keyLabel,
  type KeyPress,
  matchesAction,
  pressedChord,
  setDesktopKeys,
  setKeybindings,
} from './keymap';

afterEach(() => setKeybindings({}));

const press = (key: string, held: Partial<KeyPress> = {}, timeStamp = 0): KeyPress => ({
  key,
  code: '',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  timeStamp,
  ...held,
});

const chord = (text: string) => {
  const parsed = parseChord(text);

  if (!parsed) throw new Error(`Bad chord ${text}`);

  return parsed;
};

test('Mod is ⌘ on macOS and Ctrl elsewhere, where Ctrl keys match it too', () => {
  expect(chordMatches(chord('Mod+p'), press('p', { metaKey: true }), true)).toBe(true);
  expect(chordMatches(chord('Mod+p'), press('p', { ctrlKey: true }), true)).toBe(false);
  expect(chordMatches(chord('Ctrl+d'), press('d', { ctrlKey: true }), true)).toBe(true);
  expect(chordMatches(chord('Mod+p'), press('p', { ctrlKey: true }), false)).toBe(true);
  expect(chordMatches(chord('Ctrl+d'), press('d', { ctrlKey: true }), false)).toBe(true);
  // The Windows key isn't Mod.
  expect(chordMatches(chord('Mod+p'), press('p', { metaKey: true }), false)).toBe(false);
});

test('Shift is part of a plain character and spelled out once a key is held', () => {
  expect(chordMatches(chord('G'), press('G', { shiftKey: true }), true)).toBe(true);
  expect(chordMatches(chord('g'), press('G', { shiftKey: true }), true)).toBe(false);
  expect(
    chordMatches(chord('Mod+Shift+n'), press('N', { metaKey: true, shiftKey: true }), true),
  ).toBe(true);
  expect(chordMatches(chord('Mod+n'), press('N', { metaKey: true, shiftKey: true }), true)).toBe(
    false,
  );
  expect(chordMatches(chord('Enter'), press('Enter', { shiftKey: true }), true)).toBe(false);
  // ⌥P types π on macOS, so Alt keys read where the key sits.
  expect(chordMatches(chord('Alt+p'), press('π', { altKey: true, code: 'KeyP' }), true)).toBe(true);
});

test('recording turns a press into the key it would match', () => {
  expect(pressedChord(press('P', { metaKey: true, shiftKey: true }), true)).toEqual(
    chord('Mod+Shift+p'),
  );
  expect(pressedChord(press('G', { shiftKey: true }), true)).toEqual(chord('G'));
  expect(pressedChord(press('Enter', { shiftKey: true }), true)).toEqual(chord('Shift+Enter'));
  expect(pressedChord(press('Shift', { shiftKey: true }), true)).toBeUndefined();
  // Off macOS, Ctrl records as Mod for app keys, so the terminal's shell keeps it; Vim keys keep Ctrl.
  expect(pressedChord(press('o', { ctrlKey: true }), false, true)).toEqual(chord('Mod+o'));
  expect(pressedChord(press('d', { ctrlKey: true }), false)).toEqual(chord('Ctrl+d'));
  expect(pressedChord(press('o', { ctrlKey: true }), true, true)).toEqual(chord('Ctrl+o'));
});

test('two keys in a row match a sequence only close together, and a stray key starts over', () => {
  const read = createKeyReader(['nav.first', 'nav.last'] as const);

  expect(read(press('g', {}, 0))).toBe('pending');
  expect(read(press('Shift', { shiftKey: true }, 10))).toBeUndefined();
  expect(read(press('g', {}, 20))).toBe('nav.first');
  expect(read(press('g', {}, 100))).toBe('pending');
  expect(read(press('G', { shiftKey: true }, 2000))).toBe('nav.last');
  expect(read(press('x', {}, 2010))).toBeUndefined();
});

test('changed keys move, scroll and run commands in place of the defaults', () => {
  setKeybindings({ 'nav.down': ['n'], 'nav.first': ['g t'], 'app.palette': ['Ctrl+Shift+p'] });

  const motion = createMotionReader();

  expect(motion(press('j'))).toBeUndefined();
  expect(motion(press('3'))).toBe('pending');
  expect(motion(press('n'))).toEqual({ motion: 'down', count: 3 });
  expect([motion(press('g', {}, 0)), motion(press('t', {}, 10))]).toEqual([
    'pending',
    { motion: 'first' },
  ]);
  expect(matchesAction(press('P', { ctrlKey: true, shiftKey: true }), 'app.palette')).toBe(true);
  expect(keyLabel('app.palette')).toBe('Ctrl+Shift+P');

  setKeybindings({ 'app.terminal': [] });
  expect(keyLabel('app.terminal')).toBeUndefined();
});

test('a browser shows a key without ⌘ first, and the desktop app its first key', () => {
  setKeybindings({ 'app.palette': ['Mod+k', 'Ctrl+Shift+p'] });
  expect(keyLabel('app.palette')).toBe('Ctrl+Shift+P');

  setDesktopKeys(true);
  expect(keyLabel('app.palette')).toBe('Ctrl+K');
  setDesktopKeys(false);
});

test('Space starts a leader key, and f f finds files as LazyVim’s does', () => {
  const read = createKeyReader(['leader.find-files', 'leader.search-code'] as const);

  expect(read(press(' ', {}, 0))).toBe('pending');
  expect(read(press(' ', {}, 50))).toBe('leader.find-files');
  expect(read(press(' ', {}, 100))).toBe('pending');
  expect(read(press('/', {}, 150))).toBe('leader.search-code');
  expect(read(press('f', {}, 200))).toBe('pending');
  expect(read(press('f', {}, 250))).toBe('leader.find-files');
});

test('a reader can wait as long as it likes for the second key, and forget the first', () => {
  const read = createKeyReader(['leader.sidebar'] as const, Infinity);

  expect(read(press(' ', {}, 0))).toBe('pending');
  expect(read(press('e', {}, 60_000))).toBe('leader.sidebar');
  expect(read(press(' ', {}, 60_100))).toBe('pending');
  read.reset();
  expect(read(press('e', {}, 60_200))).toBeUndefined();
});

test('Option keys read where the key sits, punctuation and dead keys too', () => {
  // ⌥[ types “ on macOS, and ⌥E waits as a dead key for the letter it accents.
  expect(
    chordMatches(chord('Alt+['), press('“', { altKey: true, code: 'BracketLeft' }), true),
  ).toBe(true);
  expect(chordMatches(chord('Alt+e'), press('Dead', { altKey: true, code: 'KeyE' }), true)).toBe(
    true,
  );
  expect(isModifierOnly(press('Dead', { altKey: true, code: 'KeyE' }))).toBe(false);
  expect(isModifierOnly(press('Dead', { code: 'Quote' }))).toBe(true);
});

test('AltGr types a character rather than holding Ctrl and Alt', () => {
  const altGraph = (key: string, code: string) =>
    press(key, {
      ctrlKey: true,
      altKey: true,
      code,
      getModifierState: (name: string) => name === 'AltGraph',
    });

  // AltGr+Q types @ on a German layout.
  expect(chordMatches(chord('Ctrl+Alt+q'), altGraph('@', 'KeyQ'), false)).toBe(false);
  expect(chordMatches(chord('@'), altGraph('@', 'KeyQ'), false)).toBe(true);
  expect(pressedChord(altGraph('@', 'KeyQ'), false)).toEqual({
    mod: false,
    ctrl: false,
    alt: false,
    shift: false,
    key: '@',
  });
});
