import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { CEF_FRAMEWORK } from '@visor/app/desktop/framework-signing';

import { signChromium } from './cef-signing';

const HELPERS = ['VisorMac Helper.app', 'VisorMac Helper (Renderer).app'];

const CODE = [
  'com.apple.security.cs.allow-jit',
  'com.apple.security.cs.allow-unsigned-executable-memory',
  'com.apple.security.cs.disable-library-validation',
];

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const signedWith = async (identity: string, everything: boolean, devices = true) => {
  const app = join(await mkdtemp(join(tmpdir(), 'visor-cef-')), 'Visor.app');
  const frameworks = join(app, 'Contents/Frameworks');
  const libraries = join(frameworks, CEF_FRAMEWORK, 'Libraries');
  const signed: Record<string, string[]> = {};

  roots.push(join(app, '..'));
  await mkdir(libraries, { recursive: true });
  await Bun.write(join(libraries, 'libGLESv2.dylib'), '');

  await signChromium(
    app,
    HELPERS.map((name) => join(frameworks, name)),
    {
      identity,
      everything,
      devices,
      run: async (command) => {
        if (command.includes('--verify')) return;

        expect(command[command.indexOf('--sign') + 1]).toBe(everything ? identity : '-');

        const flag = command.indexOf('--entitlements');
        const plist = flag === -1 ? '' : await Bun.file(command[flag + 1] ?? '').text();

        signed[relative(app, command.at(-1) ?? '')] = [
          ...plist.matchAll(/<key>([^<]+)<\/key>\s*<true\/>/g),
        ].map(([, key = '']) => key);
      },
    },
  );

  return signed;
};

const helperEntitlements = Object.fromEntries(
  HELPERS.map((name) => [`Contents/Frameworks/${name}`, CODE]),
);

test.each(['-', 'Developer ID Application: Fixture (TEST)'])(
  'only the app itself may use the microphone and camera (%s)',
  async (identity) => {
    expect(await signedWith(identity, true)).toEqual({
      [`Contents/Frameworks/${CEF_FRAMEWORK}/Libraries/libGLESv2.dylib`]: [],
      [`Contents/Frameworks/${CEF_FRAMEWORK}`]: [],
      'Contents/Frameworks/libVisorCEF.dylib': [],
      ...helperEntitlements,
      '': [
        ...CODE,
        'com.apple.security.device.audio-input',
        'com.apple.security.device.camera',
      ],
    });
  },
);

test("a test build can't make macOS ask for the microphone or camera", async () => {
  expect((await signedWith('-', true, false))['']).toEqual(CODE);
});

test('a release gets its helpers without the microphone and camera, to keep what they have', async () => {
  expect(await signedWith('Developer ID Application: Fixture (TEST)', false)).toEqual(
    helperEntitlements,
  );
});
