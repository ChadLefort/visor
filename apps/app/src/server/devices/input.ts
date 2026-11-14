import type { DeviceInput } from '@visor/shared/devices';
import * as z from 'zod/mini';

/** serve-sim's helper socket tags each binary message with its first byte. */
export const IOS_TAG = {
  touch: 0x03,
  button: 0x04,
  key: 0x06,
  orientation: 0x07,
  screen: 0x82,
  admitted: 0x83,
} as const;

const ORIENTATIONS = [
  'portrait',
  'landscape_left',
  'portrait_upside_down',
  'landscape_right',
] as const;

const encoder = new TextEncoder();

const tagged = (tag: number, payload: unknown) => {
  const json = encoder.encode(JSON.stringify(payload));
  const message = new Uint8Array(1 + json.length);

  message[0] = tag;
  message.set(json, 1);

  return message;
};

// USB HID keyboard usages, which the simulator's keyboard takes, by `KeyboardEvent.code`.
const HID_USAGES: Record<string, number> = {
  Enter: 0x28,
  Escape: 0x29,
  Backspace: 0x2a,
  Tab: 0x2b,
  Space: 0x2c,
  Minus: 0x2d,
  Equal: 0x2e,
  BracketLeft: 0x2f,
  BracketRight: 0x30,
  Backslash: 0x31,
  Semicolon: 0x33,
  Quote: 0x34,
  Backquote: 0x35,
  Comma: 0x36,
  Period: 0x37,
  Slash: 0x38,
  Delete: 0x4c,
  ArrowRight: 0x4f,
  ArrowLeft: 0x50,
  ArrowDown: 0x51,
  ArrowUp: 0x52,
  ControlLeft: 0xe0,
  ShiftLeft: 0xe1,
  AltLeft: 0xe2,
  MetaLeft: 0xe3,
  ControlRight: 0xe4,
  ShiftRight: 0xe5,
  AltRight: 0xe6,
  MetaRight: 0xe7,
};

export const hidUsage = (code: string) => {
  if (/^Key[A-Z]$/.test(code)) return 0x04 + code.charCodeAt(3) - 65;

  if (/^Digit[1-9]$/.test(code)) return 0x1e + code.charCodeAt(5) - 49;

  if (code === 'Digit0') return 0x27;

  return HID_USAGES[code];
};

/**
 * The simulator streams its framebuffer as it's mounted, so a touch on a rotated picture lands
 * where it would on the unrotated one.
 */
const framebufferPoint = (x: number, y: number, screen?: Screen) => {
  if (!screen || screen.width > screen.height) return { x, y };

  switch (screen.orientation) {
    case 'landscape_left':
      return { x: y, y: 1 - x };
    case 'landscape_right':
      return { x: 1 - y, y: x };
    case 'portrait_upside_down':
      return { x: 1 - x, y: 1 - y };
    default:
      return { x, y };
  }
};

const BUTTONS = { home: 'home', lock: 'lock', 'app-switcher': 'app_switcher' } as const;

/** One input as serve-sim's helper takes it, or nothing for a key the simulator has no usage for. */
export const iosMessage = (input: DeviceInput, screen?: Screen) => {
  switch (input.type) {
    case 'touch':
      return tagged(IOS_TAG.touch, {
        type: input.phase,
        ...framebufferPoint(input.x, input.y, screen),
      });
    case 'key': {
      const usage = hidUsage(input.code);

      return usage === undefined ? undefined : tagged(IOS_TAG.key, { type: input.phase, usage });
    }
    case 'button':
      return tagged(IOS_TAG.button, { button: BUTTONS[input.button] });
    case 'rotate': {
      const current = ORIENTATIONS.indexOf(screen?.orientation ?? 'portrait');

      return tagged(IOS_TAG.orientation, {
        orientation: ORIENTATIONS[(current + 1) % ORIENTATIONS.length],
      });
    }
  }
};

// Android key events for keys that type no text, by `KeyboardEvent.key`.
const ANDROID_KEYCODES: Record<string, number> = {
  ArrowUp: 19,
  ArrowDown: 20,
  ArrowLeft: 21,
  ArrowRight: 22,
  Tab: 61,
  Enter: 66,
  Backspace: 67,
  Delete: 112,
  Home: 122,
  End: 123,
  PageUp: 92,
  PageDown: 93,
};

const ANDROID_BUTTONS = { home: 'home', lock: 'power', 'app-switcher': 'recents' } as const;

/** One input as serve-emu's socket takes it; emulators rotate from their own controls. */
export const androidMessage = (input: DeviceInput) => {
  switch (input.type) {
    case 'touch': {
      const action = { begin: 'down', move: 'move', end: 'up' }[input.phase];

      return JSON.stringify({ type: 'touch', action, x: input.x, y: input.y });
    }
    case 'key': {
      if (input.phase !== 'down') return undefined;

      if (input.key === 'Escape') return JSON.stringify({ type: 'back' });

      const keycode = ANDROID_KEYCODES[input.key];

      if (keycode !== undefined) return JSON.stringify({ type: 'key', keycode });

      return [...input.key].length === 1
        ? JSON.stringify({ type: 'text', text: input.key })
        : undefined;
    }
    case 'button':
      return JSON.stringify({ type: ANDROID_BUTTONS[input.button] });
    case 'rotate':
      return undefined;
  }
};

const ScreenSchema = z.object({
  width: z.number(),
  height: z.number(),
  orientation: z.enum(ORIENTATIONS),
});

/** The screen serve-sim reports when its capture starts and after each rotation. */
export const parseScreen = (payload: unknown): Screen | undefined => {
  const parsed = ScreenSchema.safeParse(payload);

  return parsed.success ? parsed.data : undefined;
};

export type Screen = z.infer<typeof ScreenSchema>;
