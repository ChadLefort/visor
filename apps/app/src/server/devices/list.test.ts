import { expect, test } from 'bun:test';

import { androidDevices, parseAdbDevices, parseAvdName, parseAvds, parseSimulators } from './list';

const simctl = JSON.stringify({
  devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [
      {
        udid: 'B859DAAD-8AC4-497F-8781-B192560D5B74',
        name: 'iPhone 17',
        state: 'Shutdown',
        isAvailable: true,
      },
      {
        udid: 'BCAC5D25-7505-4FF5-8D43-2140A6930BB3',
        name: 'Visor iPhone 17',
        state: 'Booted',
        isAvailable: true,
      },
      {
        udid: '11111111-2222-3333-4444-555555555555',
        name: 'Gone',
        state: 'Shutdown',
        isAvailable: false,
      },
    ],
    'com.apple.CoreSimulator.SimRuntime.watchOS-12-0': [
      {
        udid: '66666666-2222-3333-4444-555555555555',
        name: 'Watch',
        state: 'Booted',
        isAvailable: true,
      },
    ],
  },
});

test('lists available iOS simulators, booted first, with their runtime', () => {
  expect(parseSimulators(simctl)).toEqual([
    {
      id: 'BCAC5D25-7505-4FF5-8D43-2140A6930BB3',
      name: 'Visor iPhone 17',
      platform: 'ios',
      version: 'iOS 27.0',
      booted: true,
    },
    {
      id: 'B859DAAD-8AC4-497F-8781-B192560D5B74',
      name: 'iPhone 17',
      platform: 'ios',
      version: 'iOS 27.0',
      booted: false,
    },
  ]);
});

test('lists nothing from output that is not simctl JSON', () => {
  expect(parseSimulators('xcrun: error: unable to find utility "simctl"')).toEqual([]);
  expect(parseSimulators('{"devices":[]}')).toEqual([]);
});

test('reads AVD names, running emulators and their AVDs from the SDK tools', () => {
  expect(parseAvds('INFO    | Storing crashdata\nPixel_9_API_36\nMedium_Phone\n')).toEqual([
    'Pixel_9_API_36',
    'Medium_Phone',
  ]);
  expect(
    parseAdbDevices(
      'List of devices attached\nemulator-5554\tdevice\nemulator-5556\toffline\nR58M123\tdevice\n',
    ),
  ).toEqual(['emulator-5554']);
  expect(parseAvdName('Pixel_9_API_36\r\nOK\r\n')).toBe('Pixel_9_API_36');
});

test('shows a running AVD by its serial and the rest by name', () => {
  expect(
    androidDevices(
      ['Pixel_9_API_36', 'Medium_Phone'],
      [{ serial: 'emulator-5554', avd: 'Pixel_9_API_36' }],
    ),
  ).toEqual([
    {
      id: 'emulator-5554',
      name: 'Pixel_9_API_36',
      platform: 'android',
      version: 'Android',
      booted: true,
    },
    {
      id: 'avd:Medium_Phone',
      name: 'Medium Phone',
      platform: 'android',
      version: 'Android',
      booted: false,
    },
  ]);
});
