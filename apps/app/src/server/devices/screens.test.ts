import { expect, it } from 'bun:test';

import type { Device, DeviceInput } from '@visor/shared/devices/devices';

import { createDeviceScreens } from './screens';

const iphone: Device = {
  id: 'SIM-1',
  name: 'iPhone',
  platform: 'ios',
  version: 'iOS 27.0',
  booted: true,
};

const pixel: Device = {
  id: 'emulator-5554',
  name: 'Pixel',
  platform: 'android',
  version: 'Android',
  booted: true,
};

const off: Device = {
  id: 'avd:Tablet',
  name: 'Tablet',
  platform: 'android',
  version: 'Android',
  booted: false,
};

const fakeDevices = () => {
  const sent: { id: string; events: DeviceInput[] }[] = [];

  const screens = createDeviceScreens({
    list: async () => ({
      devices: [iphone, pixel, off],
      tools: { xcode: {}, android: {}, hub: { version: '1', running: true } },
    }),
    boot: async () => ({ id: 'emulator-5556' }),
    input: async (id, events) => {
      sent.push({ id, events });
    },
    screenshot: async () => new Uint8Array([1]),
  });

  const events = () => sent.flatMap((batch) => batch.events);

  return { screens, sent, events };
};

it('lists devices as screens, and boots one under the id it runs as', async () => {
  const { screens } = fakeDevices();

  expect(await screens.list()).toEqual([
    {
      screen: 'device:SIM-1',
      kind: 'device',
      name: 'iPhone',
      platform: 'ios',
      version: 'iOS 27.0',
      booted: true,
    },
    {
      screen: 'device:emulator-5554',
      kind: 'device',
      name: 'Pixel',
      platform: 'android',
      version: 'Android',
      booted: true,
    },
    {
      screen: 'device:avd:Tablet',
      kind: 'device',
      name: 'Tablet',
      platform: 'android',
      version: 'Android',
      booted: false,
    },
  ]);
  expect(await screens.boot('device:avd:Tablet')).toBe('device:emulator-5556');
});

it('taps, swipes a frame at a time, and refuses a device that is off or unknown', async () => {
  const { screens, sent, events } = fakeDevices();

  await screens.tap('device:SIM-1', { x: 0.25, y: 0.5 });
  expect(events()).toEqual([
    { type: 'touch', phase: 'begin', x: 0.25, y: 0.5 },
    { type: 'touch', phase: 'end', x: 0.25, y: 0.5 },
  ]);

  sent.length = 0;
  await screens.swipe('device:SIM-1', { x: 0.5, y: 0.8 }, { x: 0.5, y: 0.2 });

  const phases = events().map((event) => (event.type === 'touch' ? event.phase : event.type));

  expect(phases.at(0)).toBe('begin');
  expect(phases.at(-1)).toBe('end');
  expect(phases.filter((phase) => phase === 'move')).toHaveLength(12);
  expect(events().at(-2)).toMatchObject({ phase: 'move', x: 0.5, y: 0.2 });

  await expect(screens.tap('device:avd:Tablet', { x: 0, y: 0 })).rejects.toThrow('boot action');
  await expect(screens.tap('device:gone', { x: 0, y: 0 })).rejects.toThrow('No such device');
});

it("types a simulator's text key by key, with Shift where a US keyboard needs it", async () => {
  const { screens, sent, events } = fakeDevices();

  const codes = async (text: string) => {
    sent.length = 0;
    await screens.type('device:SIM-1', text);

    return events().flatMap((event) =>
      event.type === 'key' && event.phase === 'down' ? [event.code] : [],
    );
  };

  expect(await codes('aB 1!')).toEqual([
    'KeyA',
    'ShiftLeft',
    'KeyB',
    'Space',
    'Digit1',
    'ShiftLeft',
    'Digit1',
  ]);
  expect(await codes('a@b.co\n')).toEqual([
    'KeyA',
    'ShiftLeft',
    'Digit2',
    'KeyB',
    'Period',
    'KeyC',
    'KeyO',
    'Enter',
  ]);
  expect(await codes(String.raw`\|/?`)).toEqual([
    'Backslash',
    'ShiftLeft',
    'Backslash',
    'Slash',
    'ShiftLeft',
    'Slash',
  ]);
  sent.length = 0;
  await screens.type('device:SIM-1', 'A');
  expect(events().at(-1)).toMatchObject({ phase: 'up', code: 'ShiftLeft' });
  await expect(screens.type('device:SIM-1', 'café')).rejects.toThrow('é');
});

it("types an emulator's text a character at a time, whatever the character", async () => {
  const { screens, events } = fakeDevices();

  await screens.type('device:emulator-5554', 'é!\n');

  const keys = events().flatMap((event) =>
    event.type === 'key' && event.phase === 'down' ? [event.key] : [],
  );

  expect(keys).toEqual(['é', '!', 'Enter']);
});

it('presses buttons and keys, each only where the device has one', async () => {
  const { screens, events } = fakeDevices();

  await screens.press('device:SIM-1', 'home');
  await screens.press('device:SIM-1', 'rotate');
  await screens.press('device:emulator-5554', 'back');
  expect(events()).toEqual([
    { type: 'button', button: 'home' },
    { type: 'rotate' },
    { type: 'key', phase: 'down', code: 'Escape', key: 'Escape' },
    { type: 'key', phase: 'up', code: 'Escape', key: 'Escape' },
  ]);

  await expect(screens.press('device:SIM-1', 'back')).rejects.toThrow('no back button');
  await expect(screens.press('device:emulator-5554', 'rotate')).rejects.toThrow('own controls');
});
