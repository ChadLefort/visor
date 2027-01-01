import {
  held,
  isKeyName,
  keyLabelOf,
  keysOf,
  parseSequence,
} from '@visor/shared/navigation/keybindings';
import type { Chord, KeyAction, Keybindings } from '@visor/shared/navigation/keybindings';
import { createStore, useStore } from 'zustand';

const keymap = createStore<{ bindings: Keybindings; desktop: boolean }>()(() => ({
  bindings: {},
  desktop: false,
}));

export const setKeybindings = (next: Keybindings | undefined) =>
  keymap.setState({ bindings: next ?? {} });

export const setDesktopKeys = (desktop: boolean) => keymap.setState({ desktop });

export const subscribeKeybindings = (listener: () => void) => keymap.subscribe(() => listener());

export const useKeybindings = () => useStore(keymap);

const bindings = () => keymap.getState().bindings;

export const keysFor = (action: KeyAction) => keysOf(bindings(), action, keymap.getState().desktop);

export const vimMappings = () => bindings().vimMappings ?? [];

export const isMac = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

export type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'timeStamp'
> &
  Partial<Pick<KeyboardEvent, 'getModifierState'>>;

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Meta', 'Alt', 'AltGraph', 'CapsLock', 'Fn']);

const PUNCTUATION: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Backquote: '`',
};

// AltGr, on Windows and Linux layouts, types a character and says Ctrl and Alt are held with it.
// A KeyboardEvent's fields are getters on its prototype, which spreading it would lose.
const typed = (press: KeyPress): KeyPress =>
  press.getModifierState?.('AltGraph')
    ? {
        key: press.key,
        code: press.code,
        ctrlKey: false,
        metaKey: press.metaKey,
        altKey: false,
        shiftKey: press.shiftKey,
        timeStamp: press.timeStamp,
      }
    : press;

// Option changes the character on macOS (⌥P types π, ⌥[ types “, ⌥E waits as a dead key), so a
// chord with Alt reads the key's place.
const pressedKey = (press: KeyPress) => {
  if (!press.altKey) return press.key;

  const letter = /^Key([A-Z])$/.exec(press.code)?.[1];
  const digit = /^Digit(\d)$/.exec(press.code)?.[1];

  return letter?.toLowerCase() ?? digit ?? PUNCTUATION[press.code] ?? press.key;
};

export const isModifierOnly = (press: KeyPress) => {
  const key = pressedKey(typed(press));

  return MODIFIER_KEYS.has(press.key) || key === 'Dead' || key === 'Unidentified';
};

export const pressedChord = (
  pressed: KeyPress,
  mac = isMac(),
  ctrlAsMod = false,
): Chord | undefined => {
  const press = typed(pressed);
  const key = pressedKey(press);

  if (isModifierOnly(press) || !isKeyName(key)) return undefined;

  const mod = mac ? press.metaKey : ctrlAsMod && press.ctrlKey;

  const chord = {
    mod,
    ctrl: press.ctrlKey && (mac || !ctrlAsMod),
    alt: press.altKey,
    shift: false,
    key,
  };

  if (key.length > 1) return { ...chord, shift: press.shiftKey };

  return held(chord) ? { ...chord, shift: press.shiftKey, key: key.toLowerCase() } : chord;
};

export const chordMatches = (chord: Chord, pressed: KeyPress, mac = isMac()) => {
  const press = typed(pressed);

  const modifiers = mac
    ? chord.mod === press.metaKey && chord.ctrl === press.ctrlKey
    : !press.metaKey && (chord.mod || chord.ctrl) === press.ctrlKey;

  if (!modifiers || chord.alt !== press.altKey) return false;

  const key = pressedKey(press);

  if (chord.key.length === 1 && !held(chord)) return chord.key === key;

  if (chord.shift !== press.shiftKey) return false;

  return chord.key.length === 1 ? chord.key === key.toLowerCase() : chord.key === key;
};

export const matchingChord = (press: KeyPress, action: KeyAction) =>
  keysFor(action)
    .map(parseSequence)
    .find((chords) => chords?.length === 1 && chordMatches(chords[0], press))?.[0];

export const matchesAction = (press: KeyPress, action: KeyAction) =>
  Boolean(matchingChord(press, action));

export const SEQUENCE_MS = 800;

export const createKeyReader = <A extends KeyAction>(
  actions: readonly A[] | (() => readonly A[]),
  wait = SEQUENCE_MS,
) => {
  let pending: { presses: KeyPress[]; at: number } | undefined;

  const find = (presses: readonly KeyPress[]) => {
    let started = false;

    for (const action of typeof actions === 'function' ? actions() : actions) {
      for (const chords of keysFor(action).map(parseSequence)) {
        if (!chords || chords.length < presses.length) continue;

        const fits = presses.every((press, index) => chordMatches(chords[index], press));

        if (fits && chords.length === presses.length) return action;

        started ||= fits;
      }
    }

    return started ? 'pending' : undefined;
  };

  const read = (press: KeyPress): A | 'pending' | undefined => {
    if (isModifierOnly(press)) return undefined;

    const earlier = pending && press.timeStamp - pending.at < wait ? pending.presses : [];

    pending = undefined;

    for (const presses of earlier.length ? [[...earlier, press], [press]] : [[press]]) {
      const found = find(presses);

      if (found === 'pending') pending = { presses, at: press.timeStamp };

      if (found) return found;
    }

    return undefined;
  };

  return Object.assign(read, {
    presses: (): readonly KeyPress[] => pending?.presses ?? [],
    back: (): readonly KeyPress[] => {
      if (pending) pending = { ...pending, presses: pending.presses.slice(0, -1) };

      return pending?.presses ?? [];
    },
    reset: () => {
      pending = undefined;
    },
  });
};

// Browsers reserve some Mod chords (e.g. Cmd+T), so prefer a non-Mod binding outside desktop.
export const keyLabel = (action: KeyAction) => {
  const keys = keysFor(action);
  const mac = isMac();
  const { desktop } = keymap.getState();
  const withoutMod = desktop ? undefined : keys.find((key) => !key.includes('Mod+'));
  const first = withoutMod ?? keys[0];

  return first ? keyLabelOf(first, mac) : undefined;
};

// oxlint-disable-next-line visor/comments -- useSyncExternalStore needs a stable snapshot and `read` reruns on every keymap change, so it must return a primitive or a stable value
export const useKeymap = <T>(read: () => T) => useStore(keymap, read);

export const useKeyLabel = (action: KeyAction) => useKeymap(() => keyLabel(action));
