import type { Device, DeviceInput } from '@visor/shared/devices';

import { unavailable } from './catalog';
import type { Devices } from './service';

const DEVICE = 'device:';
const PAGE = 'page:';

/**
 * What a screen tool's screen names: a simulator or emulator, or a browser page. A page's bare id
 * names it too.
 */
export const parseScreen = (screen: string) =>
  screen.startsWith(DEVICE)
    ? { kind: 'device' as const, id: screen.slice(DEVICE.length) }
    : { kind: 'page' as const, id: screen.startsWith(PAGE) ? screen.slice(PAGE.length) : screen };

export const isDeviceScreen = (screen: string) => parseScreen(screen).kind === 'device';

export const pageScreen = (id: string) => `${PAGE}${id}`;

const deviceScreen = (id: string) => `${DEVICE}${id}`;

/** A point on the screen, each way from 0 to 1. */
export type ScreenPoint = { x: number; y: number };

export const DEVICE_BUTTONS = [
  'home',
  'lock',
  'app-switcher',
  'rotate',
  'back',
  'enter',
  'backspace',
] as const;

export type DeviceButton = (typeof DEVICE_BUTTONS)[number];

// The key that types each character on a US keyboard, which is what a simulator's takes.
const PLAIN = "`1234567890-=[]\\;',./";
const SHIFTED = '~!@#$%^&*()_+{}|:"<>?';

const CODES = [
  'Backquote',
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((digit) => `Digit${digit}`),
  'Minus',
  'Equal',
  'BracketLeft',
  'BracketRight',
  'Backslash',
  'Semicolon',
  'Quote',
  'Comma',
  'Period',
  'Slash',
];

type Stroke = { code: string; key: string; shift: boolean };

const stroke = (character: string): Stroke | undefined => {
  if (character === ' ') return { code: 'Space', key: ' ', shift: false };

  if (character === '\n') return { code: 'Enter', key: 'Enter', shift: false };

  if (/^[a-z]$/i.test(character))
    return {
      code: `Key${character.toUpperCase()}`,
      key: character,
      shift: character !== character.toLowerCase(),
    };

  const shifted = SHIFTED.indexOf(character);
  const code = CODES[shifted === -1 ? PLAIN.indexOf(character) : shifted];

  return code ? { code, key: character, shift: shifted !== -1 } : undefined;
};

const press = (code: string, key: string): DeviceInput[] => [
  { type: 'key', phase: 'down', code, key },
  { type: 'key', phase: 'up', code, key },
];

/** The key events that type `text`: an Android device takes each character, a simulator its key. */
export const typedKeys = (text: string, platform: Device['platform']): DeviceInput[] => {
  const characters = [...text];

  if (platform === 'android')
    return characters.flatMap((character) =>
      character === '\n' ? press('Enter', 'Enter') : press('', character),
    );

  const untypable = characters.filter((character) => !stroke(character));

  if (untypable.length)
    throw unavailable(
      `A simulator's keyboard can't type ${[...new Set(untypable)].join(' ')}. Type the rest, or paste it another way.`,
    );

  return characters.flatMap((character) => {
    const { code, key, shift } = stroke(character) as Stroke;

    return shift
      ? [
          { type: 'key', phase: 'down', code: 'ShiftLeft', key: 'Shift' },
          ...press(code, key),
          { type: 'key', phase: 'up', code: 'ShiftLeft', key: 'Shift' },
        ]
      : press(code, key);
  });
};

// A finger stays down a moment; a touch that lifts at once can go unnoticed.
const TAP_MS = 50;

const SWIPE_STEPS = 12;

// A finger moves over time, so a swipe's points go a frame apart rather than all at once.
const SWIPE_STEP_MS = 16;

// The points a finger passes on its way from one to the other, its first touch not among them.
const swipeMoves = (from: ScreenPoint, to: ScreenPoint): DeviceInput[] =>
  Array.from({ length: SWIPE_STEPS }, (_, index) => {
    const part = (index + 1) / SWIPE_STEPS;

    return {
      type: 'touch',
      phase: 'move',
      x: from.x * (1 - part) + to.x * part,
      y: from.y * (1 - part) + to.y * part,
    };
  });

const buttonInput = (button: DeviceButton, { platform }: Device): DeviceInput[] => {
  switch (button) {
    case 'rotate':
      if (platform === 'android')
        throw unavailable('An emulator rotates from its own controls, not from here.');

      return [{ type: 'rotate' }];
    case 'back':
      if (platform === 'ios')
        throw unavailable('A simulator has no back button. Swipe from the left edge, or tap Back.');

      return press('Escape', 'Escape');
    case 'enter':
      return press('Enter', 'Enter');
    case 'backspace':
      return press('Backspace', 'Backspace');
    default:
      return [{ type: 'button', button }];
  }
};

type DeviceService = Pick<Devices, 'list' | 'boot' | 'input' | 'screenshot'>;

/** What the screen tools do with this machine's simulators and emulators. */
export const createDeviceScreens = (devices: DeviceService) => {
  const booted = async (screen: string) => {
    const { id } = parseScreen(screen);
    const device = (await devices.list()).devices.find((candidate) => candidate.id === id);

    if (!device) throw unavailable('No such device. List the screens with screen_list.');

    if (!device.booted) throw unavailable('The device is off. Boot it with screen_boot.');

    return device;
  };

  return {
    list: async () =>
      (await devices.list()).devices.map(({ id, name, platform, version, booted: on }) => ({
        screen: deviceScreen(id),
        kind: 'device' as const,
        name,
        platform,
        version,
        booted: on,
      })),
    /** Boots a device; an emulator comes back under the id it runs as. */
    boot: async (screen: string) => deviceScreen((await devices.boot(parseScreen(screen).id)).id),
    screenshot: async (screen: string) => devices.screenshot((await booted(screen)).id),
    tap: async (screen: string, { x, y }: ScreenPoint) => {
      const { id } = await booted(screen);

      await devices.input(id, [{ type: 'touch', phase: 'begin', x, y }]);
      await Bun.sleep(TAP_MS);
      await devices.input(id, [{ type: 'touch', phase: 'end', x, y }]);
    },
    swipe: async (screen: string, from: ScreenPoint, to: ScreenPoint) => {
      const { id } = await booted(screen);

      await devices.input(id, [{ type: 'touch', phase: 'begin', ...from }]);

      for (const move of swipeMoves(from, to)) {
        await Bun.sleep(SWIPE_STEP_MS);
        await devices.input(id, [move]);
      }

      await devices.input(id, [{ type: 'touch', phase: 'end', ...to }]);
    },
    type: async (screen: string, text: string) => {
      const device = await booted(screen);

      await devices.input(device.id, typedKeys(text, device.platform));
    },
    press: async (screen: string, button: DeviceButton) => {
      const device = await booted(screen);

      await devices.input(device.id, buttonInput(button, device));
    },
  };
};

export type DeviceScreens = ReturnType<typeof createDeviceScreens>;
