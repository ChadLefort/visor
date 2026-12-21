import { int, opt } from '@earendil-works/pi-schema';

import { isDeviceScreen } from '~/server/devices/screens';
import type { DeviceButton, DeviceScreens, ScreenPoint } from '~/server/devices/screens';
import type { Confinement } from '~/server/files/confinement';
import { sizedScreenshot } from '~/server/images/screenshot';
import { textOutput } from '~/server/tools/text-output';

import { logFailure, output } from './page';
import type { Scope } from './page';

export type DeviceScope = Scope & { devices: () => DeviceScreens; confinement: Confinement };

// Simulators run outside the sandbox, so only a conversation outside it drives them.
export const devicesOf = ({ devices, config }: DeviceScope) => {
  if (config.sandboxed) throw new Error('A sandboxed conversation has no devices.');

  return devices();
};

// The devices to list beside the pages: none where there are none, or the tools to find them fail.
export const listedDevices = async (scope: DeviceScope) => {
  if (scope.config.sandboxed) return [];

  try {
    return await scope.devices().list();
  } catch (error) {
    logFailure(scope.privateValues, 'Devices could not be listed', error);

    return [];
  }
};

export const deviceScreenshot = async (scope: DeviceScope, screen: string) => {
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
          text: `The screen is shown at ${size.width} by ${size.height} pixels. click and swipe take x and y in these pixels, from the top left.`,
        },
      ],
    },
  };
};

export const pixel = (description?: string) =>
  opt(int({ minimum: 0, maximum: 16_384, ...(description ? { description } : {}) }));

export const shownPoint = (
  scope: DeviceScope,
  screen: string,
  x?: number,
  y?: number,
): ScreenPoint => {
  if (x === undefined || y === undefined) {
    throw new Error('A device takes x and y, in the pixels of its last screenshot.');
  }

  const size = scope.shown.get(screen);

  if (!size) throw new Error('Take a screenshot of the device first, to point into.');

  if (x > size.width || y > size.height) {
    throw new Error(`That point is off the ${size.width} by ${size.height} screenshot.`);
  }

  return { x: x / size.width, y: y / size.height };
};

// The tools only a device has. Each names its screen, so a page given by mistake says so.
const deviceOnly = (scope: DeviceScope, screen: string) => {
  if (!isDeviceScreen(screen)) {
    throw new Error('That screen is a browser page, and this action works on devices.');
  }

  return devicesOf(scope);
};

type Swipe = { fromX?: number; fromY?: number; toX?: number; toY?: number };

export const swipeDevice = async (scope: DeviceScope, screen: string, swipe: Swipe) => {
  const devices = deviceOnly(scope, screen);

  await devices.swipe(
    screen,
    shownPoint(scope, screen, swipe.fromX, swipe.fromY),
    shownPoint(scope, screen, swipe.toX, swipe.toY),
  );

  return textOutput('swiped on the device; take a screenshot to see what changed');
};

export const pressDevice = async (scope: DeviceScope, screen: string, button: DeviceButton) => {
  await deviceOnly(scope, screen).press(screen, button);

  return textOutput(`pressed ${button}`);
};

export const bootDevice = async (scope: DeviceScope, screen: string) =>
  output(scope.privateValues, {
    screen: await deviceOnly(scope, screen).boot(screen),
    status: 'booted; take a screenshot once it has started',
  });
