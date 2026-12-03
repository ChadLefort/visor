import { expect, test } from 'bun:test';

import { findToolchain, toolchainEnvironment } from './toolchain';

const XCODE = '/Applications/Xcode.app/Contents/Developer';
const TOOLS = '/Library/Developer/CommandLineTools';

test('finds Xcode when xcode-select points at the Command Line Tools', async () => {
  const toolchain = await findToolchain({
    platform: 'darwin',
    env: {},
    home: '/Users/owner',
    selected: async () => TOOLS,
    applications: () => ['/Applications/Xcode.app'],
    exists: (path) => path === `${XCODE}/usr/bin/simctl`,
    needsFirstLaunch: async () => false,
  });

  expect(toolchain.developerDir).toBe(XCODE);
  expect(toolchain.sdk).toBeUndefined();
  expect(toolchain.androidProblem).toContain('No Android SDK');
});

test('leaves simctl alone while Xcode still has components to install', async () => {
  const toolchain = await findToolchain({
    platform: 'darwin',
    env: {},
    home: '/Users/owner',
    selected: async () => TOOLS,
    applications: () => ['/Applications/Xcode.app'],
    exists: (path) => path === `${XCODE}/usr/bin/simctl`,
    needsFirstLaunch: async (directory) => directory === XCODE,
  });

  expect(toolchain.developerDir).toBeUndefined();
  expect(toolchain.xcodeProblem).toBe(
    'No simulators until Xcode finishes setting up: open Xcode once.',
  );
});

test('says what to install when there is no Xcode or SDK', async () => {
  const toolchain = await findToolchain({
    platform: 'darwin',
    env: {},
    home: '/Users/owner',
    selected: async () => TOOLS,
    applications: () => [],
    exists: () => false,
  });

  expect(toolchain.xcodeProblem).toBe('No simulators: install Xcode from the App Store.');
  expect(toolchain.androidProblem).toContain('No Android SDK');
});

test('takes the SDK ANDROID_HOME names, and runs tools with only its directories and the system ones', async () => {
  const sdk = '/opt/android';

  const toolchain = await findToolchain({
    platform: 'linux',
    env: { ANDROID_HOME: sdk },
    exists: (path) => path.startsWith(sdk),
  });

  expect(toolchain).toEqual({ xcodeProblem: 'iOS simulators need a Mac with Xcode.', sdk });

  const env = toolchainEnvironment(toolchain, { HOME: '/home/owner', PATH: '/home/owner/bin' });

  expect(env.PATH).toBe(`${sdk}/platform-tools:${sdk}/emulator:/usr/bin:/bin:/usr/sbin:/sbin`);
  expect(env.ANDROID_HOME).toBe(sdk);
  expect(env).not.toHaveProperty('DEVELOPER_DIR');
});
