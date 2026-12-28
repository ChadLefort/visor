import * as z from 'zod/mini';

import { AIM, LANDED } from './aim';
import { CommandFailed, ConnectionClosed, evaluate, parseReply } from './cdp';
import type { Cdp } from './cdp';

const AimedSchema = z.object({
  result: z.object({
    value: z.union([
      z.object({ x: z.number(), y: z.number() }),
      z.object({
        why: z.enum(['detached', 'unseen', 'covered', 'moving', 'frame']),
        by: z.optional(z.object({ role: z.string(), name: z.string() })),
      }),
    ]),
  }),
});

export type Aim = z.output<typeof AimedSchema>['result']['value'];

export const aimAt = async (cdp: Cdp, objectId: string, guard: boolean): Promise<Aim> =>
  parseReply(
    AimedSchema,
    await cdp.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: AIM,
      arguments: [{ value: guard }],
      awaitPromise: true,
      returnByValue: true,
    }),
  ).result.value;

const LandedSchema = z.catch(z.enum(['landed', 'missed', 'unseen']), 'landed');

type Point = { x: number; y: number };

const mouse = (cdp: Cdp, type: string, point: Point, held: Record<string, unknown> = {}) =>
  cdp.send('Input.dispatchMouseEvent', { type, ...point, ...held });

export const pointAt = async (cdp: Cdp, point: Point) => {
  await mouse(cdp, 'mouseMoved', point);
};

// oxlint-disable-next-line visor/comments -- Chrome holds a lone move back until the page draws
/**
 * Presses at a point and says whether it landed on the element it was aimed at. The three events
 * go together: a page that draws no frames holds a lone move back for seconds.
 */
export const pressAt = async (cdp: Cdp, world: () => Promise<number>, point: Point) => {
  const left = { button: 'left', clickCount: 1 };

  try {
    await Promise.all([
      mouse(cdp, 'mouseMoved', point),
      mouse(cdp, 'mousePressed', point, { ...left, buttons: 1 }),
      mouse(cdp, 'mouseReleased', point, { ...left, buttons: 0 }),
    ]);

    const answer = await evaluate(cdp.send, {
      expression: LANDED,
      contextId: await world(),
      returnByValue: true,
    });

    return LandedSchema.parse(answer);
  } catch (error) {
    // oxlint-disable-next-line visor/comments -- a navigation takes the world the answer was in
    // A press that opened another page, or closed this one, took the answer with it.
    if (error instanceof CommandFailed || error instanceof ConnectionClosed) return 'landed';

    throw error;
  }
};

type Key = { key: string; code: string; windowsVirtualKeyCode: number; text?: string };

const NAMED_KEYS: Record<string, Key> = {
  enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  delete: { key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 },
  space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 },
  end: { key: 'End', code: 'End', windowsVirtualKeyCode: 35 },
  pageup: { key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 },
  pagedown: { key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
};

const OTHER_NAMES: Record<string, string> = {
  return: 'enter',
  esc: 'escape',
  del: 'delete',
  left: 'arrowleft',
  up: 'arrowup',
  right: 'arrowright',
  down: 'arrowdown',
};

const HELD: Record<string, { bit: number; key: string; code: string; vk: number }> = {
  alt: { bit: 1, key: 'Alt', code: 'AltLeft', vk: 18 },
  control: { bit: 2, key: 'Control', code: 'ControlLeft', vk: 17 },
  meta: { bit: 4, key: 'Meta', code: 'MetaLeft', vk: 91 },
  shift: { bit: 8, key: 'Shift', code: 'ShiftLeft', vk: 16 },
};

const HELD_NAMES: Record<string, string> = {
  option: 'alt',
  ctrl: 'control',
  cmd: 'meta',
  command: 'meta',
};

const EITHER = new Set(['mod', 'controlormeta']);

const heldName = (piece: string, onMac: boolean) => {
  const name = piece.toLowerCase();

  if (EITHER.has(name)) return onMac ? 'meta' : 'control';

  return HELD_NAMES[name] ?? name;
};

const ALT = 1;
const CONTROL = 2;
const META = 4;
const SHIFT = 8;

// oxlint-disable-next-line visor/comments -- Chrome only gets these as commands on macOS
// macOS turns these shortcuts into editing commands before Chrome sees the key, so a key sent
// straight to a page has to bring its command along.
const macEdit = (name: string, modifiers: number) => {
  if (name === 'a' && modifiers === META) return 'selectAll';

  if (name === 'z' && modifiers === META) return 'undo';

  return name === 'z' && modifiers === (META | SHIFT) ? 'redo' : undefined;
};

