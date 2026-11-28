import { StringEnum } from '@earendil-works/pi-ai';
import { defineTool } from '@earendil-works/pi-durable';
import { int, obj, opt } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tool-catalog';

import { DEVICE_BUTTONS, isDeviceScreen, type ScreenPoint } from '~/server/devices/screens';
import { sizedScreenshot } from '~/server/images/screenshot';
import { textOutput } from '~/server/tools/text-output';

import { logFailure, output, type Scope, screenParameter } from './page';

// Simulators run outside the sandbox, so only a conversation outside it drives them.
export const devicesOf = ({ devices, config }: Scope) => {
  if (config.sandboxed) throw new Error('A sandboxed conversation has no devices.');

  if (!devices) throw new Error('This machine has no simulators or emulators set up.');

  return devices();
};

// The devices to list beside the pages: none where there are none, or the tools to find them fail.
export const listedDevices = async (scope: Scope) => {
  if (scope.config.sandboxed || !scope.devices) return [];

  try {
    return await scope.devices().list();
  } catch (error) {
    logFailure(scope.privateValues, 'Devices could not be listed', error);

    return [];
  }
};

// A device's screen, with the size it's shown at kept for the clicks and swipes that point into it.
export const deviceScreenshot = async (scope: Scope, screen: string) => {
  const bytes = await devicesOf(scope).screenshot(screen);
  const data = Buffer.from(bytes).toString('base64');
  const { result, size } = await sizedScreenshot(data, 'The device');

  if (!size) return { data, result };

  scope.shown.set(screen, size);

  return {
    data,
    result: {
      ...result,
      output: [
        ...(result.output ?? []),
        {
          type: 'text' as const,
          text: `The screen is shown at ${size.width} by ${size.height} pixels. screen_click and screen_swipe take x and y in these pixels, from the top left.`,
        },
      ],
    },
  };
};

export const pixel = (description: string) => opt(int({ minimum: 0, maximum: 16384, description }));

// A point in a device's last screenshot, as the part of the screen it is.
export const shownPoint = (scope: Scope, screen: string, x?: number, y?: number): ScreenPoint => {
  if (x === undefined || y === undefined)
    throw new Error('A device takes x and y, in the pixels of its last screen_screenshot.');

  const size = scope.shown.get(screen);

  if (!size) throw new Error('Take a screen_screenshot of the device first, to point into.');

  if (x > size.width || y > size.height)
    throw new Error(`That point is off the ${size.width} by ${size.height} screenshot.`);

  return { x: x / size.width, y: y / size.height };
};

// The tools only a device has. Each names its screen, so a page given by mistake says so.
const deviceOnly = (scope: Scope, screen: string) => {
  if (!isDeviceScreen(screen))
    throw new Error('That screen is a browser page, and this tool works on devices.');

  return devicesOf(scope);
};

export const swipeTool = (scope: Scope) =>
  defineTool({
    ...toolRegistration('screen_swipe'),
    description:
      'Swipe on a device from one point to another, in the pixels of its latest screen_screenshot, as a finger dragging: swipe up to scroll down. Devices only.',
    parameters: obj({
      screen: screenParameter,
      fromX: pixel('Pixels from the left where the finger goes down.'),
      fromY: pixel('Pixels from the top where the finger goes down.'),
      toX: pixel('Pixels from the left where it lifts.'),
      toY: pixel('Pixels from the top where it lifts.'),
    }),
    executionMode: 'sequential',
    execute: async (args) => {
      const devices = deviceOnly(scope, args.screen);

      await devices.swipe(
        args.screen,
        shownPoint(scope, args.screen, args.fromX, args.fromY),
        shownPoint(scope, args.screen, args.toX, args.toY),
      );

      return textOutput('swiped on the device; take a screen_screenshot to see what changed');
    },
  });

export const pressTool = (scope: Scope) =>
  defineTool({
    ...toolRegistration('screen_press'),
    description:
      'Press one of a device’s buttons or keys: home, lock, app-switcher, enter or backspace on either kind; rotate on a simulator; back on an emulator. Devices only.',
    parameters: obj({ screen: screenParameter, button: StringEnum(DEVICE_BUTTONS) }),
    executionMode: 'sequential',
    execute: async (args) => {
      await deviceOnly(scope, args.screen).press(args.screen, args.button);

      return textOutput(`pressed ${args.button}`);
    },
  });

export const bootTool = (scope: Scope) =>
  defineTool({
    ...toolRegistration('screen_boot'),
    description:
      'Boot a simulator or emulator from screen_list that is off. It can take half a minute. An emulator comes back as a new screen, the one it runs as: use that from then on. Devices only.',
    parameters: obj({ screen: screenParameter }),
    executionMode: 'sequential',
    execute: async (args) =>
      output(scope.privateValues, {
        screen: await deviceOnly(scope, args.screen).boot(args.screen),
        status: 'booted; take a screen_screenshot once it has started',
      }),
  });
