import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

import { APP_NAME, NATIVE_BUNDLE_ID } from '@visor/shared/build/desktop-runtime';

import { parseMacReleaseArgs } from './mac-release-args';

test('build command reads identity from flag or env and keeps notarization off by default', () => {
  const fromFlag = parseMacReleaseArgs(
    ['--identity', 'Apple Development: Chad', '--output', '/tmp/out'],
    {},
  );

  expect(fromFlag.kind).toBe('build');

  if (fromFlag.kind !== 'build') throw new Error('expected build');

  expect(fromFlag.identity).toBe('Apple Development: Chad');
  expect(fromFlag.name).toBe(APP_NAME);
  expect(fromFlag.bundleId).toBe(NATIVE_BUNDLE_ID);
  expect(fromFlag.output).toBe(resolve('/tmp/out'));
  expect(fromFlag.notarize).toBe(false);

  const fromEnv = parseMacReleaseArgs([], {
    VISOR_SIGN_IDENTITY: 'Developer ID Application: Test (TEAM123456)',
  });

  expect(fromEnv.kind).toBe('build');

  if (fromEnv.kind !== 'build') throw new Error('expected build');

  expect(fromEnv.identity).toBe('Developer ID Application: Test (TEAM123456)');
  expect(fromEnv.notarize).toBe(false);
});

test('only a build that is never notarized skips the timestamps notarization needs', () => {
  const stamped = (...args: string[]) => {
    const command = parseMacReleaseArgs(['--identity', 'FIXTURE', ...args], {});

    return command.kind === 'build' && command.timestamp;
  };

  expect(stamped()).toBe(true);
  expect(stamped('--notarize')).toBe(true);
  expect(stamped('--no-notarize')).toBe(false);
});

test('build command requires an identity unless --ad-hoc is passed and rejects conflicting flags', () => {
  expect(() => parseMacReleaseArgs([], {})).toThrow('Signing identity is required');
  expect(() => parseMacReleaseArgs(['--ad-hoc', '--notarize'], {})).toThrow(
    'Notarizing requires a Developer ID signing identity',
  );
  expect(() =>
    parseMacReleaseArgs(
      ['--identity', 'Apple Development: Chad', '--notarize', '--no-notarize'],
      {},
    ),
  ).toThrow('cannot be combined');
});

test('an install can keep the identity of the app it replaces', () => {
  const installed = parseMacReleaseArgs(
    [
      '--local-signing',
      '--name=Visor Preview',
      '--bundle-id=com.example.preview',
      '--keychain-service=preview',
    ],
    { VISOR_SIGN_IDENTITY: 'Developer ID Application: Test (TEAM123456)' },
  );

  expect(installed).toMatchObject({
    localSigning: true,
    identity: undefined,
    name: 'Visor Preview',
    bundleId: 'com.example.preview',
    keychainService: 'preview',
  });
  expect(() =>
    parseMacReleaseArgs(['--local-signing', '--identity', 'Apple Development: Chad'], {}),
  ).toThrow('cannot be combined');
  expect(() => parseMacReleaseArgs(['--local-signing', '--notarize'], {})).toThrow(
    'Notarizing requires a Developer ID signing identity',
  );
});

test('notarize subcommand parses target path and keychain profile', () => {
  const parsed = parseMacReleaseArgs(
    ['notarize', '/tmp/Visor-0.1.0.dmg', '--notary-profile', 'visor-notary'],
    {},
  );

  expect(parsed).toEqual({
    kind: 'notarize',
    target: resolve('/tmp/Visor-0.1.0.dmg'),
    notaryProfile: 'visor-notary',
  });

  expect(() => parseMacReleaseArgs(['notarize'], {})).toThrow('Usage:');
});