export type Stroke = {
  part: string;
  key: Key;
  modifiers: number;
  held: string[];
  commands?: string[];
};

const OWNERS_CLIPBOARD =
  'That uses the owner’s own clipboard, so nothing was pressed. Fill a field with the type action, and read the page with a snapshot.';

// oxlint-disable-next-line visor/comments -- the shortcuts Chrome itself turns into clipboard commands
/** Pasting is turned down with either key, so a chat gets one answer wherever its page is open. */
const usesClipboard = (name: string, modifiers: number, onMac: boolean) => {
  if (name === 'v') return Boolean(modifiers & (CONTROL | META));

  if (name === 'c' || name === 'x') return modifiers === META || (!onMac && modifiers === CONTROL);

  return name === 'delete' && !onMac && modifiers === SHIFT;
};

const unknownKey = (part: string) =>
  new Error(
    `${part} isn't a key. Press named keys like Enter, Escape, Tab, Space, Backspace, ArrowDown, PageDown or End, single characters, and combinations like Meta+K or Shift+Tab, with a space between presses.`,
  );

const characterKey = (character: string, modifiers: number): Key => {
  const upper = character.toUpperCase();
  const code = /^[A-Z]$/.test(upper) ? `Key${upper}` : /^\d$/.test(upper) ? `Digit${upper}` : '';
  const key = modifiers & SHIFT ? upper : character;

  return {
    key,
    code,
    windowsVirtualKeyCode: code ? upper.charCodeAt(0) : 0,
    ...(modifiers & (ALT | CONTROL | META) ? {} : { text: key }),
  };
};

const readStroke = (part: string, onMac: boolean): Stroke => {
  const pieces = part === '+' ? ['+'] : part.replace(/\+\+$/, '+Plus').split('+');
  const last = pieces.pop() ?? '';

  const held = [...new Set(pieces.map((piece) => heldName(piece, onMac)))];

  if (held.some((name) => !HELD[name]) || !last) throw unknownKey(part);

  const modifiers = held.reduce((bits, name) => bits | (HELD[name]?.bit ?? 0), 0);
  const name = last.toLowerCase();
  const named = NAMED_KEYS[OTHER_NAMES[name] ?? name];
  const character = name === 'plus' ? '+' : last;

  if (!named && !/^.$/su.test(character)) throw unknownKey(part);

  if (usesClipboard(OTHER_NAMES[name] ?? name, modifiers, onMac)) throw new Error(OWNERS_CLIPBOARD);

  const key = named ?? characterKey(character, modifiers);
  const command = onMac ? macEdit(name, modifiers) : undefined;

  return { part, key, modifiers, held, ...(command ? { commands: [command] } : {}) };
};

// oxlint-disable-next-line visor/comments -- a Linux server can drive the browser in a Mac's window
/** `onMac` is about the computer the browser runs on, which need not be this one. */
export const readKeys = (keys: string, onMac: boolean): Stroke[] =>
  keys
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => readStroke(part, onMac));

export const BACKSPACE = readKeys('Backspace', false);

export const typesText = ({ key, modifiers }: Stroke) =>
  key.text !== undefined && key.key !== 'Enter' && !(modifiers & (CONTROL | META));

const keyEvent = (cdp: Cdp, type: string, params: Record<string, unknown>) =>
  cdp.send('Input.dispatchKeyEvent', { type, ...params });

export const strike = async (cdp: Cdp, { key, modifiers, held, commands }: Stroke) => {
  let down = 0;

  for (const name of held) {
    const holding = HELD[name];

    if (!holding) continue;

    down += holding.bit;
    await keyEvent(cdp, 'rawKeyDown', {
      key: holding.key,
      code: holding.code,
      windowsVirtualKeyCode: holding.vk,
      modifiers: down,
    });
  }

  await keyEvent(cdp, key.text === undefined ? 'rawKeyDown' : 'keyDown', {
    ...key,
    modifiers,
    ...(commands ? { commands } : {}),
  });
  await keyEvent(cdp, 'keyUp', { ...key, text: undefined, modifiers });

  for (const name of held.toReversed()) {
    const holding = HELD[name];

    if (!holding) continue;

    down -= holding.bit;
    await keyEvent(cdp, 'keyUp', {
      key: holding.key,
      code: holding.code,
      windowsVirtualKeyCode: holding.vk,
      modifiers: down,
    });
  }
};
